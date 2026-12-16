import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {createProjectJobs} from '../cloud/project-jobs.mjs';

async function waitFor(predicate) {
 for (let attempt=0;attempt<100;attempt++) {
   const value = predicate();
   if (value) return value;
   await delay(10);
 }
 assert.fail('识别任务未达到预期状态');
}

test('restarted worker preserves the file, queued work and completed batch checkpoints', async () => {
 const sqlite = new DatabaseSync(':memory:');
 const store = {sqlite};
 const input = {actor:'owner',projectId:'p',file:{id:'file',name:'两张费用表.xlsx'},type:'quote',sha256:'hash'};
 let release;
 let late;
 let firstRuns = 0;
 const first = createProjectJobs({store, async execute(row, checkpoint) {
   firstRuns++;
   checkpoint.save('part-1',{source:'sheet-a'});
   checkpoint.progress(1,2,'识别第二张工作表');
   late = new Promise(resolve => { release=resolve; });
   await late;
   return {payload:'old execution'};
 }});
 const job = first.enqueue(input);
 assert.equal(job.state,'queued');
 assert.equal(first.enqueue(input).id,job.id);
 await waitFor(()=>first.list('p','owner')[0]?.completed===1);
 const queued = first.enqueue({...input,file:{id:'two',name:'报价二.xlsx'},sha256:'second-hash'});
 first.stop();
 release();
 await late;
 await delay(0);
 let retryRuns = 0;
 const second = createProjectJobs({store, async execute(row, checkpoint) {
   if (row.id===job.id) {
     assert.deepEqual(checkpoint.read('part-1'),{source:'sheet-a'});
     retryRuns++;
   }
   return {payload:row.filename};
 }});
 try {
   assert.equal(firstRuns,1);
   const failed = second.list('p','owner').find(entry=>entry.id===job.id);
   assert.equal(failed.state,'failed');
   assert.match(failed.error,/重启/);
   assert.deepEqual(second.list('p','other'),[]);
   assert.equal(second.result(job.id,'other'),null);
   assert.throws(()=>second.retry(job.id,'other'),/找不到/);
   second.resume();
   assert.equal((await waitFor(()=>second.result(queued.id,'owner'))).payload,'报价二.xlsx');
   assert.equal(second.retry(job.id,'owner').state,'queued');
   assert.equal((await waitFor(()=>second.result(job.id,'owner'))).payload,'两张费用表.xlsx');
   assert.equal(retryRuns,1);
   second.applied(job.id,'owner');
   assert.equal(second.result(job.id,'owner'),null);
   assert.equal(second.list('p','owner').some(entry=>entry.id===job.id),false);
 } finally {
   second.stop();
   sqlite.close();
 }
});
