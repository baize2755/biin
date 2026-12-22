import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openHub, hubServer } from '../network/hub.mjs';

const origin='https://network.example.test:9443',admin='https://admin.example.test:9443';
const password=()=>'Aa4-'+randomBytes(16).toString('hex');
const ticket=url=>url.split('#setup=')[1];
const directory=t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'biin-admin-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}));
  return folder;
};
function open(folder){
  const previous=process.env.BAOYING_ADMIN_ORIGIN;
  try{
    process.env.BAOYING_ADMIN_ORIGIN=admin;
    return openHub(folder,{origin});
  }finally{
    if(previous===undefined)delete process.env.BAOYING_ADMIN_ORIGIN;
    else process.env.BAOYING_ADMIN_ORIGIN=previous;
  }
}
async function fixture(t,folder=directory(t)){
  const h=open(folder),server=hubServer(h).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{server.close();server.closeAllConnections();await once(server,'close');h.close()});
  function client(){
    const jar=new Map();
    async function api(route,body,status=200,extra={}){
      const headers={
        host:new URL(admin).host,origin:admin,'x-real-ip':'192.0.2.12','x-forwarded-proto':'https',
        'content-type':'application/json',cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...extra
      };
      const r=http.request({hostname:'127.0.0.1',port:server.address().port,method:body?'POST':'GET',
        path:'/admin/'+route,headers});
      const wait=once(r,'response');
      r.end(body?JSON.stringify(body):undefined);
      const [res]=await wait;
      let data='';
      for await(const chunk of res)data+=chunk;
      if(status)assert.equal(res.statusCode,status,route+' HTTP '+res.statusCode);
      for(const line of res.headers['set-cookie']||[]){
        assert.match(line,/^__Host-by_(?:ops|setup)_[a-f0-9]{12}=[\w-]*; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
        const [name,value]=line.split(';')[0].split('=');
        if(value)jar.set(name,value);else jar.delete(name);
      }
      return status?JSON.parse(data):res.statusCode;
    }
    return {api,jar,exchange:(link,status)=>api('setup/exchange',{ticket:ticket(link)},status)};
  }
  return {folder,h,client};
}

test('中台云端初始化不签发凭证，非交互输出不能领取或重置管理员',t=>{
  const dir=directory(t);
  const cli=(...args)=>spawnSync(process.execPath,['network/operate.mjs',...args],{encoding:'utf8',
    env:{...process.env,BAOYING_DATA_DIR:dir,BAOYING_ORIGIN:origin,BAOYING_PRIVATE_ADMIN:'1',BAOYING_ADMIN_ORIGIN:admin}});
  const initial=cli('init-db',origin);
  assert.equal(initial.status,0);assert.doesNotMatch(initial.stdout+initial.stderr,/#(?:setup|join)=/);
  for(const args of [['admin'],['reset-admin','admin'],['init-db',origin]]){
    const result=cli(...args);
    assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout+result.stderr,/#(?:setup|join)=/);
  }
  const hub=open(dir);
  try{
    for(const name of ['by_admins','invites'])assert.equal(hub.db.prepare('SELECT count(*) n FROM '+name).get().n,0);
  }finally{hub.close()}
});

test('首次开通需要私密凭证，重发撤销旧链接及旧会话，使用后不允许再次初始化',async t=>{
  const {h,folder,client}=await fixture(t),a=client(),b=client(),username='studio.owner',pw=password();
  const form={username,password:pw};
  assert.equal((await a.api('session')).needsSetup,true);
  await a.api('state',null,401);
  await a.api('setup',form,410);
  const link=h.issueSetup();
  assert.ok(link.startsWith(admin+'/admin/#setup='));
  assert.ok(h.invite().startsWith(origin+'/#join='));
  await a.api('setup',{...form,ticket:ticket(link)},410);
  await a.api('setup/exchange',{ticket:ticket(link)},403,{origin});
  await a.api('session',null,403,{'x-forwarded-proto':'http'});
  const before=await a.exchange(link);
  assert.equal(before.setup.firstOwner,true);
  assert.deepEqual((await a.api('session')).setup,before.setup);
  await b.exchange(link,410);
  await a.api('state',null,401);
  const second=open(folder);
  let renewed,stale;
  try{stale=second.issueSetup();renewed=second.issueSetup({username:'other'})}finally{second.close()}
  assert.equal((await a.api('session')).setup,undefined);
  await a.api('setup',form,410);await b.exchange(stale,410);
  await b.exchange(renewed);
  const stored=JSON.stringify(h.db.prepare('SELECT * FROM by_admins').all());
  assert.ok(!stored.includes(ticket(renewed))&&!stored.includes([...b.jar.values()][0]));
  await b.api('setup',{...form,username:'bad name'},400);
  await b.api('setup',{...form,password:'short'},400);
  assert.equal((await b.api('setup',form)).admin.username,username);
  assert.equal(b.jar.size,1);
  assert.equal((await a.api('session')).needsSetup,false);
  assert.throws(()=>h.issueSetup({username:'different'}),{status:409});
  assert.equal(h.db.prepare('SELECT count(*) n FROM by_admins').get().n,1);
  await a.exchange(renewed,410);await b.api('setup',form,410);
  await a.api('login',{username:'admin',password:pw},401);
  const result=await a.api('login',form);
  assert.equal(result.admin.role,'owner');
  await a.api('command',{action:'invite'},403);
  const audit=JSON.stringify(h.db.prepare('SELECT * FROM events').all());
  assert.ok(!audit.includes(ticket(renewed))&&!audit.includes(pw)&&!audit.includes(result.csrf));
});

test('过期、并发领取、并发提交及账号恢复均不能产生第二位主管理员',async t=>{
  const {h,client}=await fixture(t),a=client(),b=client();
  const expire=()=>h.db.prepare('UPDATE by_admins SET setup_until=?').run(Date.now()-100);
  const old=h.issueSetup();expire();await a.exchange(old,410);
  await a.exchange(h.issueSetup());expire();
  await a.api('setup',{password:password()},410);
  const link=h.issueSetup();
  const results=await Promise.all([a.exchange(link,0),b.exchange(link,0)]);
  assert.deepEqual(results.sort(),[200,410]);
  const active=a.jar.size?a:b,form={username:'original',password:password()};
  const submitted=await Promise.all([active.api('setup',form,0),active.api('setup',{...form,username:'another'},0)]);
  assert.deepEqual(submitted.sort(),[200,410]);
  const owner=(await active.api('session')).admin.username;
  const reset=h.issueSetup({username:owner,reset:true});
  assert.throws(()=>h.issueSetup(),{status:409});
  assert.equal((await active.exchange(reset)).setup.firstOwner,false);
  await active.api('setup',{...form,username:'replacement'},403);
  await active.api('setup',{username:owner,password:password()});
  assert.equal(h.db.prepare('SELECT count(*) n FROM by_admins').get().n,1);
});

test('受邀运营账号不能借开通改名或越权，同一来源反复尝试会触发限流',async t=>{
  const {h,client}=await fixture(t),a=client(),b=client();
  const username='existing',pw=password();
  await a.exchange(h.issueSetup());
  const owner=await a.api('setup',{username,password:pw});
  const invitation=await a.api('command',{action:'account',username:'reader',role:'observer'},200,{'x-baoying-csrf':owner.csrf});
  assert.equal((await b.exchange(invitation.ticket)).setup.firstOwner,false);
  await b.api('setup',{username:'new-owner',password:password()},403);
  assert.equal((await b.api('setup',{username:'reader',password:password()})).admin.role,'observer');
  await b.api('releases/list',null,403);
  await a.api('login',{username,password:pw});
  for(let i=0;i<16;i++)await a.exchange('test#setup=invalid',410);
  await a.exchange('test#setup=invalid',429);
  await a.api('setup/exchange',{ticket:'invalid'},410,{'x-real-ip':'192.0.2.13'});
});

test('既有私有中台原账号在启用独立管理域之后可登录，密码摘要与成员邀请保持不变',async t=>{
  const folder=directory(t);
  const previous=process.env.BAOYING_PRIVATE_ADMIN;
  process.env.BAOYING_PRIVATE_ADMIN='1';
  const legacy=openHub(folder,{origin});
  if(previous===undefined)delete process.env.BAOYING_PRIVATE_ADMIN;
  else process.env.BAOYING_PRIVATE_ADMIN=previous;
  const server=hubServer(legacy).listen(0,'127.0.0.1');
  await once(server,'listening');
  const pw=password();
  let before,invites;
  try{
    const link=legacy.issueSetup();
    const req=http.request({hostname:'127.0.0.1',port:server.address().port,path:'/admin/setup',method:'POST',
      headers:{host:new URL(link).host,origin:new URL(link).origin,'content-type':'application/json'}});
    const wait=once(req,'response');
    req.end(JSON.stringify({ticket:ticket(link),password:pw}));
    const [res]=await wait;
    res.resume();
    assert.equal(res.statusCode,200);
    legacy.invite();
    before=legacy.db.prepare('SELECT username,password_hash,salt,revision FROM by_admins').get();
    invites=legacy.db.prepare('SELECT * FROM invites').all();
  }finally{
    server.close();server.closeAllConnections();await once(server,'close');legacy.close();
  }
  const {client,h}=await fixture(t,folder);
  assert.equal(h.adminOrigin,admin);
  assert.throws(()=>h.issueSetup(),{status:409});
  const browser=client();
  assert.equal((await browser.api('session')).needsSetup,false);
  assert.equal((await browser.api('login',{username:'admin',password:pw})).admin.role,'owner');
  assert.deepEqual(h.db.prepare('SELECT username,password_hash,salt,revision FROM by_admins').get(),before);
  assert.deepEqual(h.db.prepare('SELECT * FROM invites').all(),invites);
});
