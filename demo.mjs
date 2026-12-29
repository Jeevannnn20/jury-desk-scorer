import fs from 'node:fs'
import {rubric,totals} from './engine.mjs'
export const fixture=fs.readFileSync(new URL('./fixture.html',import.meta.url),'utf8')
const tests=[
 {page:2,claim:'The lunch list updates when a student changes their budget.',test:'Compare meal options under ₹150 and ₹200.'},
 {page:3,claim:'Delivery is free for every order.',test:'Read the delivery fee on the results screen.'},
 {page:4,claim:'The feature will increase repeat orders by 15%.',test:'Check whether the deck includes measured pilot results.'}
]
const explanations=[
 ['Slide 2','Student interviews identify a recurring affordability problem. The sample covers one campus.'],
 ['Slide 3','A campus lunch filter fits Swiggy Food and shows a clear benefit for students.'],
 ['Slide 3','The main discovery journey runs from a budget choice to a shortlist of meals.'],
 ['Slide 4','The deck sets a repeat order target and does not supply pilot measurements.'],
 ['Slide 5','A four-week pilot has a clear scope. Delivery economics need more validation.'],
 ['Slide 2 · S2–S3','The browser shows results change when the budget changes.'],
 ['S1–S3','A student can choose a budget, see results and change their selection.'],
 ['S3','The screens show a simulated catalog. No Swiggy MCP call is established.']
]
export function demoResult(values=[5,4,5,3,4,5,5,3],hasShots=true){
 const scores=Object.fromEntries(Object.keys(rubric.criteria).map((k,i)=>[k,{score:values[i],source:explanations[i][0],reason:explanations[i][1]}]))
 const findings=[
  {...tests[0],status:hasShots?'Observed':'Unverified',steps:hasShots?[2,3]:[],evidence:hasShots?'At ₹150 two meals appear. At ₹200 the ₹180 paneer bowl joins the list.':'No browser capture available.'},
  {...tests[1],status:hasShots?'Contradicted':'Unverified',steps:hasShots?[2,3]:[],evidence:hasShots?'Both budget selections show a ₹20 delivery fee.':'No browser capture available.'},
  {...tests[2],status:'Outside UI',steps:[],evidence:'The 15% estimate needs a comparison against pilot results.'}
 ]
 return {scores,findings,flag:'',strength:'The prototype makes it easy to compare meals at two price points.',question:'How would a ₹20 delivery fee affect adoption and repeat orders?',readable:true}
}
export function demoProvider(task,parts){
 if(task.startsWith('Extract'))return {claims:tests}
 if(task.startsWith('Choose')){
  const {log}=JSON.parse(parts[0].text)
  // The fixture has fixed desktop controls. The browser still clicks and records the rendered states.
  return log.length===1?{action:'click',x:130,y:259,goal:'Select ₹150'}:log.length===2?{action:'click',x:220,y:259,goal:'Select ₹200'}:{action:'stop',x:0,y:0,goal:'Both budgets captured'}
 }
 return demoResult(undefined,parts.filter(p=>p.inlineData?.mimeType==='image/jpeg').length>=3)
}
export const demoScore=(values,hasShots=false)=>{
 let r=demoResult(values,hasShots)
 return {...r,...totals(r.scores),flags:hasShots?['Conflicting evidence on slide 3.']:[],log:hasShots?['Starting screen','Selected ₹150','Selected ₹200']:[],provisional:false}
}
