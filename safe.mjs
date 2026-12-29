import https from 'node:https'
import dns from 'node:dns/promises'
import ipaddr from 'ipaddr.js'
import {isIP} from 'node:net'

export class Issue extends Error { constructor(message,code='input'){super(message);this.code=code} }
export const ensure=(ok,msg,code)=>{if(!ok)throw new Issue(msg,code)}
export function publicURL(s){
 let u;try{u=new URL(s)}catch{}
 ensure(u&&u.protocol==='https:'&&!u.port&&!u.password&&!u.username&&!isIP(u.hostname)&&/^[\w.-]+\.[a-z]{2,63}$/i.test(u.hostname)&&!/\.(internal|local|localhost|home|lan|onion|invalid|test|example)$/i.test(u.hostname),'Only public HTTPS links on standard ports are supported.')
 return u
}
export const externalIPv4=ip=>isIP(ip)===4&&ipaddr.parse(ip).range()==='unicast'&&!/^(192\.0\.0\.|192\.88\.99\.|198\.1[89]\.)/.test(ip)
export async function download(s,max,{redirects=4,timeout=45000,signal,accept='*/*'}={}){
 const u=publicURL(s)
 let ips
 try{ips=await dns.resolve4(u.hostname)}catch{throw new Issue('Host lookup failed. Check the link or network.','network')}
 ensure(ips.length&&ips.every(externalIPv4),'Non-public network address blocked.')
 const res=await new Promise((resolve,reject)=>{
  const req=https.get({hostname:u.hostname,path:u.pathname+u.search,servername:u.hostname,family:4,
   agent:false,lookup:(h,o,cb)=>o.all?cb(null,[{address:ips[0],family:4}]):cb(null,ips[0],4),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout),
   headers:{Accept:accept,'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36','Accept-Encoding':'identity'}},resolve)
  req.on('error',()=>reject(new Issue('Could not reach the public file securely.','network')))
 })
 const status=res.statusCode
 if(status>=300&&status<400&&res.headers.location&&redirects>0){
  res.destroy();return download(new URL(res.headers.location,u).href,max,{redirects:redirects-1,timeout,signal,accept})
 }
 if(status<200||status>=300){res.destroy();throw new Issue('The link returned HTTP '+status+'. Use an accessible file or include it in the ZIP.',status>=500||status===429?'network':'input')}
 if(Number(res.headers['content-length'])>max){res.destroy();throw new Issue('File exceeds the '+Math.ceil(max/1e6)+' MB limit.')}
 let size=0,chunks=[]
 try{for await(const c of res){size+=c.length;ensure(size<=max,'File exceeds the size limit.');chunks.push(c)}}catch(e){if(e instanceof Issue)throw e;throw new Issue('File transfer interrupted.','network')}
 return {bytes:Buffer.concat(chunks),headers:res.headers}
}
export function fileURL(raw){
 const u=publicURL(raw)
 if(['drive.google.com','docs.google.com'].includes(u.hostname)){
  const id=u.pathname.match(/\/d\/([\w-]+)/)?.[1]||u.searchParams.get('id')
  ensure(id&&/^[\w-]+$/.test(id),'Use a Drive file link instead of a folder.')
  const q=new URLSearchParams({id,export:'download'})
  if(u.searchParams.has('resourcekey'))q.set('resourcekey',u.searchParams.get('resourcekey'))
  return 'https://drive.usercontent.google.com/download?'+q
 }
 if(['dropbox.com','www.dropbox.com'].includes(u.hostname))u.searchParams.set('dl','1')
 return u.href
}
export function youtube(raw){
 let u;try{u=publicURL(raw)}catch{return ''}
 if(!/^(www\.|m\.)?youtube\.com$|^youtu\.be$/.test(u.hostname))return ''
 const id=u.hostname==='youtu.be'?u.pathname.slice(1):u.searchParams.get('v')||u.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)/)?.[1]
 ensure(id&&/^[\w-]{11}$/.test(id),'Invalid YouTube URL.')
 return 'https://www.youtube.com/watch?v='+id
}
