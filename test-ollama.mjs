import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {unpack} from './ingest.mjs'
import {anchors} from './local-scoring.mjs'

test('local Ollama protocol and three media scorecards', {skip:process.platform!=='darwin',timeout:230000}, async()=>{
 let mode='score',expectedModel='gemma3:4b'
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/x-ndjson')
  if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{name:'gemma3:4b'}]}))
  assert.equal(req.url,'/api/chat')
  const chunks=[]
  for await(const chunk of req)chunks.push(chunk)
  const call=JSON.parse(Buffer.concat(chunks))
  assert.equal(call.model,expectedModel)
  assert.equal(call.options.num_ctx,6144)
  assert.equal(call.stream,true)
  assert.equal(call.messages[0].images.length,0)
  if(mode==='qwen'){
   assert.equal(call.think,false)
   return res.end(JSON.stringify({done:true,done_reason:'stop',message:{content:'{"ok":true}'}})+'\n')
  }
  assert.equal(call.think,undefined)
  if(mode==='error')return res.end(JSON.stringify({error:'runner stopped'})+'\n')
  if(mode==='truncated')return res.end(JSON.stringify({done:true,done_reason:'length',message:{content:'{}'},eval_count:2})+'\n')
  assert(call.format.properties.level)
  const prompt=call.messages[0].content
  const records=JSON.parse(prompt.split('EVIDENCE START\n')[1].split('\n')[0])
  assert(records.some(record=>record.label==='Slide 1'))
  assert(records.some(record=>record.label==='Demo 00:07'))
  const key=prompt.match(/Assess ONLY (\w+)/)[1]
  const deck=records.find(record=>record.id.startsWith('D')),demos=records.filter(record=>record.id.startsWith('V'))
  const cited=key==='fit'?[deck,demos[0]]:key==='flow'?demos.slice(0,2):key==='feasibility'?[demos[0]]:[deck]
  const mock={deck_refs:cited.filter(record=>record.id.startsWith('D')).map(record=>record.id),demo_refs:cited.filter(record=>record.id.startsWith('V')).map(record=>record.id),reason:'Clear campus café journey',gap:'Exception handling is not shown.',level:anchors[key][key==='flow'?3:2][0]}
  const content=JSON.stringify(mock)
  const lines=[JSON.stringify({message:{thinking:'Internal stream text must not enter scorecard JSON.'},done:false}),JSON.stringify({message:{content:content.slice(0,73)},done:false}),JSON.stringify({message:{content:content.slice(73)},done:false}),JSON.stringify({done:true,done_reason:'stop',message:{content:''},total_duration:7e6,load_duration:1e6,prompt_eval_count:100,eval_count:90})].join('\n')+'\n'
  const bytes=Buffer.from(lines)
  // Split inside a multibyte character and coalesce multiple NDJSON records.
  const cut=bytes.indexOf(Buffer.from('é'))+1
  res.write(bytes.subarray(0,cut))
  setImmediate(()=>res.end(bytes.subarray(cut)))
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 process.env.JURY_OLLAMA_PORT=String(server.address().port)
 process.env.JURY_OLLAMA_CONTEXT='6144'
 process.env.JURY_OLLAMA_MODEL='gemma3:4b'
 const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'jury-ollama-test-'))
 try{
  const {configureMediaCache,verifyOllama,askOllama}=await import('./ollama.mjs')
  configureMediaCache(process.env.JURY_MEDIA_TEST_CACHE||path.join(scratch,'tools'))
  await verifyOllama()
  const {review}=await import('./engine.mjs')
  const files=await unpack(fileURLToPath(new URL('./benchmark/synthetic-evidence.zip',import.meta.url)),scratch)
  for(const id of ['bench-01','bench-02','bench-03']){
   const group=files.filter(item=>item.original.startsWith(id+'/'))
   const result=await review({row:{pdfFile:group.find(x=>x.pdf).file,videoFile:group.find(x=>!x.pdf).file},
    dir:scratch,shotsDir:path.join(scratch,id),stage:()=>{},usage:()=>assert.fail('Cloud billing callback invoked'),backend:'ollama'})
   assert.equal(result.frames.length,4)
   assert(result.total>0)
   assert.equal(result.model,'gemma3:4b')
   assert.equal(result.ollamaCalls[0].durationMs,7)
   assert.equal(result.ollamaCalls.length,8)
   assert.equal(result.strength,'Clear campus café journey')
   assert(result.flags.some(flag=>flag.startsWith('Text-first screening:')))
   assert.equal(result.provisional,true,'Uncalibrated local pilot scores must stay out of the main ranking')
   assert(result.seconds>0)
   await fs.access(path.join(scratch,id,'frame-1.jpg'))
  }
  mode='error'
  const request={task:'test',parts:[{text:'evidence'}],schema:{type:'object'},max:20,record:()=>{}}
  await assert.rejects(askOllama(request),/runner stopped/)
  mode='truncated'
  let measured=false
  await assert.rejects(askOllama({...request,record:()=>{measured=true}}),/response limit/)
  assert(measured,'Failed generations must retain timing metadata')
  mode='qwen';expectedModel='qwen3:1.7b'
  const script=`import assert from 'node:assert/strict';import {askOllama,ollamaModel} from ${JSON.stringify(new URL('./ollama.mjs',import.meta.url).href)};assert.equal(ollamaModel,'qwen3:1.7b');const result=await askOllama({task:'test',parts:[{text:'evidence'}],schema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']},max:10,record:()=>{}});assert.equal(result.ok,true)`
  await promisify(execFile)(process.execPath,['--input-type=module','-e',script],{env:{...process.env,JURY_OLLAMA_MODEL:'qwen3:1.7b'},timeout:20000})
 }finally{
  await new Promise(resolve=>server.close(resolve))
  await fs.rm(scratch,{recursive:true,force:true})
 }
})
