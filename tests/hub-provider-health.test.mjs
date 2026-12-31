import {freeTestStudio} from './free-services-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {openHub} from '../network/hub.mjs';
import {readInvite,signedBytes} from '../network/protocol.mjs';

const random=()=>randomBytes(24).toString('hex');
const origin='http://127.0.0.1:18790';
function fixture(t,options={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-service-health-'));
  const hub=openHub(dir,{origin,...options});
  t.after(()=>{hub.close();fs.rmSync(dir,{recursive:true,force:true})});
  const pair=generateKeyPairSync('ed25519');
  const request={publicKey:pair.publicKey.export({format:'der',type:'spki'}).toString('base64url'),
    time:Date.now(),nonce:random(),data:{ticket:readInvite(hub.invite()).ticket,name:'合成工作室'}};
  request.signature=sign(null,signedBytes(origin,'join',request),pair.privateKey).toString('base64url');
  const {me:{code}}=hub.process('join',request);
  freeTestStudio(hub,code);
  const admin=body=>hub.providers.admin(body,'admin');
  const grants=async()=>(await hub.providers.serve(code,{action:'grants'})).grants;
  const grant=(revision,amount=8)=>admin({action:'grant',code,qcc:amount,doubao:amount,scenes:['search'],revision});
  const use=provider=>hub.providers.serve(code,{provider,action:'use',input:provider==='qcc'
    ?{scene:'search',confirmed:true,keyword:'合成企业'}:{messages:[{role:'user',content:'合成消息'}]}});
  return {hub,code,admin,grants,grant,use,file:path.join(dir,'providers.secret')};
}

test('服务状态按工作室授权披露，不调用服务商、不占额度、不改写凭据',async t=>{
  const f=fixture(t,{query:assert.fail,chat:assert.fail});
  const empty={qcc:'missing',doubao:'missing'};
  assert.deepEqual((await f.grants()).readiness,empty);
  assert.equal(fs.existsSync(f.file),false);
  assert.throws(()=>f.grant(0),{status:409});
  const key=random(),secret=random();
  f.admin({action:'save',provider:'qcc',key,secret});
  assert.throws(()=>f.admin({action:'save',provider:'doubao',key:'123456'}),{status:400});
  assert.deepEqual(f.admin({action:'status'}).readiness,{qcc:'ready',doubao:'missing'});
  f.admin({action:'save',provider:'doubao',key:random()});
  assert.deepEqual((await f.grants()).readiness,empty);
  f.grant(0);
  const original=fs.readFileSync(f.file);
  const results=await f.grants();
  assert.deepEqual(results.readiness,{qcc:'ready',doubao:'ready'});
  assert.equal(results.qcc,8);
  assert.equal(results.doubao,8);
  assert.equal(results.revision,1);
  assert.equal(results.usedQcc+results.usedDoubao,0);
  const visible=JSON.stringify([results,f.admin({action:'status'})]);
  for(const value of [key,secret,original.toString()])assert(!visible.includes(value));
  assert.deepEqual(fs.readFileSync(f.file),original);
});

test('保护文件错配或缺失不会显示为可用，也不会扣费或自动重建',async t=>{
  let calls=0;
  const f=fixture(t,{query:()=>{calls++},chat:()=>{calls++}});
  f.admin({action:'save',provider:'qcc',key:random(),secret:random()});
  f.admin({action:'save',provider:'doubao',key:random()});
  f.grant(0);
  const original=fs.readFileSync(f.file);
  fs.writeFileSync(f.file,randomBytes(32).toString('hex'));
  async function blocked(){
    const state={doubao:'unreadable',qcc:'unreadable'};
    assert.deepEqual((await f.grants()).readiness,state);
    assert.deepEqual(f.admin({action:'status'}).readiness,state);
    assert.throws(()=>f.grant(1,9),{status:409});
    for(const p of ['qcc','doubao'])await assert.rejects(f.use(p),{status:409,message:/凭据无法读取/});
    const g=await f.grants();
    assert.equal(g.usedQcc+g.usedDoubao,0);
    assert.equal(g.revision,1);
    assert.equal(calls,0);
  }
  await blocked();
  if(process.platform!=='win32'){
    fs.writeFileSync(f.file,original);
    fs.chmodSync(f.file,0o644);
    await blocked();
  }
  fs.unlinkSync(f.file);
  await blocked();
  assert.equal(fs.existsSync(f.file),false);
  fs.writeFileSync(f.file,original,{mode:0o600});
  assert.deepEqual((await f.grants()).readiness,{qcc:'ready',doubao:'ready'});
  f.hub.db.prepare("UPDATE by_providers SET sealed=? WHERE name='doubao'").run(randomBytes(52));
  assert.deepEqual((await f.grants()).readiness,{qcc:'ready',doubao:'unreadable'});
  f.grant(1,0);
  await assert.rejects(f.use('doubao'),{status:403});
});

test('供应商异常使用固定提示，隐藏原文并保留工作室鉴权与单次用量',async t=>{
  let status=401,calls=0;
  const marker=random();
  const failUpstream=async()=>{calls++;throw Object.assign(Error(marker),{status,arkSafe:true})};
  const f=fixture(t,{query:failUpstream,chat:failUpstream});
  f.admin({action:'save',provider:'qcc',key:random(),secret:random()});
  f.admin({action:'save',provider:'doubao',key:random()});
  f.grant(0);
  for(const [http,pattern] of [[401,/鉴权/],[504,/超时/],[503,/出网/],[429,/额度/]]){
    status=http;
    for(const provider of ['qcc','doubao']){
      await assert.rejects(f.use(provider),e=>{
        assert.equal(e.status,http===429?429:422);
        assert.match(e.message,pattern);
        assert(e.message.includes(provider==='qcc'?'企查查':'豆包'));
        assert(!e.message.includes(marker));
        return true;
      });
    }
  }
  const g=await f.grants();
  assert.equal(g.usedQcc,4);assert.equal(g.usedDoubao,4);assert.equal(calls,8);
  f.hub.revoke(g.code);
  await assert.rejects(f.use('qcc'),{status:403});
  assert.equal(calls,8);
});

test('内置服务商适配器将 HTTP 鉴权拒绝、限流及超时映射为安全提示',async t=>{
  const f=fixture(t),marker=random();
  f.admin({action:'save',provider:'qcc',key:random(),secret:random()});
  f.admin({action:'save',provider:'doubao',key:random()});
  f.grant(0);
  let http=401;
  const fetcher=t.mock.method(globalThis,'fetch',async url=>{
    if(http===0)throw new DOMException(url+marker,'TimeoutError');
    return Response.json({error:{message:url+marker}},{status:http});
  });
  for(const provider of ['qcc','doubao']){
    for(const [status,pattern] of [[401,/鉴权/],[429,/限|额度/],[504,/超时/]]){
      http=status;
      await assert.rejects(f.use(provider),e=>{
        assert.equal(e.status,status===429?429:422);
        assert.match(e.message,pattern);
        assert(!e.message.includes(marker));
        assert.doesNotMatch(e.message,/https?:/);
        return true;
      });
    }
  }
  http=0;
  await assert.rejects(f.use('qcc'),{status:422,message:/超时/});
  assert.equal(fetcher.mock.callCount(),7);
});

test('流式经营分析 · 已签名工作室按游标读取，重复请求只预留一次，撤权后不再返回内容',async t=>{
  let calls=0,release;
  const gate=new Promise(resolve=>{release=resolve});
  const f=fixture(t,{chat:async ({onChunk,cancel})=>{
    calls++;onChunk('先复核交付。');await gate;
    if(cancel.aborted)return {text:'停止'};
    onChunk('再看回款。');return {text:'先复核交付。再看回款。'};
  }});
  f.admin({action:'save',provider:'qcc',key:random(),secret:random()});
  f.admin({action:'save',provider:'doubao',key:random()});f.grant(0);
  const token=random();
  const request=(action,overrides={})=>f.hub.providers.serve(f.code,{provider:'doubao',token,action,...overrides});
  const args={input:{messages:[{role:'user',content:'已提交 3'}],maxTokens:400}};
  const started=await request('stream',args);
  assert.equal(started.done,false);
  assert.equal(started.chunk,'先复核交付。');
  assert.deepEqual(await request('stream',args),started);
  assert.equal(calls,1);
  assert.equal((await f.grants()).usedDoubao,1);
  await assert.rejects(request('stream',{input:{messages:[{role:'user',content:'修改'}],maxTokens:400}}),{status:409});
  const update=request('streamRead',{offset:started.offset});
  release();assert.equal((await update).chunk,'再看回款。');
  const done=await request('streamRead',{offset:started.offset+'再看回款。'.length});
  assert.equal(done.done,true);
  f.grant(1,0);
  await assert.rejects(request('streamRead'),{status:403});
});
test('流式经营分析 · 取消信号到达适配器，读进度不重新调用',async t=>{
  let stopped=false;
  const f=fixture(t,{chat:async({cancel})=>{
    await new Promise(r=>cancel.addEventListener('abort',r,{once:true}));
    stopped=true;
    return {text:'不再显示'};
  }});
  f.admin({action:'save',provider:'qcc',key:random(),secret:random()});
  f.admin({action:'save',provider:'doubao',key:random()});f.grant(0);
  const token=random(),req=(action,extra={})=>f.hub.providers.serve(f.code,{provider:'doubao',token,action,...extra});
  await req('stream',{input:{messages:[{role:'user',content:'汇总'}],maxTokens:400}});
  await req('streamCancel');
  await new Promise(r=>setImmediate(r));
  assert.equal(stopped,true);
  await assert.rejects(req('streamRead'),{status:409});
  assert.equal((await f.grants()).usedDoubao,1);
});
