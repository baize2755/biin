import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {OWNER} from '../desktop/store.mjs';
import {createAssistantTasks} from '../cloud/assistant-tasks.mjs';
import {projectBudgets} from '../cloud/project-budget.mjs';
import {projectAssessments} from '../cloud/assessment-queue.mjs';

const result={source:'豆包',overview:{summary:'一日拍摄',roles:['执行'],steps:['拍摄'],risks:['天气']},
 budget:{budgetCents:90000,revenueCents:120000,stages:[{name:'制作',bps:10000}],summary:'预算'},
 planner:{input:{projectId:'a',codes:['123456']},result:{summary:'受限报价快照'}}};
const actor={id:randomUUID(),source:'local',roles:['admin'],isWorkspaceOwner:true};
function fixture(t){
 const sqlite=new DatabaseSync(':memory:');
 const root=mkdtempSync(join(tmpdir(),'biin-assess-'));
 const safe=cloudSecretStorage(randomUUID());
 const store={sqlite,snapshot:()=>({records:[{kind:'project',id:'a'},{kind:'project',id:'b'}]})};
 sqlite.exec('PRAGMA foreign_keys=ON; CREATE TABLE ledger_records(owner TEXT,id TEXT,kind TEXT,data TEXT,PRIMARY KEY(owner,id))');
 for(const id of ['a','b'])sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?)').run(OWNER,id,'project',JSON.stringify({name:'项目'+id}));
 const budget=projectBudgets(store);
 let tasks,assessments,time=Date.now(),access=true,provider='studio';
 const pending=[];
 const allowed=()=>access;
 function restart(){
  tasks?.shutdown();
  tasks=createAssistantTasks({root,safe,clock:()=>time++,canAssess:allowed,
   run:(_kind,...args)=>assessments.run(...args),
   saveAssessment:(...args)=>assessments.publish(...args)});
  assessments=projectAssessments({store,tasks,allowed,connection:()=>provider,
    generate:({ask})=>ask({}),ask:()=>{const run=Promise.withResolvers();pending.push(run);return run.promise}});
 }
 restart();
 t.after(()=>{tasks.shutdown();sqlite.close();rmSync(root,{recursive:true,force:true})});
 const read=(projectId='a',action='read')=>assessments.handle(actor,{action,projectId});
 const queue=(action='list',id)=>tasks.handle(actor,{action,id});
 return {read,queue,start:(id='a')=>read(id,'start'),budget:()=>budget({action:'read',projectId:'a'}),
   pending,restart,sqlite,expire:()=>time+=8*86400000,revoke:()=>access=false,restore:()=>access=true,switchSource:()=>provider='hub'};
}
test('重评失败、取消及迟到回复均不覆盖原草稿，删除任务不恢复可发送的组队快照',async t=>{
 const f=fixture(t);
 f.start();await tick();f.pending[0].resolve(result);await tick();
 const {taskId}=f.read(), original=await f.budget();
 assert.deepEqual(f.read().result,result);
 assert.ok(!f.sqlite.prepare('SELECT result FROM project_assessments').get().result.includes('受限报价'));
 f.start();await tick();
 f.pending[1].reject(Error('private details'));await tick();
 assert.equal(f.read().status,'failed');
 assert.doesNotMatch(f.read().error,/private details/);
 assert.equal(f.read().taskId,taskId);
 f.start();await tick();f.queue('cancel',f.queue().tasks[0].id);
 f.pending[2].resolve({...result,overview:{summary:'late'}});await tick();
 assert.equal(f.read().status,'cancelled');
 assert.equal(f.read().taskId,taskId);
 assert.deepEqual(await f.budget(),original);
 f.queue('remove',taskId);
 assert.equal(f.read().taskId,undefined);
 assert.equal(f.read().result.planner,null);
 assert.deepEqual(f.read().result.overview,result.overview);
});
test('排队时变更服务来源或撤权，旧请求不能回写，下一份未发送且不可越权读取', async t=>{
 const f=fixture(t);
 f.start();f.start('b');await tick();assert.equal(f.pending.length,1);
 f.switchSource();f.pending[0].resolve(result);await tick();
 assert.equal(f.pending.length,1);
 assert.equal(f.read().status,'failed');
 assert.equal(f.read('b').status,'failed');
 f.start();await tick();
 const id=f.queue().tasks[0].id;
 f.revoke();
 assert.deepEqual(f.queue().tasks,[]);
 assert.throws(()=>f.queue('detail',id),{status:404});
 f.pending[1].resolve(result);await tick();f.restore();
 assert.equal(f.read().status,'failed');
 assert.equal(f.read().version,0);
 assert.deepEqual(await f.budget(),{version:0});
});
test('重启不重放模型，七天后仍保留预算和总览，未完成重评不影响上次结果', async t=>{
 const f=fixture(t);
 f.start();await tick();f.pending[0].resolve(result);await tick();
 f.start();await tick();f.restart();
 assert.equal(f.read().status,'failed');
 f.pending[1].resolve(result);await tick();
 assert.equal(f.pending.length,2);
 f.expire();
 assert.deepEqual(f.queue().tasks,[]);
 assert.deepEqual(f.read().result.overview,result.overview);
 assert.equal(f.read().result.planner,null);
 assert.equal(f.read().version,1);
 assert.equal((await f.budget()).version,1);
});
