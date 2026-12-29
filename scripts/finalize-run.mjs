import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {totals,rubric} from '../engine.mjs'
import {csv} from './csv.mjs'
export async function finalizeRun(work){
 const state=JSON.parse(await fs.readFile(path.join(work,'checkpoint.json')))
 const config=JSON.parse(await fs.readFile(path.join(work,'config.json')))
 const out=path.join(work,'results'),seen=new Set(),hashes={}
 for(const r of state.results){
  if(seen.has(r.id))throw Error('Duplicate submission ID in checkpoint: '+r.id)
  seen.add(r.id)
  if(r.status!=='scored'){if(r.result?.total!==undefined)throw Error('Unscored entry has a numeric total');continue}
  const t=totals(r.result.scores)
  for(const k of ['business','prototype','total'])if(Math.abs(t[k]-r.result[k])>1e-6)throw Error('Weighted total mismatch: '+r.id)
  if(Object.keys(r.result.criterionAudits||{}).length!==8||r.result.model!==config.model)throw Error('Incomplete evidence or model mismatch: '+r.id)
  const file=path.join(out,'scorecards',r.id+'.json');hashes[r.id]=createHash('sha256').update(await fs.readFile(file)).digest('hex')
 }
 const scored=state.results.filter(r=>r.status==='scored')
 if(state.status==='completed'&&scored.length!==state.target)throw Error('Completion target mismatch')
 const missing=JSON.parse(await fs.readFile(path.join(work,'missing-fields.json'))).filter(r=>r.row<state.nextCandidateCSVRow)
 state.counts.missingFields=missing.length
 const keys=Object.keys(rubric.criteria)
 const columns=['CSV row','Submission ID','Team','Status','Draft score /100','Business /70','Prototype /30','Reason',...keys.map(k=>k+' /5')]
 await fs.writeFile(path.join(out,'scorecard.csv'),csv([columns,...state.results.map(r=>[r.row,r.id,r.team,r.status,r.result?.total??'',r.result?.business??'',r.result?.prototype??'',r.reason||'Provisional screening score',...keys.map(k=>r.result?.scores[k]?.score??'')])]))
 await fs.writeFile(path.join(out,'skip-log.csv'),csv([['CSV row','Submission ID','Team','Reason'],...missing.map(r=>[r.row,r.id,r.team,r.reason]),...state.results.filter(r=>r.status!=='scored').map(r=>[r.row,r.id,r.team,r.reason])]))
 await fs.writeFile(path.join(out,'audit-manifest.json'),JSON.stringify({batch:state.batch,status:state.status,counts:state.counts,sourceSHA256:config.sourceSHA256,scoringVersion:state.version,model:config.model,modelDigest:config.modelDigest,context:config.context,fromRow:state.startCSVRow,toRow:state.endCSVRow,nextCSVRow:state.nextCandidateCSVRow,scorecardFilesSHA256:hashes,paidAPICalls:false},null,2))
 console.log(JSON.stringify({batch:state.batch,status:state.status,scored:scored.length,target:state.target,nextCSVRow:state.nextCandidateCSVRow,results:out}))
 return state
}
