import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import {execFileSync,spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {checkHubInvites} from '../deploy/cloud/check-hub-invites.mjs';

const signed='https://net.example.test:9443',admin='https://admin.example.test:9443',local='http://127.0.0.1:8790';
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-check-invite-')),file=path.join(dir,'db.sqlite3');
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const write=(name,value)=>fs.writeFileSync(path.join(dir,name),value);
 write('origin',signed);
 write('admin-origin',admin);
 const base='BAOYING_ORIGIN='+signed+'\nBAOYING_PRIVATE_ADMIN=1\nBAOYING_PORT=8790\nBAOYING_DATA_DIR=/var/lib/biin-net/data\nBIIN_TLS_ROLE=hub\nBIIN_UPSTREAM_PORT=8790\n';
 write('common',base+'BAOYING_ADMIN_ORIGIN='+admin+'\n');
 const openssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'pipe'});
 const req=['req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes'];
 openssl(...req,'-x509','-subj','/CN=TestCA','-keyout','ca.key','-out','ca.crt','-days','5');
 openssl(...req,'-subj','/CN=net.example.test','-keyout','tls.key','-out','leaf.csr');
 write('extensions','subjectAltName=DNS:net.example.test,DNS:admin.example.test\nbasicConstraints=CA:FALSE\n');
 openssl('x509','-req','-in','leaf.csr','-CA','ca.crt','-CAkey','ca.key','-set_serial','1','-days','3','-extfile','extensions','-out','tls.crt');
 function set(key,value){
  const db=new DatabaseSync(file);
  try{
   db.exec('CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY,value TEXT)');
   db.prepare('INSERT OR REPLACE INTO config VALUES (?,?)').run(key,value);
  }finally{db.close()}
 }
 set('origin',signed);
 return {dir,file,write,base,set,check:(configOnly=false)=>checkHubInvites({dir,file,configOnly})};
}
function mockRequests(t){
 const calls=[],id='12ab'.repeat(6);
 const replies={'/health':[200,id],'/v1/join':[401,id],'/admin/session':[200,id]};
 for(const transport of [http,https])t.mock.method(transport,'request',(url,options,callback)=>{
  const req=new EventEmitter();
  req.end=body=>{
   calls.push({url,options,body,transport});
   if(url.pathname==='/v1/providers'){
    const res=Object.assign(new EventEmitter(),{statusCode:401,setEncoding(){},destroy(){}});
    callback(res);
    res.emit('data',JSON.stringify({error:'请先接入柏应工作台。'}));
    res.emit('end');
    return;
   }
   const [statusCode,instance]=replies[url.pathname];
   callback({statusCode,headers:{'x-biin-instance':instance,location:'https://invalid.test/'},destroy(){}});
  };
  return req;
 });
 return {calls,replies};
}

test('只读预检核对配置、证书与数据库，区分本机待绑定和公网冲突',async t=>{
 const {check,set,write,base,file}=fixture(t);
 const {calls}=mockRequests(t);
 const before=fs.readFileSync(file);
 assert.match(await check(true),/尚未检查在线/);
 assert.deepEqual(fs.readFileSync(file),before);
 set('origin',local);
 await assert.rejects(check(true),e=>e.code===2&&e.message.includes('BAOYING_BIND_LOCAL=1'));
 set('public_origin','https://other.example.test:9443');
 await assert.rejects(check(true),/数据库绑定/);
 set('public_origin',signed);
 await check(true);
 write('common',base);
 await assert.rejects(check(true),/运行配置/);
 write('origin',local);
 await assert.rejects(check(true),/公网 HTTPS 域名/);
 write('origin',signed);
 write('common',base+'BAOYING_ADMIN_ORIGIN='+admin);
 write('tls.key','synthetic invalid key');
 await assert.rejects(check(true),/证书预检/);
 assert.equal(calls.length,0);
});

test('在线检查仅用临时身份核对免费授权路由，校验实例标识，禁止重定向',async t=>{
 const {check,dir,write,base}=fixture(t);
 const {calls,replies}=mockRequests(t);
 assert.match(await check(),/同一中台/);
 assert.equal(calls.length,4);
 assert.equal(calls[3].url.href,signed+'/v1/providers');
 assert.equal(calls[3].options.method,'POST');
 assert.deepEqual(JSON.parse(calls[3].body).data,{action:'grants'});
 assert.deepEqual(calls.slice(0,3).map(({url,options,body})=>[url.href,options.method,body]),[
  [local+'/health','GET',undefined],[signed+'/v1/join','POST','{}'],[admin+'/admin/session','GET',undefined]
 ]);
 for(const {options,transport,url} of calls){
  assert.equal(transport,url.protocol==='https:'?https:http);
  if(transport===https)assert.equal(options.rejectUnauthorized,true);
  assert.ok(Object.keys(options.headers).every(key=>['content-type','cache-control'].includes(key)));
 }
 replies['/admin/session'][1]='c'.repeat(24);
 await assert.rejects(check(),/不同中台/);
 replies['/admin/session'][1]='';
 await assert.rejects(check(),/实例标识/);
 fs.unlinkSync(path.join(dir,'admin-origin'));
 write('common',base);
 await check();
 replies['/v1/join'][0]=302;
 const n=calls.length;
 await assert.rejects(check(),/返回状态异常/);
 assert.equal(calls.length,n+2);
 replies['/v1/join'][0]=200;
 await assert.rejects(check(),/返回状态异常/);
 replies['/health'][0]=503;
 await assert.rejects(check(),/本机服务返回状态异常/);
});

test('命令行拒绝传入网址或其他参数，不回显内容',()=>{
 const result=spawnSync(process.execPath,['deploy/cloud/check-hub-invites.mjs','synthetic-invalid-input'],{encoding:'utf8'});
 assert.equal(result.status,1);
 assert.match(result.stderr,/config-only/);
 assert.doesNotMatch(result.stdout+result.stderr,/synthetic-invalid-input/);
});
