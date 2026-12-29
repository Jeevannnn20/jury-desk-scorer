import {chromium} from 'playwright'
import {download,publicURL,ensure,Issue} from './safe.mjs'
import fs from 'node:fs'
const width=1080,height=760
const danger=/pay\b|payment|order now|place order|confirm order|purchase|checkout|buy now|delete|login|sign[ -]?(in|up|out)|send\b|invite\b|submit|oauth|logout|register|book now|subscribe|password|upload|share\b|otp\b|remove account|download|approve\b|complete order|post now/i
export const figmaURL=u=>/^(www\.)?figma\.com$/.test(u.hostname)
export function clickAllowed(a,target){
 return a.action==='click'&&[a.x,a.y].every(n=>Number.isInteger(n)&&n>=0&&n<=1000)&&target?.safe&&!danger.test([a.goal,target.label].join(' '))
}
export async function explore({url,plan,shotsDir,limit=5,fixture,stage,captureText=false}){
 const u=fixture?new URL('https://fixture.invalid/'):publicURL(url)
 const figma=figmaURL(u)
 ensure(!figma||u.pathname.startsWith('/proto/'),'Figma needs a presentation link starting with /proto/.')
 const log=[],images=[],screens=[],start=Date.now()
 let browser,blocked=0,requests=0,total=0,stop='Action limit reached',reason='',actionCount=0
 const controller=new AbortController()
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','HOME','USER','LANG','TMPDIR','DISPLAY','XDG_RUNTIME_DIR','SystemRoot','TEMP','TMP','LOCALAPPDATA'].includes(k)))
 try{
  try{browser=await chromium.launch({headless:true,chromiumSandbox:true,env,proxy:{server:'http://127.0.0.1:1',bypass:'<-loopback>'},args:['--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--host-resolver-rules=MAP * ~NOTFOUND']})}
  catch{throw new Issue('Chromium could not start. Run the included browser setup and retry.')}
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',acceptDownloads:false,permissions:[]})
  const page=await ctx.newPage()
  page.setDefaultTimeout(8000)
  ctx.on('page',p=>{if(p!==page)p.close().catch(()=>{})})
  page.on('dialog',d=>d.dismiss().catch(()=>{}))
  await ctx.routeWebSocket(/.*/,s=>{blocked++;s.close()})
  await ctx.route('**/*',async route=>{
   try{
    const req=route.request(),s=req.url(),kind=req.resourceType()
    if(fixture&&s===u.href)return await route.fulfill({contentType:'text/html',body:fixture})
    const dest=publicURL(s)
    const same=dest.origin===u.origin
    const staticResource=['script','image','stylesheet','font'].includes(kind)
    const cdn=figma?/(^|\.)(figma\.com|figmausercontent\.com|figma-alpha-api\.s3\.us-west-2\.amazonaws\.com)$/.test(dest.hostname):staticResource&&['fonts.gstatic.com','fonts.googleapis.com','cdn.jsdelivr.net','unpkg.com','images.unsplash.com','cdn.tailwindcss.com'].includes(dest.hostname)
    if(fixture||++requests>190||total>48e6||req.method()!=='GET'||(!same&&!cdn)||kind==='document'&&(!same||req.frame()!==page.mainFrame())||danger.test(decodeURIComponent(dest.pathname))&&!staticResource||actionCount>0&&!staticResource&&kind!=='document'&&!(figma&&same))throw Error()
    const {bytes,headers}=await download(s,8e6,{redirects:0,timeout:11000,signal:controller.signal,accept:req.headers().accept||'*/*'})
    total+=bytes.length
    const h={'content-type':headers['content-type']||'application/octet-stream'}
    for(const k of ['content-security-policy','x-content-type-options','access-control-allow-origin','cross-origin-resource-policy','content-encoding'])if(headers[k])h[k]=String(headers[k])
    await route.fulfill({status:200,headers:h,body:bytes})
   }catch{blocked++;await route.abort().catch(()=>{})}
  })
  await page.goto(u.href,{waitUntil:'domcontentloaded',timeout:28000})
  let last='Starting screen'
  for(let i=0;i<=limit;i++){
   await page.waitForTimeout(fixture?50:i?1050:figma?5500:2200)
   const here=new URL(page.url())
   if(here.origin!==u.origin||await page.locator('input[type=password]:visible').count()||/\/(login|signin|checkout|payment|auth)(\/|$)/i.test(here.pathname)){reason='Access gate or sensitive step';break}
   const img=await page.screenshot({type:'jpeg',quality:80,timeout:9000})
   if(images.at(-1)?.equals(img)&&last!=='wait'){reason='The interaction left the visible screen unchanged.';break}
   images.push(img);log.push(last)
   let snapshot
   if(captureText){
    snapshot=await page.evaluate(()=>{
     const text=[],walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
     let node
     while((node=walker.nextNode())){
      const parent=node.parentElement,value=node.textContent.replace(/\s+/g,' ').trim()
      if(!parent||!value||['SCRIPT','STYLE','NOSCRIPT'].includes(parent.tagName))continue
      const style=getComputedStyle(parent);if(style.visibility==='hidden'||style.display==='none')continue
      const range=document.createRange();range.selectNodeContents(node);const r=range.getBoundingClientRect()
      if(r.width&&r.height&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth)text.push(value)
     }
     const targets=[...document.querySelectorAll('button,a,[role=button]')].map(el=>{
      const r=el.getBoundingClientRect(),href=el.closest('a')?.href
      const unsafe=el.closest('form,[contenteditable],iframe,[download],[target=_blank]')||href&&new URL(href,location.href).origin!==location.origin
      return {label:(el.getAttribute('aria-label')||el.innerText||'').trim().slice(0,140),safe:!unsafe,x:Math.round((r.x+r.width/2)/innerWidth*1000),y:Math.round((r.y+r.height/2)/innerHeight*1000),visible:r.width>0&&r.height>0&&r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth}
     }).filter(t=>t.visible&&t.label)
     return {text:text.join(' ').slice(0,4000),bodyText:(document.body.innerText||'').slice(0,35000),targets,title:document.title}
    })
    screens.push({...snapshot,action:last,file:images.length+'.jpg'})
   }
   fs.mkdirSync(shotsDir,{recursive:true});fs.writeFileSync(shotsDir+'/'+images.length+'.jpg',img)
   if(i===limit||Date.now()-start>180000)break
   stage('Testing prototype · step '+(i+1)+' of '+limit)
   const a=await plan(img,log,snapshot)
   if(a.action==='stop'){stop=String(a.goal).slice(0,160);break}
   if(a.action==='click'){
    const x=Math.min(width-1,Math.round(a.x*width/1000)),y=Math.min(height-1,Math.round(a.y*height/1000))
    const target=await page.evaluate(([x,y])=>{
     const e=document.elementFromPoint(x,y)
     if(!e)return null
     const el=e.closest('button,a,input,select,textarea,[role=button],[contenteditable]')||e
     const href=el.closest('a')?.href
     const unsafe=el.closest('form,input,select,textarea,[contenteditable],iframe,[download],[target=_blank]')||href&&new URL(href,location.href).origin!==location.origin
     return {safe:!unsafe,label:[el.innerText?.slice(0,140),el.getAttribute('aria-label'),el.title,href].join(' ')}
    },[x,y])
    if(!clickAllowed(a,target)){reason='Stopped before a restricted interaction.';break}
    actionCount++;await page.mouse.click(x,y)
    last='Click ('+x+', '+y+') · '+String(a.goal).slice(0,120)
   }else if(['up','down'].includes(a.action)){await page.mouse.wheel(0,a.action==='up'?-435:435);last='Scroll '+a.action}
   else if(a.action==='wait')last='wait'
   else{reason='Invalid step proposed.';break}
  }
 }catch(e){
  if(e instanceof Issue&&e.code!=='input')throw e
  reason=e instanceof Issue?e.message:'The prototype could not load in the restricted browser.'
 }finally{controller.abort();await browser?.close().catch(()=>{})}
 return {images,log,screens,blocked,stop:reason||stop,reason,figma}
}
