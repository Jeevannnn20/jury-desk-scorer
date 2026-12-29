import Papa from 'papaparse'
import {normalize} from '../ingest.mjs'
export function normalizeCSV(text){
 const parsed=Papa.parse(text,{header:true,skipEmptyLines:true})
 if(!parsed.meta.fields?.includes('Submission ID'))throw Error('Missing Submission ID column. Export stable submission IDs from Tally.')
 if(parsed.errors.length)throw Error('CSV parse error: '+parsed.errors[0].message)
 const seen=new Set()
 const rows=parsed.data.map((r,i)=>{
  const id=String(r['Submission ID']||'').trim()
  if(!id||seen.has(id))throw Error('Missing or repeated Submission ID at CSV row '+(i+2))
  seen.add(id)
  let video=r['Walkthrough Video']||r['Walkthrough URL']||'',live=r['Live Prototype URL']||r['Live prototype URL']||''
  const proto=String(r['Prototype Submission Link']||'').trim()
  let urls=proto.match(/https?:\/\/[^\s<>"\])}]+/gi)||[]
  if(!urls.length&&/^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,63}\/[^\s<>"@]+$/.test(proto))urls=['https://'+proto]
  for(let link of urls){
   link=link.replace(/[.,;]+$/,'')
   try{const u=new URL(link);if(!u.hostname||u.username||u.password)continue;
    if(/^(?:(?:www\.|m\.)?(?:youtube\.com|youtu\.be|vimeo\.com|loom\.com|dropbox\.com)|drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com)$/.test(u.hostname)||/\.(mp4|mov|webm)(?:[?#]|$)/i.test(link))video||=link
    else live||=link
   }catch{}
  }
  const n=normalize({id,team:r['Team Name'],deck:r['Business Case PDF']||r['Upload file here']||r['Deck URL'],video,live})
  return {'Submission ID':id,'Team Name':n.team,'Business Case PDF':n.deck,'Walkthrough Video':n.video,'Live Prototype URL':n.live,'College':String(r['College']||r['Institute']||r['Institution']||'').trim()}
 })
 if(!rows.length)throw Error('The CSV has no submission records.')
 return rows
}
export const protect=v=>typeof v==='string'&&/^[\s\uFEFF]*[=+\-@]/.test(v)?"'"+v:v
export const csv=rows=>Papa.unparse(rows.map(r=>r.map(protect)),{newline:'\r\n'})+'\r\n'
