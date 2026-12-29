import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomUUID, timingSafeEqual} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import Papa from 'papaparse'
import {cap,hash,normalize,unpack} from './ingest.mjs'
import {Issue,ensure} from './safe.mjs'
import {model,review,rubric,verifyKey} from './engine.mjs'
import {configureMediaCache,ollamaModel,verifyOllama} from './ollama.mjs'
import {demoProvider,demoScore,fixture} from './demo.mjs'

const root=path.dirname(fileURLToPath(import.meta.url)),demo=process.argv.includes('--demo')
const data=process.env.JURY_DATA|| (demo?fs.mkdtempSync(path.join(os.tmpdir(),'jury-demo-')):path.join(root,'data'))
fs.mkdirSync(data,{recursive:true,mode:0o700})
configureMediaCache(path.join(data,'media-tools'))
for(const d of ['batches','evidence'])fs.mkdirSync(path.join(data,d),{recursive:true})
const db=new DatabaseSync(path.join(data,'jury.sqlite'))
db.exec(`
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS jobs (
 id TEXT PRIMARY KEY, source_key TEXT UNIQUE, batch TEXT, item TEXT, fixture INTEGER DEFAULT 0,
 status TEXT DEFAULT 'queued', stage TEXT DEFAULT 'Waiting to start', error TEXT DEFAULT '', result TEXT,
 attempts INTEGER DEFAULT 0, cost REAL DEFAULT 0, available INTEGER DEFAULT 0, created INTEGER, updated INTEGER);
 CREATE INDEX IF NOT EXISTS jobs_queue ON jobs(status,available);
 CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`)
db.prepare("UPDATE jobs SET status='queued',stage='Resumed after restart' WHERE status='running'").run()
const getSetting=(key,fallback)=>db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value??fallback
const setSetting=(key,val)=>db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key,String(val))
const localOnly=process.env.JURY_LOCAL_ONLY==='1'
if(process.env.JURY_START_PAUSED==='1')setSetting('paused','1')
const cfg=()=>{
 const provider=demo?'demo':localOnly?'ollama':getSetting('provider','gemini')
 return {paused:getSetting('paused','0')==='1',budget:Number(getSetting('budget','10')),steps:Number(getSetting('steps','5')),
  key:demo||provider==='ollama'||Boolean(apiKey),geminiKey:Boolean(apiKey),ollamaCPU:getSetting('ollamaCPU','0')==='1',demo,localOnly,provider,model:provider==='ollama'?ollamaModel:model}
}
let apiKey=process.env.GEMINI_API_KEY||'', localSession=randomUUID(),active=false
const password=process.env.JURY_PASSWORD||''
const bind=process.env.JURY_HOST||'127.0.0.1'
if(bind!=='127.0.0.1'&&!password)throw Error('JURY_PASSWORD is required for non-loopback access.')
const tokenId=/^[a-f0-9-]{36}$/i
const currentCost=()=>db.prepare('SELECT COALESCE(sum(cost),0) AS sum FROM jobs').get().sum
const sampleShot=path.join(root,'sample-assets')

const addJob=db.prepare('INSERT OR IGNORE INTO jobs (id,source_key,batch,item,fixture,created,updated) VALUES (?,?,?,?,?,?,?)')
function seed(){
 const rows=[
  ['Campus Lunch Club','IIT Bombay','Web',[5,5,5,4,5,5,5,4],'scored',true],
  ['Table for Four','NMIMS Mumbai','Video',[5,5,4,4,4,4,5,4],'scored'],
  ['Hostel Bites','IIM Lucknow','Figma',[5,4,4,4,5,4,4,4],'scored'],
  ['Late Plate','BITS Pilani','Web',[4,4,4,4,4,4,4,4],'scored'],
  ['Campus Cravings','Christ University','Video',[4,4,3,4,4,4,4,4],'scored'],
  ['Mess Flex','Delhi University','Figma',null,'waiting'],
  ['Canteen Connect','IIT Delhi','Web',null,'queued'],
  ['Thali Together','IIM Indore','Video',null,'queued'],
  ['The Midnight Menu','BITS Goa','Web',[3,4,4,3,3,4,4,4],'scored'],
  ['Lunch Loop','VIT Vellore','Video',[4,4,3,3,4,3,4,4],'scored'],
  ['Food Court Pass','IIM Bangalore','Figma',[4,3,4,4,4,3,4,4],'scored'],
  ['The Hostel Cart','IIT Madras','Web',null,'queued']
 ]
 const t=Date.now()
 rows.forEach(([team,school,type,scores,status,shots],i)=>{
  const id=randomUUID(),external='FFT-'+String(1048-i).padStart(4,'0'),created=t-i*60e4
  const item={team,school,type,id:external,pdfFile:'',videoFile:'',deck:'',live:'',video:''}
  addJob.run(id,'demo:'+external,'',JSON.stringify(item),1,created,created)
  const result=scores?demoScore(scores,shots):null
  if(shots&&fs.existsSync(sampleShot))fs.cpSync(sampleShot,path.join(data,'evidence',id),{recursive:true})
  db.prepare('UPDATE jobs SET status=?, stage=?, error=?, result=? WHERE id=?').run(status,status==='scored'?'Scored':status==='waiting'?'Evidence needed':'Waiting to start',status==='waiting'?'The Figma presentation requires access. Add an accessible walkthrough.':'',result?JSON.stringify(result):null,id)
 })
 setSetting('paused','1')
}
if(demo&&!db.prepare('SELECT count(*) AS total FROM jobs').get().total&&!process.argv.includes('--blank'))seed()

function publicJob(job,full=false){
 const row=JSON.parse(job.item), result=job.result?JSON.parse(job.result):null
 const out={id:job.id,team:row.team,school:row.school,external:row.id,type:row.type,status:job.status,stage:job.stage,error:job.error,attempts:job.attempts,cost:job.cost,created:job.created,updated:job.updated,
 score:result?.total??null,business:result?.business??null,prototype:result?.prototype??null,flags:result?.flags?.length||0,provisional:result?.provisional||false}
 if(full){out.result=result;out.assets={deck:Boolean(row.deck||row.pdfFile||job.fixture),video:Boolean(row.video||row.videoFile),live:Boolean(row.live||job.fixture&&result?.log?.length)}}
 return out
}
async function next(){
 const settings=cfg()
 if(active||settings.paused||!settings.key||settings.provider==='gemini'&&currentCost()>=settings.budget)return
 const job=db.prepare("SELECT * FROM jobs WHERE status='queued' AND available<=? ORDER BY created,id LIMIT 1").get(Date.now())
 if(!job)return
 active=true
 const stage=s=>db.prepare('UPDATE jobs SET stage=?, updated=? WHERE id=?').run(s,Date.now(),job.id)
 db.prepare("UPDATE jobs SET status='running',error='',attempts=attempts+1,updated=? WHERE id=?").run(Date.now(),job.id)
 const row=JSON.parse(job.item)
 const shotsDir=path.join(data,'evidence',job.id)
 try{
  const dir=path.join(data,'batches',job.batch)
  if(job.fixture){
   row.pdfFile='fixture.pdf';row.live='https://fixture.invalid/'
   fs.writeFileSync(path.join(dir,'fixture.pdf'),'%PDF-1.4\nFictional demo input. No provider call.')
  }
  const result=await review({row,dir,shotsDir,key:apiKey,stage,limit:settings.steps,backend:settings.provider,cpuOnly:settings.ollamaCPU,provider:job.fixture?demoProvider:undefined,fixture:job.fixture?fixture:undefined,
   usage:(input,output,audio)=>db.prepare('UPDATE jobs SET cost=cost+? WHERE id=?').run((input*.25+output*1.5+audio*.25)/1e6,job.id)})
  db.prepare("UPDATE jobs SET status='scored', result=?, stage='Scored', updated=? WHERE id=?").run(JSON.stringify(result),Date.now(),job.id)
 }catch(e){
  const code=e instanceof Issue?e.code:'internal'
  const retry=['rate','network','response'].includes(code)&&job.attempts<2
  const status=code==='auth'||retry?'queued':code==='input'?'waiting':'failed'
  const stageName=code==='auth'?'Waiting for Gemini key':retry?'Retry scheduled':status==='waiting'?'Evidence needed':'Review failed'
  if(['ollama','auth'].includes(code))setSetting('paused','1')
  db.prepare('UPDATE jobs SET status=?,stage=?,error=?,available=?,updated=? WHERE id=?').run(status,stageName,e instanceof Issue?e.message:'Unexpected worker error. See local startup requirements.',Date.now()+(retry?(code==='rate'?60:5)*1e3:0),Date.now(),job.id)
  if(code==='internal')console.error('Worker error:',e.name)
 }finally{active=false}
}
setInterval(()=>void next(),500).unref()
const MAX_ROWS=15000
const staticFiles={'/':'index.html','/index.html':'index.html','/style.css':'style.css','/app.js':'app.js','/icons.js':'icons.js','/papaparse.js':'papaparse.js','/inter.woff2':'inter.woff2'}
const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',woff2:'font/woff2'}
function send(res,status,obj){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
async function readJSON(req,max){
 let n=0,parts=[]
 for await(const b of req){n+=b.length;ensure(n<=max,'Upload exceeds the size limit.');parts.push(b)}
 try{return JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw new Issue('Invalid JSON request.')}
}
function csrf(req){
 if(req.headers.origin)ensure(req.headers.origin===process.env.JURY_ORIGIN||req.headers.origin==='http://'+req.headers.host,'Request origin does not match the server.')
 ensure(req.headers['x-jury-client']==='dashboard','Dashboard header required.')
}
function authenticated(req){
 if(!password)return true
 const h=req.headers.cookie?.split(';').some(c=>c.trim()==='jury='+localSession)
 if(h)return true
 if(!req.headers.authorization?.startsWith('Basic '))return false
 const provided=Buffer.from(req.headers.authorization.slice(6),'base64').toString().split(':').slice(1).join(':')
 return timingSafeEqual(Buffer.from(hash(provided)),Buffer.from(hash(password)))
}
function clientList(){
 const rows=db.prepare('SELECT * FROM jobs ORDER BY created DESC,id').all().map(j=>publicJob(j))
 return {rows,config:{...cfg(),cost:currentCost()},rubric}
}
let busyImport=false
const csvSafe=v=>typeof v==='string'&&/^[\s\uFEFF]*[=+\-@]/.test(v)?"'"+v:v
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'")
 try{
  if(!password&&!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host||''))return send(res,403,{error:'Use the local dashboard address.'})
  if(!authenticated(req)){res.setHeader('WWW-Authenticate','Basic realm="Jury dashboard"');return send(res,401,{error:'Authentication required.'})}
  if(password&&!req.headers.cookie?.includes('jury='))res.setHeader('Set-Cookie','jury='+localSession+'; HttpOnly; SameSite=Strict; Path=/'+(process.env.JURY_ORIGIN?.startsWith('https:')?'; Secure':''))
  const {pathname}=new URL(req.url,'http://localhost'),method=req.method
  if(method==='GET'&&Object.hasOwn(staticFiles,pathname)){
   const file=staticFiles[pathname]
   res.writeHead(200,{'Content-Type':mime[file.split('.').pop()]});return fs.createReadStream(path.join(root,'public',file)).pipe(res)
  }
  if(method==='GET'&&pathname==='/api/list')return send(res,200,clientList())
  if(method==='GET'&&pathname==='/api/export'){
   const columns=['Submission ID','Team','Format','Status','Ranking score /100','Provisional score /100','Business case /70','Prototype /30','Flags','Error','Strength','Jury question','Scoring model','Review seconds',...Object.values(rubric.criteria).map(x=>x[1]+' /5')]
   const rows=db.prepare('SELECT * FROM jobs ORDER BY created DESC').all().map(j=>{
    const d=publicJob(j,true)
    return [d.external,d.team,d.type,d.status,d.provisional?null:d.score,d.provisional?d.score:null,d.business,d.prototype,d.result?.flags?.join(' | '),d.error,d.result?.strength,d.result?.question,d.result?.model,d.result?.seconds,...Object.keys(rubric.criteria).map(k=>d.result?.scores?.[k]?.score)].map(csvSafe)
   })
   res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="food-for-thought-scores.csv"'})
   return res.end('\ufeff'+Papa.unparse({fields:columns,data:rows}))
  }
  const jobRoute=pathname.match(/^\/api\/jobs\/([a-f0-9-]{36})(?:\/(retry|shots\/(?:[1-7]|frame-[1-4])\.jpg))?$/i)
  if(jobRoute){
   const [_,id,action]=jobRoute,job=db.prepare('SELECT * FROM jobs WHERE id=?').get(id)
   if(!job)return send(res,404,{error:'Submission not found.'})
   if(method==='GET'&&!action)return send(res,200,publicJob(job,true))
   if(method==='GET'&&action?.startsWith('shots/')){
    const file=path.join(data,'evidence',id,path.basename(action))
    if(!fs.existsSync(file))return send(res,404,{error:'Capture unavailable.'})
    res.writeHead(200,{'Content-Type':'image/jpeg'});return fs.createReadStream(file).pipe(res)
   }
   if(method==='POST'&&action==='retry'){
    csrf(req)
    ensure(['waiting','failed'].includes(job.status),'Retry is available for failed or blocked cases.')
    db.prepare("UPDATE jobs SET status='queued',stage='Waiting to retry',error='',attempts=0,available=0 WHERE id=?").run(id)
    return send(res,200,{ok:true})
   }
  }
  if(method!=='GET')csrf(req)
  if(method==='POST'&&pathname==='/api/settings'){
   const d=await readJSON(req,10000)
   if(d.provider!==undefined){
    ensure(!demo&&['gemini','ollama'].includes(d.provider),'Select a scoring provider in the regular server.')
    ensure(!localOnly||d.provider==='ollama','This launch profile uses local scoring only.')
    if(d.provider==='ollama')await verifyOllama()
    setSetting('provider',d.provider)
   }
   if(typeof d.ollamaCPU==='boolean')setSetting('ollamaCPU',d.ollamaCPU?'1':'0')
   if(d.apiKey!==undefined){
    ensure(!demo&&!localOnly,'This launch profile does not accept cloud API keys.')
    const k=String(d.apiKey).trim();ensure(/^[A-Za-z0-9_-]{12,210}$/.test(k),'Enter a Gemini API key.')
    await verifyKey(k);apiKey=k
   }
   if(d.paused!==undefined)setSetting('paused',d.paused?'1':'0')
   if(d.budget!==undefined){ensure(Number.isFinite(d.budget)&&d.budget>=.1&&d.budget<=10000,'Enter a budget between $0.10 and $10,000.');setSetting('budget',d.budget)}
   if(d.steps!==undefined){ensure(Number.isInteger(d.steps)&&d.steps>=1&&d.steps<=6,'Choose one to six browser actions.');setSetting('steps',d.steps)}
   return send(res,200,cfg())
  }
  if(method==='POST'&&pathname==='/api/batches'){
   const id=randomUUID(),dir=path.join(data,'batches',id)
   fs.mkdirSync(dir,{recursive:true})
   return send(res,200,{id})
  }
  const batchRoute=pathname.match(/^\/api\/batches\/([^/]+)\/(zip|import)$/)
  if(batchRoute&&tokenId.test(batchRoute[1])){
   const [,id,action]=batchRoute,dir=path.join(data,'batches',id)
   ensure(fs.existsSync(dir),'Open a new import before uploading.')
   if(action==='zip'&&method==='PUT'){
    ensure(!fs.existsSync(path.join(dir,'done')),'Batch already imported.')
    ensure(!busyImport,'Wait for the other import to finish.')
    ensure(Number(req.headers['content-length']||0)<=2e9,'ZIP exceeds 2 GB.')
    busyImport=true
    try{
     const file=path.join(dir,'upload.zip')
     await pipeline(req,cap(2e9),fs.createWriteStream(file))
     const files=await unpack(file,dir)
     fs.writeFileSync(path.join(dir,'files.json'),JSON.stringify(files))
     return send(res,200,{count:files.length})
    }finally{busyImport=false;fs.rmSync(path.join(dir,'upload.zip'),{force:true})}
   }
   if(action==='import'&&method==='POST'){
    ensure(!busyImport,'Wait for the ZIP to finish.')
    ensure(!fs.existsSync(path.join(dir,'done')),'Batch already imported.')
    const payload=await readJSON(req,28e6)
    ensure(!demo||payload.practice===true,'Demo mode accepts fictional practice imports only.')
    const cols=payload.columns||{},parsed=Papa.parse(String(payload.csv??'').replace(/^\uFEFF/,''),{header:true,skipEmptyLines:'greedy',delimiter:','})
    ensure(parsed.meta.fields?.length&&parsed.data.length>0&&parsed.data.length<=MAX_ROWS,'Import a CSV with 1–15,000 rows.')
    ensure(!parsed.errors.some(e=>e.code!=='UndetectableDelimiter'),'CSV has inconsistent columns or invalid quoting.')
    ensure((cols.deck||cols.id&&fs.existsSync(path.join(dir,'files.json')))&&(cols.team||cols.id),'Map a deck and a team name or submission ID.')
    for(const c of Object.values(cols))ensure(!c||parsed.meta.fields.includes(c),'A mapped column is missing.')
    const files=fs.existsSync(path.join(dir,'files.json'))?JSON.parse(fs.readFileSync(path.join(dir,'files.json'))):[]
    let imported=0,duplicates=0,updated=0
    const issues=[]
    const lookup=db.prepare('SELECT id,status FROM jobs WHERE source_key=?')
    const replace=db.prepare("UPDATE jobs SET batch=?,item=?,status='queued',stage='Waiting to start',error='',result=NULL,attempts=0,available=0,updated=? WHERE id=?")
    db.exec('BEGIN')
    try{
     for(const [index,row] of parsed.data.entries()){
      try{
       const item=normalize(Object.fromEntries(Object.entries(cols).map(([k,v])=>[k,row[v]])),files)
       if(payload.practice===true&&demo)item.type='Web'
       const prior=lookup.get(item.unique)
       if(prior&&payload.replace===true&&['waiting','failed'].includes(prior.status)){
        replace.run(id,JSON.stringify(item),Date.now(),prior.id);updated++;continue
       }
       if(prior){duplicates++;continue}
       addJob.run(randomUUID(),item.unique,id,JSON.stringify(item),payload.practice===true&&demo?1:0,Date.now(),Date.now());imported++
      }catch(e){if(!(e instanceof Issue))throw e;if(issues.length<25)issues.push('Row '+(index+2)+' · '+e.message)}
     }
     db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    fs.writeFileSync(path.join(dir,'done'),'')
    if(payload.start===true)setSetting('paused','0')
    void next()
    return send(res,200,{imported,duplicates,updated,issues})
   }
  }
  return send(res,404,{error:'Page not found.'})
 }catch(e){
  if(!res.headersSent&&!res.destroyed){
   if(!(e instanceof Issue))console.error('Request error:',e.name)
   send(res,e instanceof Issue?400:500,{error:e instanceof Issue?e.message:'The server could not complete that request.'})
  }
 }
})
server.requestTimeout=12*60e3
server.listen(Number(process.env.PORT||8787),bind,()=>console.log((demo?'Demo':'Jury dashboard')+' listening at http://'+bind+':'+server.address().port))

