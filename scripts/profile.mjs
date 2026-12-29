import path from 'node:path'
import {fileURLToPath} from 'node:url'
export const root=fileURLToPath(new URL('../',import.meta.url))
export function applyProfile(){
 process.env.JURY_OLLAMA_MODEL??='qwen3:1.7b'
 process.env.JURY_OLLAMA_CONTEXT??='8192'
 process.env.JURY_OLLAMA_GPU_LAYERS??='99'
 process.env.JURY_OLLAMA_PORT??='11435'
 process.env.JURY_OLLAMA_CACHE_MIB??='1024'
 process.env.JURY_LOCAL_ONLY='1'
 process.env.JURY_PYTHON??=path.join(root,'.venv/bin/python3')
}
export function parseArgs(args){
 const result={}
 for(let i=0;i<args.length;i++){
  const key=args[i]
  if(['--help','--dry-run'].includes(key)){result[key.slice(2)]=true;continue}
  if(!['--csv','--batch','--resume','--from-row','--to-row','--target','--runs','--merge-id'].includes(key)||!args[i+1]||args[i+1].startsWith('--'))throw Error('Unknown option or missing value: '+key)
  if(result[key.slice(2)]!==undefined)throw Error('Repeated option: '+key)
  result[key.slice(2)]=args[++i]
 }
 return result
}
export const batchName=name=>{if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name||''))throw Error('Use a batch name containing letters, numbers, hyphens or underscores.');return name}
export const runPath=name=>path.join(root,'.jury/runs',batchName(name))
