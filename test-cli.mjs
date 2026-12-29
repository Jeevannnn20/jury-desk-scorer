import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash,randomUUID} from 'node:crypto'
import {normalizeCSV,csv} from './scripts/csv.mjs'
import {parseArgs,runPath,root} from './scripts/profile.mjs'
import {rubric} from './engine.mjs'
const exec=promisify(execFile)
test('CSV normalization keeps stable IDs and both prototype links, excluding contacts',()=>{
 const text='Submission ID,Team Name,Upload file here,Prototype Submission Link,College,Team leader email\nSYN-1,Fictional Team,https://decks.example/a.pdf,"https://drive.google.com/file/d/synthetic/view https://demo.example/",Example Institute,private-contact@example.test\n'
 const rows=normalizeCSV(text)
 assert.equal(rows[0]['Walkthrough Video'],'https://drive.google.com/file/d/synthetic/view')
 assert.equal(rows[0]['Live Prototype URL'],'https://demo.example/')
 assert.equal(rows[0].College,'Example Institute')
 assert(!JSON.stringify(rows).includes('private-contact'))
 assert.throws(()=>normalizeCSV(text+text.split('\n')[1]+'\n'),/repeated Submission ID/)
 assert.throws(()=>normalizeCSV('Team Name\nNo identifier\n'),/Submission ID/)
})
test('CLI rejects unknown flags and unsafe run names without downloading',()=>{
 assert.throws(()=>parseArgs(['--unexpected','value']),/Unknown option/)
 assert.throws(()=>runPath('../outside'),/batch name/)
 assert.throws(()=>parseArgs(['--csv']),/missing value/)
})
test('CSV exports keep zero numeric and quote formula-like participant text',()=>{
 const result=csv([['=HYPERLINK("https://example.test")',0,'ordinary team']])
 assert(result.includes("'=HYPERLINK"));assert(result.includes(',0,'));assert(result.includes('ordinary team'))
})
test('dry-run and resume preserve row bounds and do not create scores',async()=>{
 const name='test-preview-'+randomUUID(),folder=runPath(name),scratch=await fs.mkdtemp(path.join(os.tmpdir(),'jury-source ')),source=path.join(scratch,'submissions.csv')
 const text='Submission ID,Team Name,Business Case PDF,Walkthrough Video,Live Prototype URL\nSYN-1,First,https://decks.example/a.pdf,,https://demo.example/\nSYN-2,Missing,https://decks.example/b.pdf,,\nSYN-3,Third,https://decks.example/c.pdf,,https://demo.example/\n'
 try{
  await fs.writeFile(source,text)
  const {stdout}=await exec(process.execPath,['scripts/batch.mjs','--csv',source,'--batch',name,'--from-row','2','--to-row','3','--target','50','--dry-run'],{cwd:root})
  const result=JSON.parse(stdout);assert.equal(result.records,2);assert.equal(result.withBothLinks,1);assert.equal(result.missingRequiredLink,1);assert.equal(result.noInference,true)
  const resumed=await exec(process.execPath,['scripts/batch.mjs','--resume',name,'--dry-run'],{cwd:root});assert.equal(JSON.parse(resumed.stdout).toRow,3)
  await assert.rejects(exec(process.execPath,['scripts/batch.mjs','--resume',name,'--target','2'],{cwd:root}),/Resume uses the saved/)
  assert.equal(await fs.access(path.join(folder,'checkpoint.json')).then(()=>true,()=>false),false)
 }finally{await fs.rm(folder,{recursive:true,force:true});await fs.rm(scratch,{recursive:true,force:true})}
})
test('frozen scorer files match the recorded scoring snapshot',async()=>{
 const profile=JSON.parse(await fs.readFile(path.join(root,'docs/scoring-profile.json')))
 for(const [file,sha]of Object.entries(profile.coreFilesSHA256))assert.equal(createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex'),sha)
})
test('merge deduplicates identical IDs and stops on conflicting scores',async()=>{
 const uid=randomUUID(),names=['test-merge-a-'+uid,'test-merge-b-'+uid],dirs=names.map(runPath),mergeId='test-'+uid
 const ratings=Object.fromEntries(Object.keys(rubric.criteria).map(k=>[k,{score:3,source:'Synthetic fixture',reason:'Synthetic test evidence.'}]))
 const record={id:'SYN-MERGE',team:'Synthetic Team',row:2,status:'scored',fingerprint:'synthetic-input',result:{business:42,prototype:18,total:60,scores:ratings}}
 try{
  for(let i=0;i<dirs.length;i++){
   await fs.mkdir(dirs[i],{recursive:true});await fs.writeFile(path.join(dirs[i],'config.json'),JSON.stringify({model:'qwen3:1.7b',context:8192,modelDigest:'synthetic-digest',sourceSHA256:'synthetic-source'}));await fs.writeFile(path.join(dirs[i],'checkpoint.json'),JSON.stringify({version:'synthetic-version',results:[record]}))
  }
  const {stdout}=await exec(process.execPath,['scripts/merge.mjs','--runs',names.join(','),'--merge-id',mergeId],{cwd:root});const merged=JSON.parse(stdout);assert.equal(merged.scored,1);assert.equal(merged.identicalDuplicatesRemoved,1)
  const changed=structuredClone(record);changed.result.scores.solution.score=4;changed.result.business=45;changed.result.total=63
  await fs.writeFile(path.join(dirs[1],'checkpoint.json'),JSON.stringify({version:'synthetic-version',results:[changed]}))
  await assert.rejects(exec(process.execPath,['scripts/merge.mjs','--runs',names.join(','),'--merge-id',mergeId],{cwd:root}),/Conflicting scored submission ID/)
 }finally{for(const dir of dirs)await fs.rm(dir,{recursive:true,force:true});await fs.rm(path.join(root,'.jury/merged',mergeId),{recursive:true,force:true})}
})
