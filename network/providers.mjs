import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {arkChat} from '../desktop/ark-chat.mjs';
import {companyInput,companyQueries,providerCredentials,scenes} from '../lib/company-queries.mjs';
import {obj,fail,memberCode,number,digest} from './protocol.mjs';

const day=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const schema=`
 CREATE TABLE IF NOT EXISTS by_providers(name TEXT PRIMARY KEY, sealed BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS by_grants(code TEXT PRIMARY KEY REFERENCES members(code), qcc INTEGER NOT NULL,
 doubao INTEGER NOT NULL, scenes TEXT NOT NULL, revision INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS by_provider_usage(code TEXT NOT NULL, date TEXT NOT NULL, provider TEXT NOT NULL,
 used INTEGER NOT NULL, PRIMARY KEY(code,date,provider));`;
function validateChat(input){
  const {messages,maxTokens=5200,responseFormat}=obj(input);
  if(!Array.isArray(messages)||messages.length<1||messages.length>2)fail('豆包请求格式错误。');
  const clean=messages.map((message,index)=>{
    const {role,content}=obj(message);
    if(role!==(index===messages.length-1?'user':'system'))fail('不支持的角色。');
    if(typeof content==='string'&&content.length<=200000)return {role,content};
    if(role!=='user'||!Array.isArray(content)||!content.length||content.length>19)fail('请减少上传材料。');
    return {role,content:content.map(item=>{
      if(item?.type==='text'&&typeof item.text==='string'&&item.text.length<=160000)return {type:'text',text:item.text};
      if(item?.type==='image_url'&&typeof item.image_url?.url==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(item.image_url.url))
        return {type:'image_url',image_url:{url:item.image_url.url}};
      fail('仅支持内嵌图片和文字。');
    })};
  });
  if(responseFormat!==undefined&&(!['json_object','json_schema'].includes(responseFormat?.type)||JSON.stringify(responseFormat).length>65536))fail('无法识别模型输出格式。');
  return {messages:clean,maxTokens:number(maxTokens,'回复长度',1,16384),responseFormat};
}

export function createProviders({db,directory,commit,audit,member,allowed,query,chat=arkChat}){
  db.exec(schema);
  const lookup=companyQueries(query),active=new Map();
  const get=(sql,...args)=>db.prepare(sql).get(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const row=provider=>get('SELECT sealed FROM by_providers WHERE name=?',provider);
  // Keep the wrapping key outside SQLite and the distribution tree. A missing key fails closed.
  function vault(write=false){
    const file=path.join(directory,'providers.secret');
    if(write&&!fs.existsSync(file)&&!get('SELECT 1 FROM by_providers LIMIT 1'))
      fs.writeFileSync(file,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx',flush:true});
    if(!fs.existsSync(file)||!fs.lstatSync(file).isFile()||(process.platform!=='win32'&&(fs.statSync(file).mode&0o077)))fail('中台凭据保护文件不可用，请由管理员核对备份和权限。',409);
    return cloudSecretStorage(fs.readFileSync(file,'utf8'));
  }
  function grant(code){
    const g=get('SELECT * FROM by_grants WHERE code=?',code);
    const used=name=>get('SELECT used FROM by_provider_usage WHERE code=? AND date=? AND provider=?',code,day(),name)?.used||0;
    return {code,qcc:g?.qcc||0,doubao:g?.doubao||0,scenes:JSON.parse(g?.scenes||'[]'),usedQcc:used('qcc'),usedDoubao:used('doubao'),revision:g?.revision||0};
  }
  function admin(body,username){
    const {action,provider}=obj(body);
    if(action==='grant'){
      const code=memberCode(body.code);
      if(!member(code))fail('工作室不存在。',404);
      if(body.revision!==grant(code).revision)fail('授权已更新，请刷新后再操作。',409);
      const qcc=number(body.qcc,'企查查每日上限',0,1000),doubao=number(body.doubao,'豆包每日上限',0,1000);
      if(!Array.isArray(body.scenes)||body.scenes.some(s=>!scenes.includes(s))||(qcc&&!body.scenes.length))fail('请核对获准的查询类型。');
      if((qcc&&!row('qcc'))||(doubao&&!row('doubao')))fail('请先保存相应的中台凭据。',409);
      if((qcc||doubao)&&member(code).revoked)fail('该成员已解除接入。',409);
      run('INSERT INTO by_grants VALUES(?,?,?,?,1) ON CONFLICT(code) DO UPDATE SET qcc=excluded.qcc,doubao=excluded.doubao,scenes=excluded.scenes,revision=revision+1',
        code,qcc,doubao,JSON.stringify(qcc?[...new Set(body.scenes)]:[]));
      audit('ops:'+username,'provider-grant',{code,qcc,doubao});
    }else if(action==='save'||action==='clear'){
      if(!['qcc','doubao'].includes(provider))fail('请选择服务。');
      if(action==='save'){
        const sealed=vault(true).encryptString(JSON.stringify(providerCredentials(body,provider)));
        run('INSERT OR REPLACE INTO by_providers VALUES(?,?)',provider,sealed);
      }else{
        run('DELETE FROM by_providers WHERE name=?',provider);
        run(provider==='qcc'?"UPDATE by_grants SET qcc=0,scenes='[]',revision=revision+1":"UPDATE by_grants SET doubao=0,revision=revision+1");
      }
      audit('ops:'+username,'provider-'+provider+'-'+action,{});
    }else if(action!=='status')fail('无此服务设置。');
    return {qcc:!!row('qcc'),doubao:!!row('doubao'),grants:db.prepare('SELECT code FROM by_grants').all().map(({code})=>grant(code))};
  }
  async function serve(code,body){
    const {provider}=obj(body);
    const g=grant(code);
    if(body.action==='grants')return {grants:g};
    if(!['qcc','doubao'].includes(provider)||body.action!=='use')fail('未知服务。');
    const record=row(provider);
    const check=()=>{
      const latest=grant(code);
      allowed(code);
      if(!record||!latest[provider]||member(code)?.revoked||latest.revision!==g.revision||
          (provider==='qcc'&&!latest.scenes.includes(body.input?.scene))||
          !Buffer.from(record.sealed).equals(Buffer.from(row(provider)?.sealed||[])))fail('中台未授权本次调用，或授权已变更。',403);
    };
    check();
    function reserve(){
      commit(()=>{
        check();
        const result=run('INSERT INTO by_provider_usage VALUES(?,?,?,1) ON CONFLICT(code,date,provider) DO UPDATE SET used=used+1 WHERE used<?',code,day(),provider,g[provider]);
        if(!result.changes)fail('今日中台额度已用完，请联系管理员。',429);
        audit(code,'provider-use-'+provider,{scene:provider==='qcc'?body.input.scene:'chat'});
      });
    }
    const credentials=JSON.parse(vault().decryptString(Buffer.from(record.sealed)));
    let result;
    if(provider==='qcc'){
      const input=companyInput(body.input);
      result=await lookup({scope:[code,g.revision,digest(record.sealed)],input,credentials,reserve,allowProfile:g.scenes.includes('identity')});
    }else{
      const request=validateChat(body.input);
      if((active.get(code)||0)>=3)fail('正在处理多份材料，请稍后重试。',429);
      reserve();
      active.set(code,(active.get(code)||0)+1);
      try{
        const {text,usage}=await chat({...request,key:credentials.key,timeout:110000,retries:0});
        result={text,usage};
      }finally{active.set(code,active.get(code)-1)}
    }
    check();
    return result;
  }
  return {admin,serve};
}
