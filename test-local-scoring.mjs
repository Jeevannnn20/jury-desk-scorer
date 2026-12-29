import {test} from 'node:test'
import assert from 'node:assert/strict'
import {anchors,rateCriterion,scoreLocal,verifySupports,evidenceExcerpts,executionChecklist} from './local-scoring.mjs'
import {rubric,totals} from './engine.mjs'
const evidence=[
 {id:'D1',label:'Slide 1',kind:'deck',page:1,text:'We interviewed 20 students. Findings changed the pickup choice.\nOur target is a ₹99 campus menu. Pilot: one campus and two kitchens over 4 weeks.'},
 {id:'V1',label:'Demo 00:10',kind:'demo',text:'Choose a campus meal. Pickup at the hostel gate.'},
 {id:'V2',label:'Demo 00:30',kind:'demo',text:'Order confirmed. Pickup at the hostel gate at 7 PM.'}
]
const support=id=>({ref:id,quote:evidence.find(e=>e.id===id).text.split('\n')[0]})
const answer=(level,refs)=>({level,supports:refs.map(support),reason:'Specific submitted mechanism is supported.',gap:'More constraint handling is needed.'})
test('quotes must belong to the named source, with only Unicode/whitespace normalization',()=>{
 assert.equal(verifySupports([{ref:'D1',quote:'Findings changed the pickup choice. Our target is a ₹99 campus menu.'}],evidence).length,1)
 assert.throws(()=>verifySupports([{ref:'D1',quote:'We interviewed 200 students.'}],evidence),/did not match/)
 assert.throws(()=>verifySupports([{...support('V1'),ref:'D1'}],evidence),/did not match/)
 assert.throws(()=>rateCriterion('insight',answer('primary_findings',[]),evidence),/requires quoted evidence/)
})
test('journey evidence ceilings require distinct states; alignment requires both source types',()=>{
 assert.equal(rateCriterion('flow',answer('start_and_result',['V1']),evidence).score,2)
 assert.equal(rateCriterion('flow',answer('start_and_result',['V1','V1']),evidence).score,2)
 assert.equal(rateCriterion('flow',answer('start_and_result',['V1','V2']),evidence).score,3)
 assert.equal(rateCriterion('fit',answer('core_mechanism',['D1']),evidence).score,1)
 assert.equal(rateCriterion('fit',answer('core_mechanism',['D1','V1']),evidence).score,3)
 assert.equal(rateCriterion('feasibility',answer('coherent_simulation',['D1']),evidence).score,1)
 const long=evidenceExcerpts([{...evidence[1],text:evidence[1].text.repeat(10)}])
 assert.equal(rateCriterion('flow',{...answer('start_and_result',[]),supports:long.slice(0,2).map(e=>e.id)},long).score,2,'Two excerpts from the same frame are not two journey states')
})
test('an explicitly synthetic survey cannot earn primary-research credit; independent real research can',()=>{
 const sources=[{id:'D1',label:'Slide 1',kind:'deck',page:1,text:'Survey of 80 students: synthetic and illustrative figures.'},{id:'D2',label:'Slide 2',kind:'deck',page:2,text:'We interviewed 17 students on campus and changed our pickup design.'}]
 const proposed={...answer('research_changed_design',[]),supports:['D1']}
 assert.equal(rateCriterion('insight',proposed,sources).score,2)
 assert.equal(rateCriterion('insight',{...proposed,supports:['D1','D2']},sources).score,4)
 const forecast=[{id:'D4-01',parent:'D4',kind:'deck',page:4,label:'Slide 4',text:'Adoption of 35% and retention of 55% on pilot campuses.',context:'Adoption of 35% and retention of 55% on pilot campuses. Targets are synthetic and illustrative.'}]
 assert.equal(rateCriterion('insight',{...proposed,supports:['D4-01']},forecast).score,2,'Forecasts cannot substitute for primary research')
 const actual=[{id:'D1-03',parent:'D1',kind:'deck',page:1,label:'Slide 1',text:'49 are mess-driven and 37 would use the offer.',context:'Primary research: anonymous campus survey with 117 responses. 49 are mess-driven and 37 would use the offer.'}]
 assert.equal(rateCriterion('insight',{...proposed,level:'primary_findings',supports:['D1-03']},actual).score,3,'Method context may be elsewhere on the same cited slide')
 const planned=[{...actual[0],context:'Campus observation. A student survey is planned. No survey statistics are claimed.'}]
 assert.equal(rateCriterion('insight',{...proposed,level:'primary_findings',supports:['D1-03']},planned).score,2,'Planned research is not completed primary validation')
})
test('inferred assumptions cannot satisfy an explicit-assumption anchor',()=>{
 const candidate={...answer('assumptions_and_metrics',['D1']),reason:'Targets have implied assumptions about commission.'}
 assert.equal(rateCriterion('impact',candidate,evidence).score,2)
 assert.equal(rateCriterion('impact',{...candidate,reason:'Inputs and assumptions are explicit in the scenario.'},evidence).score,3)
})
test('top solution credit cannot contradict missing validation, while simulation itself is accepted',()=>{
 const candidate={...answer('tested_alternatives',['D1']),gap:'No student feedback or comparison validates the proposed choices.'}
 assert.equal(rateCriterion('solution',candidate,evidence).score,3)
 assert.equal(rateCriterion('solution',{...candidate,gap:'No live API integration is demonstrated; this is a simulation.'},evidence).score,5)
})
test('planning grades use source facts and cannot lose the plan because the model selected the wrong page',()=>{
 const basic='Pilot: 1 campus and 2 kitchens over 4 weeks.'
 const operating=basic+' Budget ₹5000, campus permission, partner onboarding and success metrics. Risk mitigations include capped orders.'
 const gated=operating+' Go only if ≥ 40% reorder; scale while targets hold.'
 assert.equal(executionChecklist(basic).score,2)
 assert.equal(executionChecklist(operating).score,3)
 assert.equal(executionChecklist(gated).score,4)
 assert.equal(executionChecklist(gated+' Owner: operations lead. Stop or rollback on missed targets.').score,5)
 const records=evidenceExcerpts([{id:'D1',kind:'deck',page:1,label:'Slide 1',text:'A general introduction to campus meals.'},{id:'D5',kind:'deck',page:5,label:'Slide 5',text:'EXECUTION PLAN '+gated}])
 const rated=rateCriterion('execution',{...answer('absent',[]),supports:['D1-01']},records)
 assert.equal(rated.score,4)
 assert(rated.audit.supports.every(s=>s.page===5))
})
test('evidence pipeline permits equal valid scores and retries a fabricated quotation once',async()=>{
 let calls=0,reasoningCalls=0
 const result=await scoreLocal({evidence,rubric,stage:()=>{},ask:async(task,parts,schema,max,options)=>{
  calls++
  if(options.thinking)reasoningCalls++
  assert.match(task,/Synthetic data is not primary research/)
  const key=parts[1].text.match(/Assess ONLY (\w+)/)[1]
  const refs=key==='fit'?['D1-01','V1-01']:['flow','feasibility'].includes(key)?['V1-01']:['D1-01']
  const item={...answer(anchors[key][2][0],[]),supports:refs}
  if(calls===1)item.supports[0]='nonexistent-excerpt'
  return item
 }})
 assert.equal(calls,9)
 assert.equal(reasoningCalls,3,'Research retry and economics should use local reasoning')
 assert.deepEqual(Object.values(result.scores).map(s=>s.score),Array(8).fill(2),'Scores must never be spread artificially')
 assert.equal(totals(result.scores).total,40)
 assert.equal(result.method,'anchored-evidence-v2')
 assert.equal(result.findings[0].status,'Partial')
 assert.equal(result.findings[1].status,'Outside UI')
})
test('repeated citation failures leave the submission unscored',async()=>{
 let calls=0
 await assert.rejects(scoreLocal({evidence,rubric,stage:()=>{},ask:async()=>{
  calls++;return {...answer('primary_findings',['D1']),supports:[{ref:'D1',quote:'Fabricated interview result.'}]}
 }}),/Could not verify local evidence/)
 assert.equal(calls,2)
})
