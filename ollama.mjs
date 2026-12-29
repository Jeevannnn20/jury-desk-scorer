import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {ensure,Issue} from './safe.mjs'

export const ollamaModel=process.env.JURY_OLLAMA_MODEL||'gemma3:4b'
if(!['gemma3:4b','qwen3:1.7b'].includes(ollamaModel))throw new Error('JURY_OLLAMA_MODEL must be gemma3:4b or qwen3:1.7b.')
const port=Number(process.env.JURY_OLLAMA_PORT||'11434')
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid JURY_OLLAMA_PORT.')
const origin='http://127.0.0.1:'+port
const context=Number(process.env.JURY_OLLAMA_CONTEXT||6144)
const gpuLayers=process.env.JURY_OLLAMA_GPU_LAYERS===undefined?undefined:Number(process.env.JURY_OLLAMA_GPU_LAYERS)
if(!Number.isInteger(context)||context<2048||context>16384)throw new Error('Invalid JURY_OLLAMA_CONTEXT.')
if(gpuLayers!==undefined&&(!Number.isInteger(gpuLayers)||gpuLayers<0||gpuLayers>999))throw new Error('Invalid JURY_OLLAMA_GPU_LAYERS.')
const exec=promisify(execFile)
const source=fileURLToPath(new URL('./local-media.swift',import.meta.url))
let mediaWorker
let cacheDir
export function configureMediaCache(dir){cacheDir=path.resolve(dir)}
async function localAPI(endpoint,body,timeout){
 try{
  const response=await fetch(origin+endpoint,{
   method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(timeout),redirect:'error'
  })
  const data=await response.json()
  if(response.status===404)throw new Issue('The local model is missing. Run ollama pull '+ollamaModel+', then retry.','ollama')
  if(!response.ok){
   const detail=String(data.error||'')
   const hint=/memory|allocat/i.test(detail)?' Close memory-intensive apps before retrying.':''
   throw new Issue('Ollama returned HTTP '+response.status+'.'+hint,'ollama')
  }
  return data
 }catch(e){
  if(e instanceof Issue)throw e
  if(e.name==='TimeoutError')throw new Issue('Ollama did not respond within '+Math.ceil(timeout/1000)+' seconds. Check the runtime before resuming the queue.','ollama')
  throw new Issue('Cannot reach Ollama at '+origin+'. Start Ollama and retry.','ollama')
 }
}
async function streamChat(body){
 const controller=new AbortController()
 const started=performance.now()
 let firstTokenMs,content='',last={},pending='',idle
 const reset=ms=>{clearTimeout(idle);idle=setTimeout(()=>controller.abort(),ms);idle.unref?.()}
 reset(300000)
 try{
  const response=await fetch(origin+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(900000)])})
  if(!response.ok){
   const detail=await response.json().catch(()=>({}))
   if(response.status===404)throw new Issue('The local model is missing. Run ollama pull '+ollamaModel+', then retry.','ollama')
   throw new Issue('Ollama returned HTTP '+response.status+(/memory|allocat/i.test(String(detail.error||''))?'. The model did not fit in available memory.':'.'),'ollama')
  }
  const accept=line=>{
   if(!line.trim())return
   const item=JSON.parse(line)
   if(item.error)throw new Issue('Ollama stopped inference: '+String(item.error).slice(0,180),'ollama')
   const piece=item.message?.content||''
   if(item.message?.thinking){firstTokenMs??=performance.now()-started;reset(120000)}
   if(piece){firstTokenMs??=performance.now()-started;content+=piece;reset(120000)}
   if(item.done)last=item
  }
  const decoder=new TextDecoder()
  for await(const chunk of response.body){
   pending+=decoder.decode(chunk,{stream:true})
   let end
   while((end=pending.indexOf('\n'))>=0){accept(pending.slice(0,end));pending=pending.slice(end+1)}
  }
  pending+=decoder.decode();accept(pending)
  return {...last,message:{role:'assistant',content},firstTokenMs:Math.round(firstTokenMs||0),wallMs:Math.round(performance.now()-started)}
 }catch(e){
  if(e instanceof Issue)throw e
  if(controller.signal.aborted||e.name==='TimeoutError'||e.name==='AbortError')throw new Issue('Ollama stopped making progress or exceeded the local review time limit. The queue is paused; no cloud fallback was used.','ollama')
  throw new Issue('The local Ollama response was interrupted. Check the runtime and retry.','ollama')
 }finally{clearTimeout(idle)}
}
async function getMediaWorker(){
 ensure(process.platform==='darwin','The Ollama PDF and video extractor currently requires macOS.','ollama')
 if(!mediaWorker){
  mediaWorker=(async()=>{
   const dir=cacheDir||await fs.mkdtemp(path.join(os.tmpdir(),'jury-media-worker-'))
   await fs.mkdir(dir,{recursive:true,mode:0o700})
   const hash=createHash('sha256').update(await fs.readFile(source)).digest('hex').slice(0,16)
   const binary=path.join(dir,'extract-'+hash)
   try{await fs.access(binary,1);return binary}catch{}
   const temporary=binary+'.building'
   try{
    await exec('/usr/bin/swiftc',['-module-cache-path',path.join(dir,'modules'),source,'-O','-o',temporary],{timeout:180000})
    await fs.rename(temporary,binary)
    return binary
   }catch(e){
    await fs.rm(temporary,{force:true})
    throw new Issue(e.killed?'Building the macOS media helper timed out. Apply Ollama again to retry.':'Could not build the macOS media helper. Install Xcode Command Line Tools with xcode-select --install.','ollama')
   }
  })().catch(error=>{mediaWorker=undefined;throw error})
 }
 return mediaWorker
}
export async function verifyOllama(){
 const data=await localAPI('/api/tags',undefined,5000)
 ensure(data.models?.some(x=>x.name===ollamaModel||x.model===ollamaModel),'Install the local model with ollama pull '+ollamaModel+', then try again.','ollama')
 await getMediaWorker()
}
export async function localEvidence(bytes,kind,mime){
 const binary=await getMediaWorker()
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'jury-media-'))
 try{
  const extension=kind==='pdf'?'.pdf':mime==='video/quicktime'?'.mov':mime==='video/webm'?'.webm':'.mp4'
  const input=path.join(dir,'input'+extension)
  await fs.writeFile(input,bytes)
  let result
  try{
   const {stdout}=await exec(binary,[kind,input,dir],{timeout:35000,maxBuffer:128000})
   result=JSON.parse(stdout)
  }catch{
   const message=kind==='pdf'?'The local extractor could not read the PDF. Use an unlocked PDF.':'The local extractor could not read the walkthrough. Try an H.264 MP4 in the ZIP.'
   throw new Issue(message)
  }
  const images=[]
  for(const e of result.evidence){
   const data=await fs.readFile(path.join(dir,e.file))
   images.push({...e,data:data.toString('base64')})
  }
  return {count:result.count,images}
 }finally{
  await fs.rm(dir,{recursive:true,force:true})
 }
}
export async function askOllama({task,parts,schema,max,record,cpuOnly,thinking}){
 const images=[],evidence=[]
 for(const part of parts){
  if(part.text!==undefined)evidence.push(part.text)
  else if(part.inlineData?.mimeType.startsWith('image/')){
   images.push(part.inlineData.data)
   evidence.push('[Image '+images.length+']')
  }else throw new Issue('The local model requires extracted slide images and video frames.','response')
 }
 const data=await streamChat({
  model:ollamaModel,stream:true,keep_alive:'10m',format:schema,
  ...(ollamaModel.startsWith('qwen3:')?{think:thinking??process.env.JURY_OLLAMA_THINKING==='1'}:{}),
  options:{temperature:0,num_ctx:context,num_batch:64,num_thread:4,num_predict:max,use_mmap:true,...(gpuLayers===undefined?{}:{num_gpu:gpuLayers}),...(cpuOnly?{num_gpu:0}:{})},
  messages:[{role:'user',content:task+'\n\nEVIDENCE START\n'+evidence.join('\n')+'\nEVIDENCE END. Return the requested JSON. The rubric and JSON schema govern the output.',images}]
 })
 record({
  durationMs:Math.round((data.total_duration||0)/1e6),
  loadMs:Math.round((data.load_duration||0)/1e6),
  firstTokenMs:data.firstTokenMs,
  wallMs:data.wallMs,
  inputTokens:data.prompt_eval_count??0,
  outputTokens:data.eval_count??0,
  inputMs:Math.round((data.prompt_eval_duration||0)/1e6),
  outputMs:Math.round((data.eval_duration||0)/1e6),
  thinking:ollamaModel.startsWith('qwen3:')&&(thinking??process.env.JURY_OLLAMA_THINKING==='1'),
  nativeMetrics:Object.fromEntries(Object.entries(data).filter(([key,value])=>/duration|count/.test(key)&&typeof value==='number'))
 })
 ensure(data.done===true&&data.done_reason!=='length','The local model reached its response limit before completing the scorecard.','response')
 try{return JSON.parse(data.message.content)}catch{throw new Issue('The local model returned invalid scorecard JSON.','response')}
}

