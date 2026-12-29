import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {externalIPv4,publicURL,youtube} from './safe.mjs'
import {normalize} from './ingest.mjs'
import {clickAllowed} from './browser.mjs'
import {totals} from './engine.mjs'
import {demoResult} from './demo.mjs'

test('rubric arithmetic, mapping, network and click limits',()=>{
 assert.deepEqual(totals(demoResult([4,4,4,4,4,4,4,4]).scores),{business:56,prototype:24,total:80})
 assert.equal(normalize({team:'A',id:'42',deck:'https://storage.tally.so/deck.pdf?token=x',proto:'https://youtu.be/9hE5-98ZeCg'},[{pdf:true,original:'42/deck.pdf',file:'saved.pdf'}]).pdfFile,'saved.pdf')
 assert.equal(normalize({proto:'https://www.figma.com/proto/example'}).type,'Figma')
 assert.equal(youtube('https://youtu.be/9hE5-98ZeCg?si=test'),'https://www.youtube.com/watch?v=9hE5-98ZeCg')
 assert.equal(externalIPv4('127.0.0.1'),false)
 assert.equal(externalIPv4('169.254.169.254'),false)
 assert.throws(()=>publicURL('http://localhost:8787'))
 assert.equal(clickAllowed({action:'click',x:400,y:30,goal:'Set budget'},{safe:true,label:'₹150'}),true)
 assert.equal(clickAllowed({action:'click',x:400,y:30,goal:'Go'},{safe:true,label:'Place order'}),false)
 assert.equal(clickAllowed({action:'click',x:400,y:30,goal:'Go'},{safe:false,label:'Next'}),false)
})

test('dashboard CSV import, unattended browser review, evidence and export',{timeout:60000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jury-test-'))
 const child=spawn(process.execPath,['server.mjs','--demo','--blank'],{env:{...process.env,PORT:'0',JURY_DATA:dir},stdio:['ignore','pipe','pipe']})
 let browser
 const listen=await new Promise((res,rej)=>{
  child.on('error',rej);child.on('exit',n=>rej(new Error('App stopped '+n)));child.stderr.on('data',s=>process.stderr.write(s))
  child.stdout.on('data',s=>{const m=s.toString().match(/http:\/\/127\.0\.0\.1:\d+/);if(m)res(m[0])})
 })
 try{
  browser=await chromium.launch({chromiumSandbox:true})
  const p=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true})
  p.on('pageerror',e=>process.stderr.write(e.message+'\n'))
  p.on('response',async r=>{if(r.url().includes('/api/')&&r.status()>=400)console.error(r.status(),r.url(),await r.text())})
  p.setDefaultTimeout(12000)
  await p.goto(listen)
  await p.getByRole('button',{name:'Import from Tally'}).click()
  const buffer=Buffer.from('Submission ID,Team Name,Upload file here,Prototype Submission Link\nE2E-001,Campus Lunch Test,deck.pdf,https://demo.example/\n')
  await p.locator('#csv').setInputFiles({name:'submissions.csv',mimeType:'text/csv',buffer})
  await p.getByText('1 rows found.',{exact:false}).waitFor()
  await p.getByRole('button',{name:'Import submissions'}).click()
  await p.getByRole('button',{name:'Campus Lunch Test',exact:true}).waitFor()
  let row
  for(let attempt=0;attempt<45;attempt++){
   row=(await(await fetch(listen+'/api/list')).json()).rows[0]
   if(!['queued','running'].includes(row.status))break
   await wait(400)
  }
  assert.equal(row.status,'scored',row?.error)
  assert(row.score>0&&row.provisional)
  const full=await(await fetch(listen+'/api/jobs/'+row.id)).json()
  assert.equal(full.result.log.length,3,JSON.stringify(full.result))
  assert.equal(full.result.findings[1].status,'Contradicted')
  await p.getByRole('button',{name:'Campus Lunch Test',exact:true}).click()
  await p.getByRole('heading',{name:'Claim comparison'}).waitFor()
  await p.getByRole('button',{name:'View S3'}).first().click()
  const shot=p.getByAltText('Screenshot 3')
  await shot.waitFor()
  assert((await fetch(listen+await shot.getAttribute('src'))).ok)
  await p.getByRole('button',{name:'Close',exact:true}).click()
  const csv=await(await fetch(listen+'/api/export')).text()
  assert(csv.includes('Provisional score /100')&&csv.includes('Campus Lunch Test'))
  await p.getByRole('button',{name:'Import from Tally'}).click()
  await p.locator('#csv').setInputFiles({name:'submissions.csv',mimeType:'text/csv',buffer})
  await p.getByRole('button',{name:'Import submissions'}).click()
  await p.getByText('0 imported · 0 updated · 1 duplicates',{exact:false}).waitFor()
  await p.locator('a[href="#queue"]').click()
  await p.getByRole('button',{name:'Pause queue'}).click()
  await p.getByRole('button',{name:'Resume queue'}).waitFor()
  await p.setViewportSize({width:390,height:844})
  await p.goto(listen+'/#overview')
  assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
 }finally{await browser?.close();child.kill()}
})

