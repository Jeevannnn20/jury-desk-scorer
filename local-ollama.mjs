import {spawn} from 'node:child_process'

const port=Number(process.env.JURY_OLLAMA_PORT||11435)
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid JURY_OLLAMA_PORT')
try{
 await fetch('http://127.0.0.1:'+port+'/api/version',{signal:AbortSignal.timeout(1500)})
 console.error('Port '+port+' is already serving Ollama. Use that runtime or stop it before restarting this profile.')
 process.exit(1)
}catch{}
console.log('Starting local-only Ollama on 127.0.0.1:'+port+'. Keep this terminal open.')
const child=spawn(process.env.OLLAMA_BINARY||'ollama',['serve'],{
 stdio:'inherit',env:{...process.env,OLLAMA_HOST:'127.0.0.1:'+port,OLLAMA_NO_CLOUD:'1',OLLAMA_NOPRUNE:'1',
  OLLAMA_FLASH_ATTENTION:'0',OLLAMA_KV_CACHE_TYPE:'f16',OLLAMA_CONTEXT_LENGTH:process.env.JURY_OLLAMA_CONTEXT||'8192',OLLAMA_NUM_PARALLEL:'1',OLLAMA_MAX_LOADED_MODELS:'1',
  LLAMA_ARG_CACHE_RAM:process.env.JURY_OLLAMA_CACHE_MIB||'0',LLAMA_ARG_CTX_CHECKPOINTS:'0'}
})
child.on('error',error=>{console.error(error.message);process.exitCode=1})
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal))
child.on('exit',code=>{process.exitCode=code??0})
