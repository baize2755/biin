// Keep the latest successful proposal beyond the assistant's seven-day history.
// Only the owner's private task can publish it. No project or ledger record is written.
import {fail,list,number,obj,str} from '../network/protocol.mjs';
import {OWNER} from '../desktop/store.mjs';
import {assessProject} from './project-assessment.mjs';

const live=t=>t?.status==='queued'||t?.status==='running';
function editedOverview(value){
  const data=obj(value);
  const lines=items=>list(items,12).map(s=>str(s,'总览条目',250));
  return {summary:str(data.summary,'项目思路',1500),roles:lines(data.roles),steps:lines(data.steps),risks:lines(data.risks)};
}
export function projectAssessments({store,opc,tasks,allowed,connection,ask,generate=assessProject}){
  const db=store.sqlite;
  db.exec(`CREATE TABLE IF NOT EXISTS project_assessments(
    owner TEXT NOT NULL, project_id TEXT NOT NULL, actor TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 0, result TEXT, overview TEXT, successful TEXT,
    latest TEXT, provider TEXT, issue TEXT, PRIMARY KEY(owner,project_id,actor),
    FOREIGN KEY(owner,project_id) REFERENCES ledger_records(owner,id) ON DELETE CASCADE)`);
  const key=(actor,id)=>[OWNER,id,actor.id];
  const get=(actor,id)=>db.prepare('SELECT * FROM project_assessments WHERE owner=? AND project_id=? AND actor=?').get(...key(actor,id));
  const project=id=>{
    const row=db.prepare("SELECT data FROM ledger_records WHERE owner=? AND kind='project' AND id=?").get(OWNER,id);
    if(!row)fail('没有找到项目，请刷新后重试。',404);
    return JSON.parse(row.data);
  };
  function lookup(actor,id){
    if(!id)return;
    try{return tasks.handle(actor,{action:'detail',id})}catch(e){if(e.status!==404)throw e}
  }
  function read(actor,id){
    const record=get(actor,id);
    const latest=lookup(actor,record?.latest);
    const saved=record?.successful===record?.latest?latest:lookup(actor,record?.successful);
    const error=record?.issue||latest?.error;
    return {status:record?.issue?'failed':latest?.status||(record?.result?'done':connection()?'idle':'unconfigured'),
      version:record?.version||0,...(error?{error}:{}),
      // Partner profiles, quotes and dispatch IDs live together in the encrypted
      // task. Never resurrect a sendable plan after that task has been removed.
      ...(record?.result?{result:{...JSON.parse(record.result),planner:saved?.status==='done'?saved.result?.planner??null:null}}:{}),
      ...(record?.overview?{overview:JSON.parse(record.overview)}:{}),
      ...(saved?.status==='done'?{taskId:saved.id,draft:saved.draft}:{})};
  }
  function enqueue(actor,id,trigger){
    const item=project(id);
    if(item.status==='已归档')fail('已归档项目不能重新评估。',409);
    const provider=connection();
    if(!provider){
      if(trigger==='start')fail('请在工作台设置中连接豆包，再重新评估。',409);
      return;
    }
    const current=lookup(actor,get(actor,id)?.latest);
    if(live(current)){
      // A win can add a Brief to a pre-existing project after generation started.
      // A job still waiting in the queue will already read the updated Brief.
      if(trigger!=='won'||current.status==='queued')return;
      tasks.handle(actor,{action:'cancel',id:current.id});
    }
    const {id:taskId}=tasks.startAssessment(actor,item.name,{projectId:id});
    try{
      db.prepare(`INSERT INTO project_assessments(owner,project_id,actor,latest,provider) VALUES(?,?,?,?,?)
        ON CONFLICT(owner,project_id,actor) DO UPDATE SET latest=excluded.latest,provider=excluded.provider,issue=NULL`)
        .run(...key(actor,id),taskId,provider);
    }catch(e){tasks.handle(actor,{action:'remove',id:taskId});throw e}
  }
  // The initiating business write has already succeeded. Queue capacity or an
  // unavailable assistant must not turn a committed win into a failed HTTP save.
  function afterSave(actor,id,trigger){
    try{
      if(!allowed(actor))return;
      enqueue(actor,id,trigger);
    }catch{
      try{
        db.prepare(`INSERT INTO project_assessments(owner,project_id,actor,issue) VALUES(?,?,?,?)
          ON CONFLICT(owner,project_id,actor) DO UPDATE SET issue=excluded.issue`)
          .run(...key(actor,id),'未能加入 AI 队列。请检查豆包连接及任务数量后重新评估。');
      }catch{/* The project may have been removed. */}
    }
  }
  function handle(actor,raw){
    if(!allowed(actor))fail('仅限有权限的工作室主账号。',403);
    const body=obj(raw),id=str(body.projectId,'项目',160);
    project(id);
    if(body.action==='start')enqueue(actor,id,'start');
    else if(body.action==='edit'){
      const edit=editedOverview(body.overview);
      const updated=db.prepare(`UPDATE project_assessments SET overview=?,version=version+1
        WHERE owner=? AND project_id=? AND actor=? AND version=? AND result IS NOT NULL`)
        .run(JSON.stringify(edit),...key(actor,id),number(body.version,'方案版本',1));
      if(!updated.changes)fail('评估方案已更新，请重新打开核对。',409);
    }else if(body.action!=='read')fail('不支持该评估操作。');
    return read(actor,id);
  }
  async function run({projectId},actor,signal,taskId){
    function check(){
      signal.throwIfAborted();
      const record=get(actor,projectId);
      if(!allowed(actor)||!record||record.latest!==taskId||!record.provider||record.provider!==connection())
        fail('项目、账号或服务连接已变化，请重新评估。',409);
    }
    check();
    const result=await generate({store,opc,actor,projectId,signal,ask:options=>{check();return ask(options)}});
    check();
    return result;
  }
  function publish(job,result,actor){
    if(!allowed(actor))fail('评估权限已变化，请重新核对。',403);
    const id=job.projectId;
    db.exec('BEGIN IMMEDIATE');
    try{
      const update=db.prepare(`UPDATE project_assessments SET successful=latest,result=?,version=version+1,issue=NULL
        WHERE owner=? AND project_id=? AND actor=? AND latest=?`).run(JSON.stringify({source:result.source,budget:result.budget,overview:result.overview}),...key(actor,id),job.id);
      if(!update.changes)fail('项目已变更，本次建议未写入。',409);
      // Manual saves never set auto, including drafts from before this migration.
      db.prepare(`INSERT INTO project_budget_drafts(project_id,revision,data,updated) VALUES(?,1,?,?)
        ON CONFLICT(project_id) DO UPDATE SET data=excluded.data,revision=revision+1,updated=excluded.updated
        WHERE json_extract(project_budget_drafts.data,'$.auto')=1`)
        .run(id,JSON.stringify({...result.budget,auto:true}),new Date().toISOString());
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  return {afterSave,handle,run,publish};
}
