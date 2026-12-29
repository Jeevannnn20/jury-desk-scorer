import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import yauzl from 'yauzl'
import {ensure,Issue} from './safe.mjs'
import {pipeline} from 'node:stream/promises'
import {Transform} from 'node:stream'

export const hash=txt=>createHash('sha256').update(txt).digest('hex')
export const cap=n=>{let size=0;return new Transform({transform(c,_,done){size+=c.length;done(size>n?new Issue('Upload exceeds size limit.'):null,c)}})}
const key=s=>s.normalize('NFKC').toLowerCase().trim()
function name(s){
 try{return decodeURIComponent(new URL(s).pathname.split('/').pop())}catch{return s.split(/[\\/]/).pop()}
}
export async function unpack(filename,dir){
 const zip=await new Promise((resolve,reject)=>yauzl.open(filename,{lazyEntries:true},(e,z)=>e?reject(new Issue('Cannot open ZIP archive.')):resolve(z)))
 const files=[]
 let size=0,count=0
 try{await new Promise((resolve,reject)=>{
  zip.once('end',resolve);zip.on('error',()=>reject(new Issue('Invalid ZIP.')))
  zip.on('entry',async entry=>{
   try{
    ensure(++count<=30000,'Too many archive entries.')
    if(!entry.fileName.startsWith('__MACOSX/')&&/\.(pdf|mp4|mov|webm)$/i.test(entry.fileName)){
     const pdf=/\.pdf$/i.test(entry.fileName),file=randomUUID()+(pdf?'.pdf':'.video')
     size+=entry.uncompressedSize
     const max=pdf?20e6:150e6
     ensure(entry.uncompressedSize<=max&&size<=4e9,'Expanded ZIP exceeds 4 GB, a PDF exceeds 20 MB or a video exceeds 150 MB.')
     const stream=await new Promise((res,rej)=>zip.openReadStream(entry,(e,s)=>e?rej(e):res(s)))
     await pipeline(stream,cap(max),fs.createWriteStream(path.join(dir,file),{flags:'wx'}))
     files.push({file,original:key(entry.fileName),pdf})
    }
    zip.readEntry()
   }catch(e){reject(e instanceof Issue?e:new Issue('Failed to read an archive entry.'))}
  });zip.readEntry()
 })}finally{zip.close()}
 return files
}
function match(files,ref,id,pdf){
 const n=key(name(ref)),identifier=key(id)
 const list=files.filter(f=>f.pdf===pdf)
 const byid=identifier?list.filter(f=>f.original.split('/').some(s=>s===identifier||s.startsWith(identifier+'.')||s.startsWith(identifier+'_')||s.startsWith(identifier+'-'))):[]
 if(byid.length===1)return byid[0].file
 const exact=(byid.length?byid:list).filter(f=>n&&f.original.split('/').pop()===n)
 if(exact.length===1)return exact[0].file
 return ''
}
export function normalize(row,files=[]){
 const clean=x=>String(x||'').replace(/[\x00-\x1f]/g,' ').trim()
 const link=s=>{
  s=clean(s);ensure(s.length<=12000,'Link exceeds 12,000 characters.')
  return s.match(/https:\/\/[^\s<>"\])]+/i)?.[0]||s
 }
 let [team,id,deck,proto,video,live]=['team','id','deck','proto','video','live'].map(k=>clean(row[k]))
 ensure(team.length<=240&&id.length<=180,'Team name or submission ID exceeds the limit.')
 deck=link(deck);video=link(video);live=link(live);proto=link(proto)
 if(proto&&proto!==video&&proto!==live){
  if(/(?:drive|docs)\.google\.com\/|drive\.usercontent\.google\.com\/|dropbox\.com\/|youtu\.be\/|youtube\.com\/|vimeo\.com\/|loom\.com\/|\.(mp4|webm|mov)(?:[?#]|$)/i.test(proto))video||=proto
  else live||=proto
 }
 const pdfFile=match(files,deck,id,true),videoFile=match(files,video,id,false)
 const unique=id?'tally:'+id:'hash:'+hash(JSON.stringify([team,deck,video,live]))
 const type=(video||videoFile?'Video':'')+(live?((video||videoFile?' + ':'')+(/https:\/\/(?:www\.)?figma\.com\//i.test(live)?'Figma':'Web')):'')||'Missing'
 return {team:team||id||'Unnamed team',id,deck,video,live,pdfFile,videoFile,type,unique}
}
