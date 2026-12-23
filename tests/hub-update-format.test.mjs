import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign,createPrivateKey,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {HUB_FILES,HUB_VERSION,MAX_HUB_PACKAGE,buildHubPackage,verifyHubPackage,compareHubVersions} from '../network/hub-update.mjs';

const {privateKey,publicKey}=generateKeyPairSync('ed25519',{
  privateKeyEncoding:{format:'pem',type:'pkcs8'},publicKeyEncoding:{format:'pem',type:'spki'}
});
const notes='修复邀请地址\n新增中台升级';
function fixture(t){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'biin-hub-format-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const root=path.join(temp,'source');
  for(const name of [...HUB_FILES,'tools/build-hub-update.mjs']){
    const file=path.join(root,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    if(['network/hub-update.mjs','tools/build-hub-update.mjs','cloud/windows-private.mjs'].includes(name))
      fs.copyFileSync(new URL('../'+name,import.meta.url),file);
    else fs.writeFileSync(file,'// fixture '+name);
  }
  return {temp,root};
}

// Re-sign only synthetic fixtures to exercise format checks after successful verification.
function repack(bytes,change){
  const magicLength=bytes.indexOf(10)+1,start=magicLength+4,end=start+bytes.readUInt32BE(magicLength);
  const header=JSON.parse(bytes.subarray(start,end).toString());
  const data=Buffer.from(bytes.subarray(end,-64));
  change(header,data);
  const json=Buffer.from(JSON.stringify(header)),prefix=Buffer.from(bytes.subarray(0,start));
  prefix.writeUInt32BE(json.length,magicLength);
  const body=Buffer.concat([prefix,json,data]);
  return Buffer.concat([body,sign(null,body,privateKey)]);
}

test('中台升级包只包含固定程序文件，按源码版本签发并保留字节与说明',t=>{
  const {root}=fixture(t);
  for(const name of ['data/ledger.db','network/config.json','desktop/main.mjs','deploy/cloud/hub-updater.mjs']){
    fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});
    fs.writeFileSync(path.join(root,name),'SYNTHETIC_EXCLUDED');
  }
  const bytes=buildHubPackage(root,privateKey,notes);
  assert.equal(bytes.includes('SYNTHETIC_EXCLUDED'),false);
  const pack=verifyHubPackage(bytes,publicKey,'3.6.0');
  assert.equal(pack.version,HUB_VERSION);
  assert.equal(pack.notes,notes);
  assert.equal(pack.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual(pack.files.map(f=>f.path),HUB_FILES);
  assert.equal(new Set(HUB_FILES).size,24);
  for(const file of pack.files)assert.deepEqual(file.bytes,fs.readFileSync(path.join(root,file.path)));
  const source=path.join(root,'network/hub-update.mjs');
  fs.writeFileSync(source,fs.readFileSync(source,'utf8').replace("'"+HUB_VERSION+"'","'3.6.10'"));
  assert.equal(verifyHubPackage(buildHubPackage(root,privateKey,notes),publicKey,'3.6.9').version,'3.6.10');
});

test('拒绝错误公钥、私钥代公钥、损坏及超限包、同版与降级',t=>{
  const {root}=fixture(t);
  const bytes=buildHubPackage(root,privateKey,notes);
  const other=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'});
  const status=code=>e=>e.status===code;
  for(const key of [other,privateKey,undefined])assert.throws(()=>verifyHubPackage(bytes,key,'3.6.0'),status(403));
  const corrupt=Buffer.from(bytes);
  corrupt[corrupt.length-65]^=1;
  assert.throws(()=>verifyHubPackage(corrupt,publicKey,'3.6.0'),status(403));
  assert.equal(MAX_HUB_PACKAGE,24*1024*1024);
  for(const input of [Buffer.alloc(MAX_HUB_PACKAGE+1),Buffer.from('PK'),Buffer.alloc(512)])
    assert.throws(()=>verifyHubPackage(input,publicKey,'3.6.0'),status(400));
  for(const version of [HUB_VERSION,'10.0.0'])
    assert.throws(()=>verifyHubPackage(bytes,publicKey,version),status(409));
  for(const version of ['1.00.0','latest','3.6.1-rc.1',null])
    assert.throws(()=>compareHubVersions(HUB_VERSION,version),status(400));
});

test('即使署名正确，也拒绝跨平台、路径变更、夹带文件、摘要异常及版本不符',t=>{
  const {root}=fixture(t);
  const bytes=buildHubPackage(root,privateKey,notes);
  for(const change of [
    h=>h.platform='biin-workspace',h=>h.version='9.0.0',h=>h.version='9.00.0',h=>h.notes='',
    h=>h.files.pop(),h=>h.files[0].path='../test',h=>h.files[0].path=h.files[1].path,
    h=>h.files[0].path='data/config.json',h=>h.files[0].size=MAX_HUB_PACKAGE,
    h=>h.files.at(-1).size--,h=>h.files[0].sha256='0'.repeat(64),h=>h.extra=true,
    (_,data)=>data[0]^=1,(_,data)=>data[0]=0
  ])assert.throws(()=>verifyHubPackage(repack(bytes,change),publicKey,'3.6.0'),e=>e.status===400);
});

test('源文件缺失、链接、密钥内容、空说明等不可签发',t=>{
  const {root}=fixture(t),source=path.join(root,HUB_FILES[0]);
  const build=()=>buildHubPackage(root,privateKey,notes);
  assert.throws(()=>buildHubPackage(root,privateKey,' '),/升级说明/);
  fs.writeFileSync(source,privateKey);
  assert.throws(build,/程序文件/);
  fs.writeFileSync(source,Buffer.from([0xff]));
  assert.throws(build,/程序文件/);
  fs.unlinkSync(source);
  assert.throws(build,/ENOENT/);
  fs.linkSync(path.join(root,HUB_FILES[1]),source);
  assert.throws(build,/源文件/);
  if(process.platform!=='win32'){
    fs.unlinkSync(source);
    fs.symlinkSync(path.join(root,HUB_FILES[2]),source);
    assert.throws(build,/源文件/);
  }
});

test('离线签发工具拒绝仓库内生成私钥、权限过宽或覆盖旧文件，可独立验包',t=>{
  const {root,temp}=fixture(t);
  const cli=(...args)=>spawnSync(process.execPath,[path.join(root,'tools/build-hub-update.mjs'),...args],{cwd:temp,encoding:'utf8'});
  const dir=path.join(temp,'keys'),priv=path.join(dir,'hub-update-private.pem'),pub=path.join(dir,'hub-update-public.pem');
  const output=path.join(temp,'test.biinhub');
  assert.equal(cli('keygen',path.join(root,'keys')).status,1);
  assert.equal(fs.existsSync(path.join(root,'keys')),false);
  const repo=path.join(temp,'other');
  fs.mkdirSync(path.join(repo,'.git'),{recursive:true});
  assert.equal(cli('keygen',path.join(repo,'keys')).status,1);
  if(process.platform!=='win32'){
    fs.symlinkSync(root,path.join(temp,'link'));
    assert.equal(cli('keygen',path.join(temp,'link/keys')).status,1);
  }
  const gen=cli('keygen',dir);
  assert.equal(gen.status,0,gen.stderr);
  assert.doesNotMatch(gen.stdout+gen.stderr,/BEGIN PRIVATE KEY/);
  const saved=fs.readFileSync(pub);
  assert.equal(cli('keygen',dir).status,1);
  assert.deepEqual(fs.readFileSync(pub),saved);
  if(process.platform!=='win32'){
    assert.equal(fs.statSync(priv).mode&0o777,0o600);
    fs.chmodSync(priv,0o644);
    assert.equal(cli('build',priv,output,notes).status,1);
    fs.chmodSync(priv,0o600);
  }
  const built=cli('build',priv,output,notes);
  assert.equal(built.status,0,built.stderr);
  assert.equal(cli('build',priv,output,'另一个版本').status,1);
  assert.equal(verifyHubPackage(fs.readFileSync(output),saved,'3.6.0').notes,notes);
  assert.equal(cli('verify',pub,output,'3.6.0').status,0);
  assert.equal(cli('verify',pub,output,HUB_VERSION).status,1);
  const passphrase=randomBytes(24).toString('hex'),unlock=path.join(temp,'unlock'),encrypted=path.join(temp,'signed.biinhub');
  fs.writeFileSync(priv,createPrivateKey(fs.readFileSync(priv)).export({type:'pkcs8',format:'pem',cipher:'aes-256-cbc',passphrase}));
  fs.writeFileSync(unlock,passphrase,{mode:0o600});
  assert.notEqual(cli('build',priv,encrypted,notes).status,0);
  const signed=cli('build',priv,encrypted,notes,unlock);
  assert.equal(signed.status,0,signed.stderr);
  assert.ok(!signed.stdout.includes(passphrase));
  assert.deepEqual(fs.readFileSync(output),fs.readFileSync(encrypted));
});
