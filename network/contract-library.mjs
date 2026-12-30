// Persistent, owner-managed documents. Never use a file under the install
// directory as the authoritative copy. Admin mutations run in control's transaction.
import {randomUUID} from 'node:crypto';
import {sharedTemplate} from '../desktop/docx.mjs';
import {fail} from './protocol.mjs';

export function createContractLibrary({db,commit,audit,initial=[]}){
 db.exec(`CREATE TABLE IF NOT EXISTS by_contract_templates (
   id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL,
   content BLOB NOT NULL, sha256 TEXT NOT NULL, fields TEXT NOT NULL,
   fingerprint TEXT NOT NULL, revision INTEGER NOT NULL, enabled INTEGER NOT NULL, updated TEXT NOT NULL
 )`);
 const get=id=>db.prepare('SELECT * FROM by_contract_templates WHERE id=?').get(id);
 const list=active=>db.prepare(`SELECT id,name,role,sha256,length(content) AS size,revision,enabled,updated,fingerprint,
   json_array_length(fields) AS fieldCount,
   (SELECT count(*) FROM json_each(fields) WHERE json_extract(value,'$.binding')<>'' AND json_extract(value,'$.enabled')) AS boundCount
   FROM by_contract_templates ${active?'WHERE enabled=1':''} ORDER BY updated DESC,id`).all().map(row=>({...row,enabled:!!row.enabled}));
 const checked=(input,options)=>{
  try{return sharedTemplate(input,options)}
  catch(error){fail(error.message||'请核对 Word 模板和待填项。',422)}
 };
 function publish(input,previous,actor){
  const {bytes,template,fingerprint}=checked(input);
  if(previous?.fingerprint===fingerprint)return;
  const {id,name,role,sha256,fields}=template;
  const revision=(previous?.revision||0)+1;
  const data=[name,role,bytes,sha256,JSON.stringify(fields),fingerprint,revision,new Date().toISOString(),id];
  if(previous)db.prepare('UPDATE by_contract_templates SET name=?,role=?,content=?,sha256=?,fields=?,fingerprint=?,revision=?,updated=? WHERE id=?').run(...data);
  else{
   if(db.prepare('SELECT count(*) AS total FROM by_contract_templates').get().total>=500)fail('已达 500 份模板上限，请替换已有模板。',409);
   db.prepare('INSERT INTO by_contract_templates(name,role,content,sha256,fields,fingerprint,revision,updated,id,enabled) VALUES (?,?,?,?,?,?,?,?,?,1)').run(...data);
  }
  audit(actor,previous?'template-replace':'template-add',{id,role,revision,fields:fields.length});
 }
 // Only the release containing seed documents may mark this migration complete.
 // Reinstalling it cannot restore disabled documents or replace later edits.
 if(initial.length)commit(()=>{
  if(db.prepare("SELECT 1 FROM config WHERE key='contract-library-064'").get())return;
  for(const seed of initial)if(!get(seed.id))publish(seed,null,'system');
  db.prepare("INSERT INTO config(key,value) VALUES('contract-library-064',?)").run(new Date().toISOString());
 });
 function admin(body,username){
  const {action,id,revision}=body,actor='ops:'+username;
  if(action==='list')return {items:list(false)};
  if(action==='inspect')return checked({content:body.content},{inspect:true});
  const previous=typeof id==='string'&&id?get(id):null;
  if(!previous&&!(action==='save'&&id===undefined))fail('模板不存在，请刷新后重试。',404);
  if(previous&&previous.revision!==revision)fail('这份模板已有新版本，请刷新后再修改。',409);
  if(action==='detail'){
   const {info,template}=checked({...previous,content:Buffer.from(previous.content).toString('base64'),fields:JSON.parse(previous.fields)});
   return {info,fields:template.fields};
  }
  if(action==='enable'&&typeof body.enabled==='boolean'){
   if(!!previous.enabled!==body.enabled){
    db.prepare('UPDATE by_contract_templates SET enabled=?,updated=? WHERE id=?').run(Number(body.enabled),new Date().toISOString(),id);
    audit(actor,body.enabled?'template-enable':'template-disable',{id,revision});
   }
  }else if(action==='save'){
   if(previous&&body.enabled!==!!previous.enabled)fail('发布状态已变化，请刷新后再修改。',409);
   const content=previous&&body.content===undefined?Buffer.from(previous.content).toString('base64'):body.content;
   publish({id:previous?.id||randomUUID(),name:body.name,role:body.role,fields:body.fields,content},previous,actor);
  }else fail('请选择有效的模板操作。');
  return {items:list(false)};
 }
 // Only invoked after the existing signed member/nonce checks.
 function serve(code,body){
  if(body.id===undefined)return {code,items:list(true)};
  const row=typeof body.id==='string'&&get(body.id);
  if(!row?.enabled||body.revision!==row.revision||body.fingerprint!==row.fingerprint)fail('模板已更新或停用，请重新同步。',409);
  return {code,item:{id:row.id,name:row.name,role:row.role,revision:row.revision,fields:JSON.parse(row.fields),content:Buffer.from(row.content).toString('base64')}};
 }
 return {admin,serve};
}
