import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'
import {unpack} from './ingest.mjs'
import {anchors} from './local-scoring.mjs'
import {root,runPath} from './scripts/profile.mjs'
const exec=promisify(execFile)
test('portable batch scores a synthetic PDF/HTML pair, skips a missing prototype and respects the row boundary',{skip:process.platform!=='darwin',timeout:240000},async()=>{
 const name='test-native-'+randomUUID(),run=runPath(name),scratch=await fs.mkdtemp(path.join(os.tmpdir(),'jury-batch-fixture ')),csvFile=path.join(scratch,'source.csv')
 let calls=0,released=0
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json')
  if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{name:'qwen3:1.7b',digest:'synthetic-digest'}]}))
  if(req.url==='/api/generate'){released++;return res.end('{"done":true}')}
  assert.equal(req.url,'/api/chat')
  let text='';for await(const c of req)text+=c
  const body=JSON.parse(text);assert.equal(body.model,'qwen3:1.7b');assert.equal(body.options.num_ctx,8192)
  const prompt=body.messages[0].content,records=JSON.parse(prompt.split('EVIDENCE START\n')[1].split('\n')[0]),key=prompt.match(/Assess ONLY (\w+)/)[1]
  const deck=records.find(r=>r.id.startsWith('D')&&r.text.length>=12),demos=records.filter(r=>r.id.startsWith('V')&&r.text.length>=12)
  const refs=key==='fit'?[deck,demos[0]]:key==='flow'?demos.slice(0,2):key==='feasibility'?[demos[0]]:[deck]
  const answer={deck_refs:refs.filter(r=>r.id.startsWith('D')).map(r=>r.id),demo_refs:refs.filter(r=>r.id.startsWith('V')).map(r=>r.id),level:anchors[key][2][0],reason:'Synthetic evidence supports a limited campus concept.',gap:'Full validation is not established.'}
  calls++;res.setHeader('Content-Type','application/x-ndjson');res.end(JSON.stringify({done:true,done_reason:'stop',message:{content:JSON.stringify(answer)}})+'\n')
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const env={...process.env,JURY_OLLAMA_MODEL:'qwen3:1.7b',JURY_OLLAMA_CONTEXT:'8192',JURY_OLLAMA_PORT:String(server.address().port)}
 try{
  await fs.writeFile(csvFile,'Submission ID,Team Name,Business Case PDF,Walkthrough Video,Live Prototype URL\nSYN-PAIR,Synthetic pair,https://files.example/deck.pdf,https://files.example/demo.mp4,\nSYN-MISSING,Missing prototype,https://files.example/deck.pdf,,\nSYN-OUTSIDE,Outside assigned range,https://files.example/other.pdf,,https://demo.example/\n')
  await exec(process.execPath,['scripts/batch.mjs','--csv',csvFile,'--batch',name,'--from-row','2','--to-row','3','--target','2','--dry-run'],{cwd:root,env})
  const files=await unpack(path.join(root,'benchmark/synthetic-evidence.zip'),scratch),group=files.filter(f=>f.original.startsWith('bench-01/'))
  const material=path.join(run,'materials/SYN-PAIR');await fs.mkdir(material,{recursive:true})
  await fs.copyFile(path.join(scratch,group.find(f=>f.pdf).file),path.join(material,'deck.pdf'))
  await fs.writeFile(path.join(material,'prototype.html'),'<h1>Student meal planner</h1><p>Browse affordable campus meals, compare the displayed choices and inspect the simulated meal confirmation.</p><button onclick="document.querySelector(\'h1\').textContent=\'Campus menu and meal selection\'">Explore menu</button>')
  await fs.writeFile(path.join(material,'acquisition.json'),JSON.stringify({complete:true,deck:{file:'deck.pdf',extension:'pdf'},prototype:{file:'prototype.html',kind:'html'},errors:[]}))
  await exec(process.execPath,['scripts/batch.mjs','--resume',name],{cwd:root,env,timeout:200000,maxBuffer:200000})
  const state=JSON.parse(await fs.readFile(path.join(run,'checkpoint.json')))
  assert.equal(state.status,'source_exhausted');assert.equal(state.counts.scored,1,JSON.stringify(state.results.map(r=>({status:r.status,reason:r.reason}))));assert.equal(state.nextCandidateCSVRow,4)
  assert.equal(state.results[0].id,'SYN-PAIR');assert.equal(state.results[0].result.provisional,true)
  assert.equal(calls,8);assert.equal(released,1)
  const missing=await fs.readFile(path.join(run,'results/skip-log.csv'),'utf8');assert(missing.includes('SYN-MISSING'));assert(!missing.includes('SYN-OUTSIDE'))
  const manifest=JSON.parse(await fs.readFile(path.join(run,'results/audit-manifest.json')));assert.equal(manifest.counts.missingFields,1)
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(run,{recursive:true,force:true});await fs.rm(scratch,{recursive:true,force:true})}
})
