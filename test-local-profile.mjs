import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'

test('local launcher pauses the queue and rejects cloud scoring', {timeout:45000},async()=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'jury-local-profile-'))
 const child=spawn(process.execPath,[new URL('./local-dashboard.mjs',import.meta.url).pathname],{
  env:{...process.env,JURY_DATA:data,PORT:'0',JURY_PASSWORD:'',JURY_HOST:'127.0.0.1',JURY_OLLAMA_MODEL:'qwen3:1.7b'},stdio:['ignore','pipe','pipe']})
 const closed=new Promise(resolve=>child.once('exit',resolve))
 try{
  const origin=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('Dashboard startup timed out')),30000)
   let output=''
   child.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0])}})
   child.once('error',error=>{clearTimeout(timer);reject(error)})
   child.once('exit',()=>{clearTimeout(timer);reject(new Error('Dashboard exited before startup'))})
  })
  const {config}=await(await fetch(origin+'/api/list')).json()
  assert.equal(config.provider,'ollama')
  assert.equal(config.model,'qwen3:1.7b')
  assert.equal(config.paused,true)
  assert.equal(config.localOnly,true)
  for(const body of [{provider:'gemini'},{apiKey:'test-key-never-send-to-a-provider'}]){
   const response=await fetch(origin+'/api/settings',{method:'POST',headers:{'Content-Type':'application/json','x-jury-client':'dashboard'},body:JSON.stringify(body)})
   assert.equal(response.status,400)
   const result=await response.json()
   assert.match(result.error,/local scoring only|does not accept cloud/)
  }
 }finally{
  child.kill('SIGTERM');await closed
  await fs.rm(data,{recursive:true,force:true})
 }
})
