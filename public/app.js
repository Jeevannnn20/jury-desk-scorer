const $=s=>document.querySelector(s)
const esc=v=>String(v??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]))
const ic=k=>window.icons[k]||''
const nf=new Intl.NumberFormat('en-IN')
const count=n=>nf.format(n)
const names={overview:'Overview',submissions:'Submissions',queue:'Review queue',settings:'Settings'}
const label={scored:'Scored',waiting:'Evidence needed',queued:'Queued',running:'Testing',failed:'Failed'}
const statuses=['scored','running','queued','waiting','failed']
const state={rows:[],config:{},rubric:null,query:'',filter:'all',sort:'recent',page:0,zip:null,parsed:null,original:null,detail:null,shot:null}
const main=$('#main'),modal=$('#modal'),drawer=$('#drawer')
let navState='',fingerprint='',toastTimer,editSettings=false
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=ic(e.dataset.icon))
function toast(msg){
 const el=$('#toast');el.textContent=msg;el.classList.add('show')
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),4200)
}
async function api(url,method='GET',body){
 const opts={method,headers:{'x-jury-client':'dashboard'}}
 if(body instanceof File){opts.body=body;opts.headers['Content-Type']='application/zip'}
 else if(body!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body)}
 const r=await fetch(url,opts)
 const data=await r.json()
 if(!r.ok)throw new Error(data.error||'Request failed.')
 return data
}
const view=()=>names[location.hash.slice(1)]?location.hash.slice(1):'overview'
function button(text,icon,act,extra=''){return `<button type="button" class="btn ${extra}" data-act="${act}">${ic(icon)}${esc(text)}</button>`}
function pill(status,text,dot=false){return `<span class="pill ${esc(status.replaceAll(' ','-'))}">${dot?'<span class="dot"></span>':''}${esc(text??label[status]??status)}</span>`}
function head(section,title,body,actions=''){return `<div class="heading"><div><div class="kicker">${section}</div><h1>${title}</h1><p>${body}</p></div>${actions?'<div class="actions">'+actions+'</div>':''}</div>`}
function render(){
 const v=view(),cfg=state.config
 $('#crumb').textContent=names[v]
 document.querySelectorAll('[data-view]').forEach(a=>{a.classList.toggle('active',a.dataset.view===v);if(a.dataset.view===v)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')})
 const pending=state.rows.filter(r=>['queued','running'].includes(r.status)).length
 $('#nav-count').textContent=pending||''
 const conn=$('#connection')
 conn.classList.toggle('warn',!cfg.key&&!cfg.demo)
 conn.innerHTML=`<span class="dot"></span>${cfg.demo?'Demo workspace':cfg.provider==='ollama'?'Ollama · Local':cfg.key?'Gemini connected':'Gemini setup needed'}`
 if(v==='settings'){if(!editSettings)settings();return}
 const q=(''+state.query).trim().toLowerCase()
 if(v==='overview'){
  const cnt=k=>state.rows.filter(r=>r.status===k).length,all=state.rows.length,done=cnt('scored'),ranked=state.rows.filter(r=>r.status==='scored'&&!r.provisional),av=ranked.length?Math.round(ranked.reduce((a,b)=>a+b.score,0)/ranked.length)+'/100':'—'
  const flags=state.rows.filter(r=>r.flags||['waiting','failed'].includes(r.status)).length
  const pct=all?Math.round(done*100/all):0
  const card=(name,n,icon,cls,desc)=>`<div class="stat"><p>${name}</p><span class="tile-icon ${cls}">${ic(icon)}</span><strong>${n}</strong><small>${desc}</small></div>`
  const queueLabel=cfg.paused?'Paused':!cfg.key?'Needs setup':pending?'Active':'Ready'
  main.innerHTML=head('Food for Thought 2.0','Review overview','Import submissions, track AI reviews and verify claims against prototype evidence.',`<a class="btn" href="/api/export" download>${ic('download')} Export scores</a>`+button('Import from Tally','upload','import','primary'))+
  (!cfg.key&&!cfg.demo?`<div class="alert">Choose a scoring provider in <a href="#settings">Settings</a> to start automatic reviews. You can import submissions first.</div>`:'')+
  `<div class="stats">${card('Submissions',count(all),'inbox','slate',all?'Across all imported batches':'Ready for a Tally import')}${card('Scored',count(done),'circle-check','',count(pending)+' in the review queue')}${card('Needs attention',count(flags),'flag','orange','Flagged, failed or missing evidence')}${card('Average score',av,'chart-no-axes-column','',ranked.length?'Across '+count(ranked.length)+' ranked submissions':'Based on ranked submissions')}</div>
  <div class="grid"><section class="panel pad"><div class="panel-head"><div><h2>Review progress</h2><p>${count(done)} of ${count(all)} submissions scored</p></div>${pill(cfg.paused?'waiting':'scored',queueLabel,true)}</div><div class="progress" role="progressbar" aria-label="Submissions scored" aria-valuenow="${pct}"><div style="width:${pct}%"></div></div><div class="between"><span>${count(cnt('running'))} testing · ${count(cnt('queued'))} queued</span><span>${pct}% complete</span></div></section>
  <section class="panel pad split"><div class="panel-head"><div><h2>Competition rubric</h2><p>Published evaluation split</p></div><a class="btn small ghost" href="#settings">View rubric ${ic('arrow-up-right')}</a></div><div class="split-bar"><b></b><b></b></div><div class="split-label"><span><strong>70%</strong> Business case</span><span><strong>30%</strong> Prototype</span></div></section></div>`+
  table(state.rows.filter(r=>!q||match(r,q)),{name:'Recent submissions',recent:true})
 }else if(v==='submissions'){
  const rows=state.rows.filter(r=>(!q||match(r,q))&&(state.filter==='all'||state.filter===r.status))
  main.innerHTML=head('Workspace','Submissions','Review the score, citations and captured prototype screens for each entry.',`<a class="btn" href="/api/export" download>${ic('download')} Export scores</a>`+button('Import from Tally','upload','import','primary'))+table(rows,{name:'All submissions'})
 }else{
  const rows=state.rows.filter(r=>r.status!=='scored'&&(!q||match(r,q))&&(state.filter==='all'||state.filter===r.status))
  main.innerHTML=head('Automation','Review queue','Follow background reviews and resolve entries with missing evidence.',button(cfg.paused?'Resume queue':'Pause queue',cfg.paused?'play':'pause','toggle','primary'))+
  (!cfg.key?`<div class="alert">Choose a scoring provider in <a href="#settings">Settings</a> to process the queue.</div>`:'')+
  (cfg.provider==='gemini'&&cfg.cost>=cfg.budget?`<div class="alert">The estimated model budget has been reached. The queue holds new reviews until you update the limit in <a href="#settings">Settings</a>.</div>`:'')+
  table(rows,{name:'Queue activity',queue:true})
 }
}
function match(r,q){return [r.team,r.school,r.external,r.type,r.stage].some(x=>String(x??'').toLowerCase().includes(q))}
function table(rows,{name,recent=false,queue=false}){
 if(state.sort==='score')rows=[...rows].sort((a,b)=>(b.provisional?-1:b.score??-1)-(a.provisional?-1:a.score??-1))
 const size=recent?6:12,maxPage=Math.max(0,Math.ceil(rows.length/size)-1)
 state.page=Math.min(state.page,maxPage)
 const slice=rows.slice(state.page*size,state.page*size+size)
 const headers=queue?['Submission','Prototype','Status','Current step','']:['Submission','Prototype','Status','Case /70','Demo /30','Score /100','']
 const body=slice.map(r=>{
  const initials=r.team.split(/\s+/).slice(0,2).map(w=>w.charAt(0)).join('').toUpperCase()
  const color=(r.team.charCodeAt(0)||0)%4
  return `<tr><td><div class="team-cell"><span class="team-mark c${color}">${esc(initials)}</span><div><button class="team" data-job="${r.id}">${esc(r.team)}</button><small>${esc([r.external||r.id.slice(0,8),r.school].filter(Boolean).join(' · '))}</small></div></div></td>
   <td><span class="kind">${ic(r.type.includes('Video')?'video':r.type==='Figma'?'panels-top-left':r.type==='Missing'?'file-text':'globe')} ${esc(r.type)}</span></td>
   <td>${pill(r.status,r.provisional?'Provisional':undefined,true)}</td>
   ${queue?`<td>${esc(r.stage)}</td>`:`<td>${r.business??'—'}</td><td>${r.prototype??'—'}</td><td class="score-cell">${r.score??'—'} ${r.flags?' <span title="Flagged">'+ic('flag')+'</span>':''}</td>`}
   <td><button class="navigate" data-job="${r.id}" aria-label="Open ${esc(r.team)}">${ic('chevron-right')}</button></td></tr>`
 }).join('')
 return `<section class="panel table"><div class="table-head"><div><h2>${name}</h2></div>${recent?`<a class="btn small ghost" href="#submissions">All submissions ${ic('arrow-right')}</a>`:''}</div>
 <div class="toolbar"><div class="actions"><label class="search">${ic('search')}<input id="query" aria-label="Search submissions" placeholder="Search submissions…" value="${esc(state.query)}"></label>
 ${recent?'':`<select id="statusFilter" aria-label="Filter by status"><option value="all">All statuses</option>${statuses.filter(s=>!queue||s!=='scored').map(s=>`<option value="${s}" ${state.filter===s?'selected':''}>${label[s]}</option>`).join('')}</select>`}</div>
 ${queue?'':button(state.sort==='score'?'By score':'Most recent','arrow-down-up','sort','small')}</div>
 <div class="table-scroll"><table><thead><tr>${headers.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead><tbody>${body||`<tr><td colspan="${headers.length}"><div class="empty"><strong>${state.rows.length?'No matching submissions':'No submissions yet'}</strong>${state.rows.length?'Try a different filter.':'Import a Tally CSV to populate the review queue.'}</div></td></tr>`}</tbody></table></div>
 <div class="table-foot"><span>${rows.length?count(state.page*size+1)+'–'+count(Math.min(rows.length,(state.page+1)*size))+' of '+count(rows.length):'0 submissions'}</span><div class="row-actions"><button class="icon" data-act="prev" aria-label="Previous page" ${state.page===0?'disabled':''}>${ic('chevron-left')}</button><button class="icon" data-act="next" aria-label="Next page" ${state.page===maxPage?'disabled':''}>${ic('chevron-right')}</button></div></div></section>`
}
function settings(){
 const c=state.config
 main.innerHTML=head('Automation','Settings','Choose local or cloud scoring and set the queue limits.')+
 `<div class="config-grid">
 <section class="panel pad"><div class="panel-head"><div><h2>AI provider</h2><p>${esc(c.model||'Gemini Flash-Lite')}</p></div>${pill(c.key?'scored':'waiting',c.demo?'Offline demo':c.provider==='ollama'?'Local':c.key?'Connected':'Key required')}</div>
 ${c.demo?'':`<form class="form" id="engine-form"><label>Scoring provider<select name="provider"><option value="gemini" ${c.provider==='gemini'?'selected':''} ${c.localOnly?'disabled':''}>Gemini · Cloud API</option><option value="ollama" ${c.provider==='ollama'?'selected':''}>Ollama · Local model</option></select></label><p>Ollama runs on this Mac and reads on-screen text from up to four video frames. Changes apply as the queue starts each new entry.</p><div class="checkrow"><input id="cpu-only" name="cpuOnly" type="checkbox" ${c.ollamaCPU?'checked':''}><label for="cpu-only">Use CPU only for Ollama</label></div><div class="actions"><button class="btn primary" type="submit">Apply provider</button></div></form>`}
 <form class="form" id="provider-form" ${c.provider==='ollama'?'hidden':''}><label>Gemini API key<input name="key" type="password" placeholder="Enter or replace your key" autocomplete="off" ${c.demo?'disabled':''} required></label><p>Dashboard keys are kept in server memory. Set GEMINI_API_KEY in the server environment to keep a key across restarts.</p><div class="actions"><button class="btn primary" ${c.demo?'disabled':''}>${ic('lock')} Connect Gemini</button><a class="btn" href="https://aistudio.google.com/api-keys" target="_blank" rel="noreferrer">Get API key ${ic('external-link')}</a></div></form>
 </section>
 <section class="panel pad"><div class="panel-head"><div><h2>Queue controls</h2><p>Gemini usage estimate ${Number(c.cost??0).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4})}</p></div>${pill(c.paused?'waiting':'scored',c.paused?'Paused':'Automatic')}</div>
 <form class="form" id="prefs-form"><label>Estimated spend ceiling (USD)<input name="budget" type="number" min=".1" max="10000" step=".01" value="${c.budget??10}" required></label><label>Maximum browser actions per prototype<input name="steps" type="number" min="1" max="6" step="1" value="${c.steps??5}" required></label><p>The spend ceiling applies to Gemini. The app checks it before starting each new review.</p><div class="actions"><button class="btn primary">Save settings</button>${button(c.paused?'Resume queue':'Pause queue',c.paused?'play':'pause','toggle')}</div></form></section>
 <section class="panel pad"><div class="panel-head"><div><h2>Business case</h2><p>Suggested subweights</p></div>${pill('scored','70 points')}</div>${weights(0,5)}</section>
 <section class="panel pad"><div class="panel-head"><div><h2>Prototype</h2><p>Suggested subweights</p></div>${pill('waiting','30 points')}</div>${weights(5,8)}</section>
 </div>`
}
function weights(start,end){return Object.values(state.rubric?.criteria||{}).slice(start,end).map(([w,n])=>`<div class="rubric-line"><span>${esc(n)}</span><strong>${w} pts</strong></div>`).join('')}
function openImport(){
 state.parsed=null;state.original=null;state.zip=null
 modal.innerHTML=`<form id="import-form"><div class="dialog-head"><div><h2>Import Tally submissions</h2><p>Upload an export and map the columns to review.</p></div><button class="icon" type="button" data-act="close-import" aria-label="Close">${ic('x')}</button></div>
 <div class="dialog-body"><div class="upload-box"><label for="csv">Tally CSV export</label><input type="file" id="csv" accept=".csv,text/csv"></div>
 <div class="upload-box"><label for="zip">Uploaded evidence ZIP <small class="subtle">optional</small></label><input type="file" id="zip" accept=".zip,application/zip"><p class="help">Include decks or videos if Tally links need sign-in. Use the original filenames or group files by submission ID.</p></div>
 <div id="import-summary" aria-live="polite">Choose a CSV to preview its columns.</div><div id="columns"></div>
 <label class="checkrow"><input type="checkbox" name="start" checked> Start processing after import</label><label class="checkrow"><input type="checkbox" name="replace"> Replace and retry existing entries that failed or need evidence</label>${state.config.demo?`<div class="alert">Demo mode uses a fictional app and mock Gemini results for imported rows. Upload synthetic data only.</div>`:''}</div>
 <div class="dialog-foot">${state.config.demo?button('Download sample CSV','file-spreadsheet','sample','small'):''}<button type="button" class="btn" data-act="close-import">Cancel</button><button class="btn primary" id="do-import" disabled>${ic('upload')} Import submissions</button></div></form>`
 modal.showModal()
}
const fields=[
 ['team','Team name',/^(team( name)?|name of (the )?team)$/i],
 ['id','Submission ID',/^(submission[ _]?id|response[ _]?id|id)$/i],
 ['deck','Business case PDF',/upload file|business case|deck|presentation|(^| )pdf/i],
 ['proto','Prototype submission link',/prototype.*(submission|link|url)|^prototype$/i],
 ['video','Walkthrough video',/walkthrough|video( link| url)?/i],
 ['live','Live web or Figma URL',/(live|figma|web app|webapp).*(link|url)|^live$/i]
]
function mapColumns(headers){
 return `<div class="map">${fields.map(([k,n,re])=>{
  const guessed=headers.find(x=>re.test(x.trim()))
  return `<label>${n}<select name="${k}"><option value="">Choose column</option>${headers.map(h=>`<option value="${esc(h)}" ${guessed===h?'selected':''}>${esc(h)}</option>`).join('')}</select></label>`
 }).join('')}</div>`
}
function saveSample(){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['Submission ID,Team Name,Upload file here,Prototype Submission Link\nSAMPLE-001,Campus Lunch Pilot,deck.pdf,https://demo.example/\n'],{type:'text/csv'}))
 a.download='tally-sample.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)
}
async function detail(id,refresh=false){
 if(!refresh){state.detail=id;state.shot=null;state.frame=null;drawer.innerHTML='<div class="dialog-body">Loading submission…</div>';if(!drawer.open)drawer.showModal()}
 const d=await api('/api/jobs/'+id)
 if(state.detail!==id||!drawer.open)return
 const r=d.result
 const photos=r?.log?.length||0
 const selectedFrame=r?.frames?.find(f=>f.number===state.frame)
 const capture=state.shot&&state.shot<=photos?state.shot:null
 const shotButtons=r?.log?.map((s,i)=>button('S'+(i+1),'eye','shot-'+(i+1),'small')).join('')||''
 drawer.innerHTML=`<div class="dialog-head"><div><div class="kicker">${esc(d.external||d.id.slice(0,8))}</div><h2>${esc(d.team)}</h2><p>${esc(d.type)} · ${esc(d.stage)}${r?.model?` · ${esc(r.model)}`:''}${Number.isFinite(r?.seconds)?` · ${r.seconds} s`:''}</p></div><button class="icon" data-act="close-drawer" aria-label="Close">${ic('x')}</button></div>
 <div class="dialog-body">
 ${d.error?`<div class="alert">${esc(d.error)}</div>`:''}
 ${r?`<div class="result-metrics"><div><strong>${r.total}/100</strong>${r.provisional?'Provisional score':'Total score'}</div><div><strong>${r.business}/70</strong>Business case</div><div><strong>${r.prototype}/30</strong>Prototype</div></div>${r.flags?.length?`<div class="alert">${r.flags.map(esc).join('<br>')}</div>`:''}
 <section><h3>Claim comparison</h3>${r.findings.map(f=>`<article class="claim"><div class="panel-head"><small>Slide ${f.page}</small>${pill(f.status)}</div><h4>${esc(f.claim)}</h4><p class="help">${esc(f.evidence)}</p><div class="actions">${f.steps.map(n=>button('View S'+n,'eye','shot-'+n,'small')).join('')}</div></article>`).join('')}</section>
 ${photos?`<section id="captures"><h3>Browser captures</h3><div class="actions">${shotButtons}</div>${capture?`<img class="evidence-img" alt="Screenshot ${capture}" src="/api/jobs/${id}/shots/${capture}.jpg"><p class="help">${esc(r.log[capture-1])}</p>`:''}</section>`:''}
 ${r.frames?.length?`<section id="walkthrough-frames"><h3>Sampled walkthrough frames</h3><p class="help">The local score uses on-screen text from these frames. Audio and visual details require a separate check.</p><div class="actions">${r.frames.map(f=>button(f.time,'eye','frame-'+f.number,'small')).join('')}</div>${selectedFrame?`<img class="evidence-img" alt="Walkthrough at ${esc(selectedFrame.time)}" src="/api/jobs/${id}/shots/frame-${selectedFrame.number}.jpg">`:''}</section>`:''}
 <section><h3>Scoring evidence</h3>${Object.entries(r.scores).map(([k,s])=>`<div class="score-line"><div><strong>${esc(state.rubric.criteria[k][1])}</strong><p class="help">${esc(s.reason)} <br>${esc(s.source)}</p></div><b>${s.score}/5</b></div>`).join('')}</section>
 <div class="finding-note"><b>Jury question</b>${esc(r.question)}</div><div class="finding-note"><b>Strength</b>${esc(r.strength)}</div>`:`<p class="help">${d.status==='running'?'The worker is currently reviewing this submission.':d.status==='queued'?'This submission will run when the queue is active.':'Update the evidence and retry the submission.'}</p>`}</div>
 ${['failed','waiting'].includes(d.status)?`<div class="dialog-foot">${button('Retry review','rotate-cw','retry','primary')}</div>`:''}`
}
function loadFingerprint(data){return JSON.stringify([data.rows,data.config])}
async function load(force=false){
 const d=await api('/api/list'),f=loadFingerprint(d)
 if(!force&&f===fingerprint)return
 fingerprint=f
 Object.assign(state,d)
 if(document.activeElement?.id!=='query')render()
 if(drawer.open&&state.detail){
  const job=state.rows.find(r=>r.id===state.detail)
  const stamp=job?.updated
  if(!navState||stamp!==navState){navState=stamp;await detail(state.detail,true)}
 }
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return
 try{
  if(b.dataset.job){await detail(b.dataset.job);return}
  const a=b.dataset.act
  if(a==='import')openImport()
  if(a==='close-import')modal.close()
  if(a==='close-drawer')drawer.close()
  if(a==='sample')saveSample()
  if(a==='sort'){state.sort=state.sort==='recent'?'score':'recent';state.page=0;render()}
  if(a==='prev'||a==='next'){state.page+=a==='prev'?-1:1;render()}
  if(a==='menu')document.body.classList.toggle('menu')
  if(a==='toggle'){await api('/api/settings','POST',{paused:!state.config.paused});editSettings=false;await load(true)}
  if(a==='retry'){await api('/api/jobs/'+state.detail+'/retry','POST');toast('Submission queued');await load(true);await detail(state.detail,true)}
  if(a?.startsWith('frame-')){state.frame=Number(a.slice(6));await detail(state.detail,true);$('#walkthrough-frames')?.scrollIntoView({block:'nearest'})}
  if(a?.startsWith('shot-')){state.shot=Number(a.slice(5));await detail(state.detail,true);$('#captures')?.scrollIntoView({block:'nearest'})}
 }catch(e){toast(e.message)}
})
document.addEventListener('input',e=>{
 if(e.target.id==='query'){
  const pos=e.target.selectionStart
  state.query=e.target.value;state.page=0;render();$('#query')?.focus();$('#query')?.setSelectionRange(pos,pos)
 }
 if(e.target.closest('#prefs-form,#provider-form,#engine-form'))editSettings=true
})
document.addEventListener('change',async e=>{
 if(e.target.id==='statusFilter'){state.filter=e.target.value;state.page=0;render()}
 if(e.target.id!=='csv')return
 try{
  const file=e.target.files[0]
  if(!file)throw Error('Choose a CSV to continue.')
  if(file.size>25e6)throw Error('CSV exceeds 25 MB.')
  const csv=await file.text()
  const parsed=Papa.parse(csv.replace(/^\uFEFF/,''),{header:true,skipEmptyLines:'greedy',delimiter:','})
  if(!parsed.data.length||parsed.errors.some(e=>e.code!=='UndetectableDelimiter'))throw Error('CSV is empty or malformed.')
  state.original=csv
  $('#import-summary').textContent=count(parsed.data.length)+' rows found. Check the column mapping.'
  $('#columns').innerHTML=mapColumns(parsed.meta.fields)
  $('#do-import').disabled=false
 }catch(e){$('#import-summary').textContent=e.message;$('#columns').innerHTML='';$('#do-import').disabled=true}
})
document.addEventListener('submit',async e=>{
 e.preventDefault()
 const form=e.target,fields=new FormData(form)
 const submit=form.querySelector('button[type=submit],#do-import,button:not([type])')
 submit.disabled=true
 try{
  if(form.getAttribute('id')==='import-form'){
   const csv=state.original
   if(!csv)throw Error('Choose a CSV to continue.')
   const columns=Object.fromEntries([...fields].filter(([k])=>!['start','replace'].includes(k)))
   if(!(columns.team||columns.id))throw Error('Map Team name or Submission ID.')
   const {id}=await api('/api/batches','POST',{})
   const zip=$('#zip').files[0]
   if(zip){
    $('#import-summary').textContent='Uploading and matching files…'
    await api('/api/batches/'+id+'/zip','PUT',zip)
   }
   $('#import-summary').textContent='Importing submissions…'
   const d=await api('/api/batches/'+id+'/import','POST',{csv,columns,practice:state.config.demo,start:fields.has('start'),replace:fields.has('replace')})
   modal.close();location.hash='submissions'
   toast(d.imported+' imported · '+d.updated+' updated · '+d.duplicates+' duplicates'+(d.issues.length?' · '+d.issues[0]:''))
   await load(true)
  }else if(form.getAttribute('id')==='engine-form'){
   await api('/api/settings','POST',{provider:fields.get('provider'),ollamaCPU:fields.has('cpuOnly')})
   editSettings=false;await load(true);toast('Scoring provider updated')
  }else if(form.getAttribute('id')==='provider-form'){
   await api('/api/settings','POST',{apiKey:fields.get('key')})
   editSettings=false;await load(true);toast('Gemini API key verified')
  }else if(form.getAttribute('id')==='prefs-form'){
   await api('/api/settings','POST',{budget:Number(fields.get('budget')),steps:Number(fields.get('steps'))})
   editSettings=false;await load(true);toast('Settings saved')
  }
 }catch(e){
  if(form.getAttribute('id')==='import-form')$('#import-summary').textContent=e.message
  toast(e.message)
 }finally{submit.disabled=false}
})
window.addEventListener('hashchange',()=>{state.query='';state.page=0;state.filter='all';state.sort='recent';editSettings=false;document.body.classList.remove('menu');render()})
drawer.addEventListener('close',()=>{state.detail=null;navState=''})
load(true).catch(e=>toast(e.message))
setInterval(()=>load().catch(()=>{}),2400)

