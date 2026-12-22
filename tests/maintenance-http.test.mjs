import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { firstOwnerFixture, firstOwnerForm, setupPath } from './first-owner-https-fixture.mjs';
import { createAgencyAccounts } from '../cloud/agency-accounts.mjs';
import { LocalStore } from '../desktop/store.mjs';
import { restore } from '../tools/safecopy.mjs';

const route='/ledger/api/maintenance';
const post=(body,headers)=>({method:'POST',headers,body});
function session(response,prefix='/ledger'){
  assert.equal(response.status,200);
  const cookie=response.headers['set-cookie'].find(value=>value.split(/;\s*/).includes('Path='+prefix));
  assert.ok(cookie);
  return {Cookie:cookie.split(';')[0]};
}

// Use the fixture's own CA and keep bytes intact (its JSON helper decodes UTF-8).
function download(app,url,headers){
  const ca=fs.readFileSync(path.join(path.dirname(app.dataRoot),'tls.crt'));
  return new Promise((resolve,reject)=>{
    const req=https.get(app.origin+url,{ca,headers,agent:false,timeout:5000},res=>{
      const chunks=[];
      res.on('error',reject);
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
    });
    req.on('error',reject);
    req.on('timeout',()=>req.destroy(Error('Local HTTPS transfer timed out')));
  });
}

test('工作台 HTTPS 后台备份仅授权主账号，重新登录可查看进度，断点下载并在新目录还原', {timeout:45000}, async t=>{
  const app=await firstOwnerFixture(t);
  if(!app)return;
  const bridge=app.bearer.Authorization.slice('Bearer '.length);
  fs.writeFileSync(path.join(app.dataRoot,'bridge.secret'),bridge,{mode:0o600,flag:'wx'});
  const setup=session(await app.public(setupPath,post({token:await app.issue()})),setupPath);
  const owner=session(await app.public(setupPath+'/complete',post(firstOwnerForm,setup)));
  const invite=await app.public('/ledger/api/accounts',post({
    action:'invite',username:'qa-second-admin',displayName:'另一位管理员',roles:['admin'],
  },owner));
  assert.equal(invite.status,200);
  const secondaryPassword='A9'+randomBytes(20).toString('hex');
  const admin=session(await app.public('/ledger/auth/activate',post({token:invite.data.activationToken,password:secondaryPassword})));
  const password=randomBytes(24).toString('base64url');
  const body={action:'backup',password,currentPassword:firstOwnerForm.password};
  assert.equal((await app.public(route)).status,401);
  assert.equal((await app.public(route,post(body))).status,401);
  assert.equal((await app.public(route,{headers:admin})).status,403);
  assert.equal((await app.public(route,post({...body,currentPassword:secondaryPassword},admin))).status,403);
  assert.equal((await app.public(route,post(body,{...owner,Origin:'https://cross.example.test'}))).status,403);
  assert.equal((await app.direct(route,{headers:owner})).status,403);
  assert.equal((await app.public(route,post({...body,password:firstOwnerForm.password},owner))).status,400);
  assert.equal((await app.public(route,post({...body,currentPassword:'Not-Our-Password-1234'},owner))).status,401);
  const empty=await app.public(route,{headers:owner});
  assert.equal(empty.status,200);
  assert.equal(empty.data.backup,null);

  const queued=await app.public(route,post(body,owner));
  assert.equal(queued.status,202);
  assert.equal(queued.data.backup.status,'running');
  assert.match(queued.headers['cache-control'],/no-store/);
  const {id}=queued.data.backup;
  const url=route+'/download/'+id;
  assert.equal((await app.public(route,post(body,owner))).status,409);
  assert.equal((await app.public(url,{headers:owner})).status,404);
  assert.equal((await app.public('/ledger/api/data',{headers:owner})).status,200);
  const current=session(await app.public('/ledger/auth/login',post({username:firstOwnerForm.username,password:firstOwnerForm.password})));
  const states=[queued.data];
  let backup;
  for(let i=0;i<220;i++){
    const response=await app.public(route,{headers:current});
    assert.equal(response.status,200);
    states.push(response.data);
    backup=response.data.backup;
    assert.equal(backup.id,id);
    if(backup.status!=='running')break;
    assert.ok(backup.percent===null||(backup.percent>=0&&backup.percent<100));
    await delay(50);
  }
  assert.equal(backup.status,'ready');
  assert.equal(backup.percent,100);
  assert.ok(backup.size>64&&backup.files>=2&&backup.expiresAt>Date.now());
  for(const sensitive of [bridge,firstOwnerForm.password,password,owner.Cookie,app.dataRoot]){
    assert.ok(!JSON.stringify(states).includes(sensitive));
    assert.ok(!app.logs().includes(sensitive));
  }

  assert.equal((await app.public(url)).status,401);
  assert.equal((await app.public(url,{headers:admin})).status,403);
  assert.equal((await app.public(url,{headers:{...current,'Sec-Fetch-Site':'cross-site'}})).status,403);
  assert.equal((await app.public(url+'?extra=1',{headers:current})).status,403);
  assert.equal((await app.public(route+'/download/'+randomUUID(),{headers:current})).status,404);
  const invalid=await download(app,url,{...current,Range:'bytes='+backup.size+'-'});
  assert.equal(invalid.status,416);
  assert.equal(invalid.headers['content-range'],'bytes */'+backup.size);
  const head=await download(app,url,{...current,Range:'bytes=0-63'});
  const rest=await download(app,url,{...current,Range:'bytes=64-'});
  assert.equal(head.status,206);
  assert.equal(rest.status,206);
  assert.equal(head.headers['content-range'],'bytes 0-63/'+backup.size);
  assert.equal(head.bytes.length,64);
  const all=await download(app,url,current);
  assert.equal(all.status,200);
  assert.equal(all.bytes.length,backup.size);
  assert.match(all.headers['cache-control'],/no-store/);
  assert.match(all.headers['content-disposition'],/^attachment;.*\.baice"/);
  assert.deepEqual(Buffer.concat([head.bytes,rest.bytes]),all.bytes);
  const folder=path.dirname(app.dataRoot);
  const archive=path.join(folder,'download.baice'),destination=path.join(folder,'restored');
  fs.writeFileSync(archive,all.bytes,{mode:0o600,flag:'wx'});
  assert.equal(restore({archive,password,destination}).files,backup.files);
  const store=new LocalStore(path.join(destination,'data'));
  try{
    const accounts=createAgencyAccounts({store});
    assert.equal(accounts.authenticate(owner.Cookie.split('=')[1]),null);
    assert.equal((await accounts.login(firstOwnerForm)).actor.isWorkspaceOwner,true);
    assert.equal(store.snapshot().records.find(r=>r.kind==='settings').workspaceName,firstOwnerForm.brand);
  }finally{store.close()}
  assert.equal((await app.public('/ledger/auth/me',{headers:owner})).status,200);
});
