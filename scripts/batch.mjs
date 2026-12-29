import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {applyProfile,parseArgs,batchName,runPath,root} from './profile.mjs'
import {normalizeCSV,csv} from './csv.mjs'
import {finalizeRun} from './finalize-run.mjs'
const options=parseArgs(process.argv.slice(2))
if(options.help){console.log(`New run: npm run batch -- --csv "/path/submissions.csv" --batch alice-001 --from-row 2 --to-row 201 --target 50
Resume:  npm run batch -- --resume alice-001
Preview: add --dry-run (reads CSV only; no download or inference)
CSV rows include the header: first submission is row 2. --to-row is an inclusive boundary. Never assign overlapping row ranges to teammates.`);process.exit(0)}
applyProfile()
const name=batchName(options.resume||options.batch),work=runPath(name),configFile=path.join(work,'config.json')
let config
const sha=x=>createHash('sha256').update(x).digest('hex')
if(options.resume){
 if(Object.keys(options).some(k=>!['resume','dry-run'].includes(k)))throw Error('Resume uses the saved source, row range and profile; do not pass new settings.')
 config=JSON.parse(await fs.readFile(configFile))
 if(config.model!==process.env.JURY_OLLAMA_MODEL||config.context!==Number(process.env.JURY_OLLAMA_CONTEXT))throw Error('Resume model/context differ from the saved run. Restore the original profile.')
}else{
 if(Object.keys(options).some(k=>!['csv','batch','from-row','to-row','target','dry-run'].includes(k)))throw Error('Unknown option for a new batch. See --help.')
 if(!options.csv)throw Error('Provide --csv and --batch, or use --resume. See --help.')
 if(await fs.access(configFile).then(()=>true,()=>false))throw Error('This batch exists; use --resume or choose a new batch name.')
 const input=await fs.readFile(path.resolve(options.csv),'utf8'),rows=normalizeCSV(input)
 const from=Number(options['from-row']||2),to=Number(options['to-row']||rows.length+1),target=Number(options.target||50)
 if(!Number.isInteger(from)||!Number.isInteger(to)||from<2||to<from||to>rows.length+1||!Number.isInteger(target)||target<1||target>500)throw Error('Invalid row range or target. Bounds must refer to rows in this CSV.')
 config={batch:name,fromRow:from,toRow:to,target,sourceSHA256:sha(input),model:process.env.JURY_OLLAMA_MODEL,context:Number(process.env.JURY_OLLAMA_CONTEXT),sourceRecords:rows.length}
 await fs.mkdir(work,{recursive:true,mode:0o700});await fs.writeFile(configFile,JSON.stringify(config,null,2),{mode:0o600})
 await fs.writeFile(path.join(work,'normalized-submissions.csv'),'\uFEFF'+csv([Object.keys(rows[0]),...rows.map(r=>Object.values(r))]),{mode:0o600})
 for(const f of ['candidates.json','missing-fields.json'])await fs.writeFile(path.join(work,f),'[]\n')
}
if(options['dry-run']){
 const rows=normalizeCSV(await fs.readFile(path.join(work,'normalized-submissions.csv'),'utf8')).slice(config.fromRow-2,config.toRow-1)
 const eligible=rows.filter(r=>r['Business Case PDF']&&(r['Walkthrough Video']||r['Live Prototype URL'])).length
 console.log(JSON.stringify({batch:name,fromRow:config.fromRow,toRow:config.toRow,records:rows.length,withBothLinks:eligible,missingRequiredLink:rows.length-eligible,target:config.target,dryRun:true,noDownloads:true,noInference:true}));process.exit(0)
}
if(process.platform!=='darwin')throw Error('The media scorer requires macOS. See docs/SETUP.md.')
const lock=path.join(work,'worker.lock')
try{const fh=await fs.open(lock,'wx');await fh.writeFile(String(process.pid));await fh.close()}catch(e){if(e.code==='EEXIST')throw Error('A worker lock exists. Confirm this run is stopped before removing .jury/runs/'+name+'/worker.lock.');throw e}
try{
 const tags=await(await fetch('http://127.0.0.1:'+process.env.JURY_OLLAMA_PORT+'/api/tags',{signal:AbortSignal.timeout(5000)})).json()
 const installed=tags.models?.find(m=>m.name===config.model||m.model===config.model)
 if(!installed)throw Error('Install '+config.model+' and start npm run ollama first.')
 if(config.modelDigest&&installed.digest!==config.modelDigest)throw Error('The installed model changed since this run started.')
 config.modelDigest=installed.digest;await fs.writeFile(configFile,JSON.stringify(config,null,2),{mode:0o600})
 const env={...process.env,JURY_RUN_DIR:work,JURY_BATCH:name,JURY_START_ROW:String(config.fromRow),JURY_END_ROW:String(config.toRow),JURY_TARGET:String(config.target)}
 const child=spawn('/usr/bin/caffeinate',['-i',process.execPath,path.join(root,'scripts/worker.mjs')],{cwd:root,env,stdio:'inherit'})
 const stop=signal=>child.kill(signal)
 const interrupt=()=>stop('SIGINT'),terminate=()=>stop('SIGTERM')
 process.once('SIGINT',interrupt);process.once('SIGTERM',terminate)
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve(code??(signal?130:1)))})
 process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',terminate)
 if(await fs.access(path.join(work,'checkpoint.json')).then(()=>true,()=>false))await finalizeRun(work)
 process.exitCode=code
}finally{await fs.rm(lock,{force:true})}
