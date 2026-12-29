import fs from 'node:fs/promises'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {root} from './profile.mjs'
let files
try{files=execFileSync('git',['ls-files','-z','--cached'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)}catch{throw Error('Initialize Git and stage the source files before checking the repository.')}
const blocked=[]
for(const file of files){
 if(/(^|\/)(?:node_modules|\.venv|\.jury|data|materials|scorecards|private|outputs|submissions)(\/|$)/i.test(file)||/\.env(\.|$)/.test(file)&&file!=='.env.example'||/\.(sqlite\d?|db|mp4|mov|webm|pptx|docx)$/i.test(file)||/\.csv$/i.test(file)&&!file.startsWith('examples/')||/\.zip$/i.test(file)&&file!=='benchmark/synthetic-evidence.zip')blocked.push(file+' (private/runtime file)')
 if(!/\.(?:mjs|js|cjs|py|json|md|txt|ya?ml|html|css|example|gitignore)$/.test(file))continue
 const text=await fs.readFile(path.join(root,file),'utf8')
 if(/\/Users\/[a-zA-Z0-9_.-]+\//.test(text)||/storage\.tally\.so\/private\//.test(text)||/accessToken=[A-Za-z0-9_-]{15,}/.test(text)||/\b(?:ghp_|github_pat_|AIza)[A-Za-z0-9_]{20,}/.test(text))blocked.push(file+' (personal path or credential/link pattern)')
}
if(blocked.length)throw Error('Do not commit these files:\n'+blocked.join('\n'))
console.log('Privacy check passed for '+files.length+' staged/tracked source files. Runtime data, submissions and signed links must remain outside Git.')
