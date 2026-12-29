import fs from 'node:fs/promises'
import path from 'node:path'
import {totals,rubric} from '../engine.mjs'
import {parseArgs,runPath,batchName,root} from './profile.mjs'
import {csv} from './csv.mjs'
const args=parseArgs(process.argv.slice(2))
if(args.help){console.log('npm run merge -- --runs alice-001,bob-001\nRun folders must be under .jury/runs. Conflicting submission IDs or profiles stop the merge.');process.exit(0)}
if(!args.runs||Object.keys(args).some(k=>!['runs','merge-id'].includes(k)))throw Error('Provide --runs run-one,run-two. See --help.')
const names=[...new Set(args.runs.split(',').map(s=>s.trim()))],seen=new Map(),keys=Object.keys(rubric.criteria)
let profile,duplicates=0
for(const name of names){
 const dir=runPath(name),s=JSON.parse(await fs.readFile(path.join(dir,'checkpoint.json'))),c=JSON.parse(await fs.readFile(path.join(dir,'config.json')))
 const current=JSON.stringify({version:s.version,model:c.model,digest:c.modelDigest||'',context:c.context,source:c.sourceSHA256})
 if(profile&&profile!==current)throw Error('Runs have different source exports, scorers or model profiles. Reconcile them before merging.')
 profile=current
 for(const r of s.results.filter(r=>r.status==='scored')){
  const expected=totals(r.result.scores)
  if(['business','prototype','total'].some(k=>Math.abs(expected[k]-r.result[k])>1e-6))throw Error('Invalid saved total: '+r.id)
  const signature=JSON.stringify({fingerprint:r.fingerprint,scores:keys.map(k=>r.result.scores[k].score)})
  if(seen.has(r.id)){if(seen.get(r.id).signature!==signature)throw Error('Conflicting scored submission ID: '+r.id);duplicates++;continue}
  seen.set(r.id,{...r,run:name,signature})
 }
}
const rows=[...seen.values()].sort((a,b)=>b.result.total-a.result.total||a.row-b.row)
const remarks=['Unclear','Weak','Limited','Developing','Promising','Distinctive']
const columns=['Rank','Submission ID','Team','Total /100','Business /70','Prototype /30','Solution remark',...keys.map(k=>k+' /5'),'Run','CSV row']
const out=args['merge-id']?path.join(root,'.jury/merged',batchName(args['merge-id'])):path.join(root,'.jury/merged');await fs.mkdir(out,{recursive:true})
await fs.writeFile(path.join(out,'ranked-scores.csv'),csv([columns,...rows.map((r,i)=>[i+1,r.id,r.team,r.result.total,r.result.business,r.result.prototype,remarks[r.result.scores.solution.score],...keys.map(k=>r.result.scores[k].score),r.run,r.row])]))
await fs.writeFile(path.join(out,'audit.json'),JSON.stringify({runs:names,scored:rows.length,identicalDuplicatesRemoved:duplicates,profile:JSON.parse(profile),provisional:true},null,2))
console.log(JSON.stringify({scored:rows.length,identicalDuplicatesRemoved:duplicates,csv:path.join(out,'ranked-scores.csv')}))
