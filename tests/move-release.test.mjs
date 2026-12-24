import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {VERSION} from '../lib/ledger.mjs';
import {moveRelease,pinMoveInstaller,verifiedMoveFiles} from '../cloud/move-release.mjs';
import {installOta} from './move-ota-fixture.mjs';

const linux={skip:process.platform!=='linux'};
function fixture(t){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'biin-release-move-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const base=path.join(tmp,'base'),root=path.join(tmp,'data'),source=path.join(tmp,'src');
 const write=(name,data)=>{
  const file=path.join(source,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,data);
 };
 for(const name of ['cloud/server.mjs','cloud/public/app.js','cloud/public/bridge.js','cloud/public/style.css',
  'cloud/public/index.html','desktop/store.mjs','desktop/schema.sql','desktop/data-route.mjs',
  'network/protocol.mjs','cloud/updates.mjs'])write(name,'sample');
 write('lib/ledger.mjs',"export const VERSION = '"+VERSION+"';");
 const {cache,record,program,bytes}=installOta({root,source});
 const params={base,root,program};
 const active=path.join(cache,'active.json'),pkg=path.join(program,'package.bup');
 return {params,tmp,active,pkg,cache,record,bytes,trust:path.join(root,'release-trust.json')};
}

test('搬家只采用当前签名包的原始内容，不采集解包后的脚本、缓存或业务文件',linux,t=>{
 const {params,cache,pkg,bytes}=fixture(t);
 fs.writeFileSync(path.join(cache,'scratch.secret'),'private');
 fs.mkdirSync(path.join(params.program,'cloud'));
 fs.writeFileSync(path.join(params.program,'cloud/server.mjs'),'local change');
 const release=moveRelease(params);
 const files=verifiedMoveFiles(release,'3.6.0');
 assert.equal(files.get('cloud/server.mjs').toString(),'sample');
 assert.equal(files.size,11);
 assert.throws(()=>verifiedMoveFiles(release,VERSION));
 assert.throws(()=>verifiedMoveFiles(release,'9.0.0'));
 const damaged=Buffer.from(bytes);damaged[10]^=1;
 fs.writeFileSync(pkg,damaged);
 assert.throws(()=>verifiedMoveFiles(moveRelease(params),'3.6.0'));
 fs.truncateSync(pkg,1);
 assert.throws(()=>moveRelease(params));
});

test('旧工作台、回退空指针、其他账套和不同运行目录彼此隔离',linux,t=>{
 const {params,active,cache}=fixture(t);
 const builtin={...params,program:path.join(params.base,'app')};
 assert.throws(()=>moveRelease(builtin));
 assert.throws(()=>moveRelease({...params,program:cache}));
 fs.writeFileSync(active,'null');
 assert.equal(moveRelease(builtin),null);
 assert.throws(()=>moveRelease(params));
 fs.renameSync(cache,cache+'-other');
 assert.equal(moveRelease(builtin),null);
 assert.throws(()=>moveRelease(params));
});

test('发布记录、签发者或信任地址不匹配时不允许退回安装底版',linux,t=>{
 const {params,record,active,trust}=fixture(t);
 const write=(file,data)=>fs.writeFileSync(file,JSON.stringify(data));
 const original=JSON.parse(fs.readFileSync(trust,'utf8'));
 for(const change of [{origin:'https://other.example.org'},{key:'invalid'}]){
  write(trust,{...original,...change});
  assert.throws(()=>moveRelease(params));
 }
 write(trust,original);
 for(const change of [{signature:'invalid'},{version:'3.6.0'},{platform:'android'},{sha256:'0'.repeat(64)},{id:'../outside'}]){
  write(active,{...record,...change});
  assert.throws(()=>moveRelease(params));
 }
 fs.unlinkSync(active);
 assert.throws(()=>moveRelease(params));
});

test('拒绝危险权限、链接、额外硬链接或非普通文件',linux,t=>{
 const {params,pkg,active,trust,cache}=fixture(t);
 for(const file of [pkg,active,trust,params.program,cache]){
  const original=fs.statSync(file).mode;
  fs.chmodSync(file,original|0o020);
  assert.throws(()=>moveRelease(params));
  fs.chmodSync(file,original);
  fs.renameSync(file,file+'.saved');
  fs.symlinkSync(file+'.saved',file);
  assert.throws(()=>moveRelease(params));
  fs.unlinkSync(file);fs.renameSync(file+'.saved',file);
 }
 fs.linkSync(pkg,pkg+'.link');
 assert.throws(()=>moveRelease(params));
});

test('只替换安装器唯一的精确版本检查，未知模板、冲突和非法版本均中止',()=>{
 const installer=fs.readFileSync(new URL('../deploy/cloud/setup.sh',import.meta.url),'utf8');
 const next='3.7.8';
 const pinned=pinMoveInstaller(installer,VERSION,next);
 assert.equal(pinMoveInstaller(pinned,next,VERSION),installer);
 assert.throws(()=>pinMoveInstaller(installer,VERSION,'latest'));
 assert.throws(()=>pinMoveInstaller(installer,VERSION,'3.7.8\n'));
 assert.throws(()=>pinMoveInstaller(installer,'2.0.0',next));
 assert.throws(()=>pinMoveInstaller(installer+installer,VERSION,next));
 assert.throws(()=>pinMoveInstaller(installer.replace('grep -Eq "export const VERSION','custom-control'),VERSION,next));
});
