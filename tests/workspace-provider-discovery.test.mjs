import {freeTestStudio} from './free-services-fixture.mjs';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {hubServer,openHub} from '../network/hub.mjs';
import {issueFirstOwner} from './first-owner-fixture.cjs';
import {firstOwnerForm} from './first-owner-https-fixture.mjs';

const key=()=>randomBytes(24).toString('hex');
const company={confirmed:true,scene:'search',keyword:'测试企业',expectedSource:'hub'};

// Each case starts with a joined studio that has never opened its provider settings.
// Exercise the normal HTTP session and signed hub protocol, but no external providers.
async function fixture(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'biin-provider-discovery-'));
 const oldEnv=process.env,bridgeToken=key(),target={},calls={grants:0,chat:0,query:0,local:0};
 const server=hubServer(target).listen(0,'127.0.0.1');
 let service,hub,cookie,origin;
 t.after(async()=>{
  try{await service?.shutdownForUpdate()}
  finally{
   process.env=oldEnv;
   server.closeAllConnections();
   await new Promise(done=>server.close(done));
   hub?.close();fs.rmSync(base,{recursive:true,force:true});
  }
 });
 await once(server,'listening');
 server.on('request',req=>{
  if(req.url!=='/v1/providers')return;
  let packet='';
  req.on('data',chunk=>packet+=chunk);
  req.on('end',()=>{if(JSON.parse(packet).data.action==='grants')calls.grants++});
 });
 hub=openHub(path.join(base,'hub'),{
  origin:'http://127.0.0.1:'+server.address().port,
  chat:async()=>{calls.chat++;return {text:'OK'}},
  query:async()=>{calls.query++;return {companies:[],scene:'search'}}
 });
 Object.assign(target,hub);
 const admin=body=>hub.providers.admin(body,'owner');
 const local=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(origin&&new URL(url).origin===origin)return local(url,options);
  if(url!=='https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions')throw Error('Unexpected upstream blocked');
  calls.local++;
  return Response.json({choices:[{finish_reason:'stop',message:{content:'OK'}}]});
 });
 process.env={...oldEnv,BAICE_STANDALONE:'1',BIIN_INSTALLED_LOCAL:'0',BAICE_PUBLIC_ORIGIN:'',
  LEDGER_DATA_DIR:path.join(base,'studio'),LEDGER_HOST:'127.0.0.1',LEDGER_PORT:'0',
  LEDGER_BRIDGE_TOKEN:bridgeToken,AI_INTERNAL_URL:'http://127.0.0.1:0',ARK_API_KEY:''};
 service=await import('../cloud/server.mjs?fixture='+key());
 if(!service.server.listening)await once(service.server,'listening');
 origin='http://127.0.0.1:'+service.server.address().port;
 async function http(route,body,session=cookie,status=200){
  const response=await local(origin+'/ledger/'+route,{method:body?'POST':'GET',redirect:'error',
   signal:AbortSignal.timeout(5000),headers:{Origin:origin,'Content-Type':'application/json',...(session?{Cookie:session}:{})},
   body:body&&JSON.stringify(body)});
  const data=await response.json();
  assert.equal(response.status,status,route+' '+response.status+' '+(data.error||''));
  return {data,cookie:response.headers.getSetCookie()[0]?.split(';')[0]};
 }
 const token=await issueFirstOwner(origin,{bridgeToken});
 const setup=await http('auth/setup',{token});
 cookie=(await http('auth/setup/complete',firstOwnerForm,setup.cookie)).cookie;
 const api=async(route,...args)=>(await http('api/'+route,...args)).data;
 const {me:{code}}=await api('opc/join',{name:'测试工作室',invitation:hub.invite()});
 admin({action:'save',provider:'doubao',key:key()});
 admin({action:'save',provider:'qcc',key:key(),secret:key()});
 freeTestStudio(hub,code);
 const grant=(revision,doubao)=>admin({action:'grant',code,revision,qcc:10,doubao,scenes:['search']});
 grant(0,10);
 return {calls,api,http,grant,studio:path.join(base,'studio')};
}

test('原生首页首次检查仅核对主账号授权，无需先打开设置，不消耗服务额度',async t=>{
 const {api,http,calls,studio}=await fixture(t);
 await api('mobile/brief',undefined,null,401);
 await api('assistant/chat',{text:'你好'},null,401);
 await api('opc/company',company,null,401);
 const invite=await api('accounts',{action:'invite',username:'qa-other',displayName:'副管理员',roles:['admin']});
 const other=await http('auth/activate',{token:invite.activationToken,password:key()+'Q1'});
 assert.equal((await api('mobile/brief',undefined,other.cookie)).canAsk,false);
 await api('assistant/config',{action:'test'},other.cookie,403);
 await api('opc/company',company,other.cookie,403);
 await api('data');await api('info');await api('assistant/tasks');
 await api('mobile/brief',{unexpected:true},undefined,400);
 await api('mobile/guide?topic=invalid',undefined,undefined,400);
 assert.equal(calls.grants,0);
 assert.equal((await api('mobile/brief')).canAsk,true);
 assert.equal((await api('mobile/guide?topic=general')).canAsk,true);
 fs.writeFileSync(path.join(studio,'workspace-providers.bin'),'invalid fixture');
 assert.equal((await api('mobile/brief')).canAsk,false);
 assert.equal((await api('mobile/guide?topic=general')).canAsk,false);
 await api('mobile/brief',{},undefined,409);
 assert.deepEqual(calls,{grants:1,chat:0,query:0,local:0});
});

test('项目识别可直接读取中台授权状态，查看任务列表不触发授权检查',async t=>{
 const {api,calls}=await fixture(t);
 const record={kind:'project',id:randomUUID(),name:'测试项目',code:'pending',categoryId:'tvc',
  contactId:'',rate:6,budget:0,contract:0,status:'制作中'};
 await api('data',{revision:(await api('data')).revision,ops:[{action:'save',record}]});
 await api('projects/jobs?projectId='+record.id);
 assert.equal(calls.grants,0);
 assert.equal((await api('projects/status')).configured,true);
 assert.deepEqual(calls,{grants:1,chat:0,query:0,local:0});
});

test('企查查首次直接查询发现授权，保留来源确认与计费边界',async t=>{
 const {api,calls}=await fixture(t);
 await api('opc/company',{...company,confirmed:false},undefined,400);
 assert.equal(calls.grants,0);
 await api('opc/company',{...company,expectedSource:'local'},undefined,409);
 assert.deepEqual(calls,{grants:1,chat:0,query:0,local:0});
 await api('opc/company',company);
 assert.deepEqual(calls,{grants:1,chat:0,query:1,local:0});
});

test('直接发起对话使用已授权的豆包，未进入设置也能识别服务',async t=>{
 const {api,calls}=await fixture(t);
 assert.equal((await api('assistant/chat',{text:'你好'})).text,'OK');
 assert.deepEqual(calls,{grants:1,chat:1,query:0,local:0});
});

test('测试当前豆包连接只调用所选来源一次，撤权不重发到工作室私有连接',async t=>{
 const {api,calls,grant}=await fixture(t);
 const status=await api('assistant/config',{action:'test'});
 assert.equal(status.origin,'hub');assert.equal(status.tested,true);
 assert.deepEqual(calls,{grants:1,chat:1,query:0,local:0});
 await api('assistant/config',{action:'save',key:key()});
 assert.equal(calls.local,1);
 grant(1,0);
 await api('assistant/config',{action:'test'},undefined,403);
 assert.deepEqual(calls,{grants:1,chat:1,query:0,local:1});
 await api('opc/providers',{action:'source',provider:'doubao',source:'local',confirmed:true});
 assert.equal((await api('assistant/config',{action:'test'})).origin,'workspace');
 assert.equal(calls.local,2);
 await api('assistant/config',{action:'clear',confirmed:true});
 assert.equal((await api('assistant/status')).configured,false);
});
