import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {explore} from './browser.mjs'
import {evidenceExcerpts,rateCriterion} from './local-scoring.mjs'
test('local browser evidence captures visible text and only reversible navigation', {timeout:45000},async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'jury-visible-text-'))
 try{
  const fixture='<h1>Campus meals</h1><p>Browse student meals on the demonstration campus menu.</p><div style="display:none">HIDDEN SECRET</div><button onclick="document.querySelector(\'h1\').textContent=\'Campus menu\'">Explore menu</button>'
  const result=await explore({fixture,shotsDir:folder,limit:1,captureText:true,stage:()=>{},plan:async(img,log,snapshot)=>{
   assert(snapshot.text.includes('Campus meals'));assert(!snapshot.text.includes('HIDDEN SECRET'))
   const target=snapshot.targets.find(t=>t.label==='Explore menu');assert(target?.safe)
   return {action:'click',goal:'Inspect the menu',x:target.x,y:target.y}
  }})
  assert.equal(result.screens.length,2)
  assert(result.screens[1].text.includes('Campus menu'))
  const records=evidenceExcerpts([{id:'V1',label:'S1',kind:'demo',stateGroup:'same-page',text:'A starting meal selection is visible in this viewport.'},{id:'V2',label:'S2',kind:'demo',stateGroup:'same-page',text:'A result lower down the same unchanged page is visible.'}])
  assert.equal(rateCriterion('flow',{level:'start_and_result',supports:['V1-01','V2-01'],reason:'Two viewports show different sections.',gap:'A state transition is not established.'},records).score,2)
 }finally{await fs.rm(folder,{recursive:true,force:true})}
})
