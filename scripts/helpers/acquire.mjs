import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {download,fileURL,publicURL} from '../../safe.mjs'
const root=path.resolve(process.env.JURY_RUN_DIR),all=JSON.parse(await fs.readFile(path.join(root,'candidates.json')))
const selected=process.env.ACQUIRE_IDS?.split(',')
const list=selected?all.filter(r=>selected.includes(r.id)):all
await fs.mkdir(path.join(root,'materials'),{recursive:true})
const save=async(file,bytes)=>{await fs.writeFile(file+'.part',bytes);await fs.rename(file+'.part',file)}
const decode=s=>s.replaceAll('&amp;','&').replaceAll('&#39;',"'").replaceAll('&quot;','"')
const isVideo=b=>b.subarray(4,8).toString()==='ftyp'||b.subarray(0,4).toString('hex')==='1a45dfa3'
const imageType=b=>b.subarray(0,3).toString('hex')==='ffd8ff'?'jpg':b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'png':''
async function media(url){
 let target=fileURL(url)
 for(let n=0;n<3;n++){
  const got=await download(target,350e6,{timeout:140000})
  const disposition=String(got.headers['content-disposition']||'')
  if(isVideo(got.bytes)||imageType(got.bytes)||got.bytes.subarray(0,5).toString()==='%PDF-'||/filename[^\r\n]*\.(?:html?|pptx|pdf|zip)/i.test(disposition))return got
  const html=got.bytes.subarray(0,300000).toString()
  if(!/drive|google/i.test(new URL(target).hostname))return got
  const form=html.match(/<form[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/i)
  if(!form)throw Error('Drive did not return readable video media; access or a direct file is needed.')
  const u=publicURL(decode(form[1]));if(!/(^|\.)(google\.com|googleusercontent\.com)$/.test(u.hostname))throw Error('Unexpected file download destination.')
  for(const input of form[2].matchAll(/<input\b[^>]*>/gi)){
   const name=input[0].match(/\bname="([^"]+)"/i)?.[1],value=input[0].match(/\bvalue="([^"]*)"/i)?.[1]
   if(name&&value!==undefined)u.searchParams.set(name,decode(value))
  }
  target=u.href
 }
 throw Error('Video access could not be established.')
}
let cursor=0
async function worker(){for(;;){const idx=cursor++;if(idx>=list.length)return;const r=list[idx],dir=path.join(root,'materials',r.id);await fs.mkdir(dir,{recursive:true});const state={id:r.id,team:r.team,row:r.row,deck:null,prototype:null,errors:[]}
 try{
  const existing=JSON.parse(await fs.readFile(path.join(dir,'acquisition.json')));if(existing.complete&&!process.env.RETRY_PROTOTYPE){console.log(JSON.stringify({id:r.id,event:'cached'}));continue}
 }catch{}
 try{
  const rawPath=decodeURIComponent(new URL(r.deck).pathname),ext=rawPath.split('.').at(-1).toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,8)||'bin'
  const file='submitted-deck.'+ext,target=path.join(dir,file)
  try{await fs.access(target)}catch{const got=await download(r.deck,80e6,{timeout:80000});await save(target,got.bytes)}
  state.deck={file,extension:ext,bytes:(await fs.stat(target)).size}
 }catch(e){state.errors.push({kind:'deck',message:e.message})}
 if(r.video){try{
  const u=new URL(r.video)
  if(/(?:youtube\.com|youtu\.be|vimeo\.com|loom\.com)$/.test(u.hostname))throw Error('Streaming-only walkthrough: no authorized downloadable local file was obtained.')
  const existing=path.join(dir,'prototype.mp4')
  if(await fs.access(existing).then(()=>true,()=>false))state.prototype={file:'prototype.mp4',kind:'video',bytes:(await fs.stat(existing)).size}
  else{
   const got=await media(r.video),image=imageType(got.bytes),disposition=String(got.headers['content-disposition']||'')
   let kind,ext
   if(isVideo(got.bytes)){kind='video';ext='mp4'}
   else if(image){kind='image';ext=image}
   else if(got.bytes.subarray(0,5).toString()==='%PDF-'){kind='document';ext='pdf'}
   else if(/\.html?/i.test(disposition)){kind='html';ext='html'}
   else if(/\.pptx/i.test(disposition)){kind='document';ext='pptx'}
   else throw Error('An accessible prototype UI or supported media file was not established.')
   const file='prototype.'+ext;await save(path.join(dir,file),got.bytes);state.prototype={file,kind,bytes:got.bytes.length}
  }
 }catch(e){state.errors.push({kind:'prototype',message:e.message})}}
 if(!state.prototype&&r.live)state.prototype={kind:'live',url:r.live}
 state.complete=true
 await save(path.join(dir,'acquisition.json'),JSON.stringify(state,null,2))
 console.log(JSON.stringify({id:r.id,row:r.row,deck:state.deck?.extension,prototype:state.prototype?.kind,errors:state.errors}))
}}
await Promise.all([worker(),worker()])
