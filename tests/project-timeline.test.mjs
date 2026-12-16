import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarTasks,datedTextRows} from '../cloud/project-timeline.mjs';
import {recognizeProjectDocument} from '../cloud/project-recognition.mjs';

function calendarFixture(){
 const word=(x,y,text)=>'<word xMin="'+x+'.0" yMin="'+y+'.0" xMax="'+(x+15)+'.0" yMax="'+(y+12)+'.0">'+text+'</word>';
 const weekdays=['MON','TUE','WED','THU','FRI','SAT','SUN'];
 const dates=['10/26','10/27','10/28','10/29','10/30','10/31','11/1'];
 return '<page>'+weekdays.map((x,i)=>word(50+i*80,30,x)).join('')+
   dates.map((x,i)=>word(50+i*80,60,x)).join('')+
   word(50,100,'脚本确认')+word(130,100,'Shooting Day')+word(290,100,'Online')+
   word(530,100,'正式投放')+word(10,200,'Note:')+word(60,230,'不应成为节点')+'</page>';
}

test('calendar columns give every task its real date across months and suppress footer rows',()=>{
 const grid=calendarTasks(calendarFixture(),{creationDate:'2026-10-12'});
 assert.deepEqual(grid.tasks.map(task=>task.startDate),['2026-10-26','2026-10-27','2026-10-29','2026-11-01']);
 assert.equal(grid.tasks[1].phase,'shoot');
 assert.equal(calendarTasks(calendarFixture()).tasks.filter(task=>task.startDate).length,0);
 assert.throws(()=>calendarTasks(calendarFixture(),{scheduleYear:2025}),/星期不一致/);
});
test('anchored calendar survives missing, contradictory and invented model rows',async()=>{
 const grid=calendarTasks(calendarFixture(),{scheduleYear:2026});
 const provider={async recognize(){
   return {provider:'doubao',source:'xiaobai',model:'doubao-fixture',result:{
     title:'虚构标题',warnings:'核对提醒',
     cells:[{id:grid.tasks[0].id,phase:'shoot',startDate:'2027-01-01'},
       {id:'invented',phase:'shoot',title:'虚构节点'}]
   }};
 }};
 const {payload}=await recognizeProjectDocument({bytes:Buffer.from('pdf'),file:{name:'排期.pdf'},
  type:'timeline',provider,render:async()=>({grid,parts:[{mode:'timeline-grid',label:'第1页',text:'cells',images:[]}]})});
 assert.equal(payload.title,'');
 assert.equal(payload.tasks.length,4);
 assert.equal(payload.tasks[0].phase,'creative');
 assert.equal(payload.tasks[0].startDate,'2026-10-26');
 assert.ok(payload.warnings.includes('核对提醒'));
});
test('explicit date rows recover model omissions from text schedules',async()=>{
 const text='2026-11-20 前期筹备\n2026-11-27 开拍\n2026-12-10 定剪\n2026-12-28 交付';
 const linearTasks=datedTextRows(text);
 const provider={async recognize(){
   return {provider:'doubao',source:'xiaobai',model:'doubao-fixture',
    result:{tasks:[{title:'前期筹备',phase:'preproduction',startDate:'2026-11-20'}]}};
 }};
 const {payload}=await recognizeProjectDocument({bytes:Buffer.from(text),file:{name:'排期.pdf'},
  type:'timeline',provider,render:async()=>({text,images:[],linearTasks})});
 assert.equal(payload.tasks.length,4);
 assert.ok(payload.tasks.some(row=>row.title==='交付'&&row.startDate==='2026-12-28'));
});
