import fs from 'node:fs/promises'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {chromium} from 'playwright'
import {applyProfile,root} from './profile.mjs'
applyProfile()
const exec=promisify(execFile),checks=[]
const check=(name,ok,detail,optional=false)=>checks.push({name,status:ok?'OK':optional?'OPTIONAL':'MISSING',detail})
check('Node.js 24',Number(process.versions.node.split('.')[0])===24,process.versions.node)
check('macOS media extraction',process.platform==='darwin',process.platform)
try{const {stdout}=await exec('/usr/bin/swiftc',['--version'],{timeout:10000});check('Xcode Command Line Tools',true,stdout.split('\n')[0])}catch{check('Xcode Command Line Tools',false,'Run xcode-select --install')}
try{const {stdout}=await exec(process.env.JURY_PYTHON,['-c','import sys,pypdf,PIL; assert sys.version_info >= (3,11); print("Python",sys.version.split()[0],"pypdf",pypdf.__version__,"Pillow",PIL.__version__)'],{timeout:10000});check('Python environment',true,stdout.trim())}catch{check('Python environment',false,'Create .venv and install requirements.txt')}
try{await fs.access(chromium.executablePath());check('Chromium',true,'Installed')}catch{check('Chromium',false,'Run npx playwright install chromium')}
let soffice=process.env.SOFFICE_BINARY
if(!soffice)try{soffice=(await exec('which',['soffice'])).stdout.trim()}catch{}
soffice||='/Applications/LibreOffice.app/Contents/MacOS/soffice'
check('LibreOffice',await fs.access(soffice).then(()=>true,()=>false),'Required for PPTX/DOCX/Office conversion',true)
try{
 const profile=JSON.parse(await fs.readFile(path.join(root,'docs/scoring-profile.json')))
 for(const [file,sha]of Object.entries(profile.coreFilesSHA256))check('Scorer '+file,createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex')===sha,'Frozen scoring snapshot')
}catch(e){check('Scoring profile',false,e.message)}
try{
 const base='http://127.0.0.1:'+process.env.JURY_OLLAMA_PORT
 const data=await(await fetch(base+'/api/tags',{signal:AbortSignal.timeout(3000)})).json()
 const model=data.models?.find(m=>m.name===process.env.JURY_OLLAMA_MODEL||m.model===process.env.JURY_OLLAMA_MODEL)
 check('Ollama on '+process.env.JURY_OLLAMA_PORT,true,'Local endpoint reachable')
 check('Selected model',Boolean(model),model?.name||'Run OLLAMA_HOST=127.0.0.1:11435 ollama pull '+process.env.JURY_OLLAMA_MODEL)
}catch{check('Ollama',false,'Start npm run ollama in another terminal')}
for(const c of checks)console.log(c.status.padEnd(8)+c.name+' — '+c.detail)
if(checks.some(c=>c.status==='MISSING'))process.exitCode=1
