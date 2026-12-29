import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import dns from 'node:dns/promises';
import {once} from 'node:events';
import {randomBytes,sign,generateKeyPairSync} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openHub,hubServer} from '../network/hub.mjs';
import {readInvite,signedBytes} from '../network/protocol.mjs';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {createEdge} from '../deploy/cloud/front.mjs';

for(const promote of [false,true])test((promote?'旧本机中台绑定协作域':'双域中台')+'，预留、重发和恢复邀请均可由独立工作台通过签名域接入',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-join-'));
  const signed=new URL('https://network.example.test:9443'),admin=new URL('https://admin.example.test:9443');
  const oldEnv=process.env;
  process.env={...oldEnv,BIIN_ENROLLMENT_ORIGIN:signed.origin};
  t.after(()=>{process.env=oldEnv});
  const env={BAOYING_ORIGIN:signed.origin,BAOYING_ADMIN_ORIGIN:admin.origin,BAOYING_PRIVATE_ADMIN:'1',
    BAOYING_DATA_DIR:path.join(dir,'network'),BAOYING_PORT:'8790'};
  let hub,backend,edge;
  t.after(async()=>{
    for(const server of [edge,backend])if(server?.listening)await new Promise(done=>server.close(done));
    hub?.close();
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  const tls=spawnSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes',
    '-days','1','-subj','/CN='+signed.hostname,'-addext','subjectAltName=DNS:'+signed.hostname+',DNS:'+admin.hostname,
    '-keyout','tls.key','-out','tls.crt'],{cwd:dir,windowsHide:true});
  if(tls.error?.code==='ENOENT')return t.skip('需要 OpenSSL 1.1.1+');
  assert.equal(tls.status,0);
  const cli=fileURLToPath(new URL('../network/operate.mjs',import.meta.url));
  const local='http://127.0.0.1:8790';
  const keys=generateKeyPairSync('ed25519');
  function packet(op,data={}){
    const r={publicKey:keys.publicKey.export({type:'spki',format:'der'}).toString('base64url'),time:Date.now(),nonce:randomBytes(20).toString('hex'),data};
    return {...r,signature:sign(null,signedBytes(local,op,r),keys.privateKey).toString('base64url')};
  }
  let existing;
  if(promote){
    const old=openHub(env.BAOYING_DATA_DIR,{origin:local});
    existing=old.process('join',packet('join',{ticket:readInvite(old.invite({admin:true})).ticket,name:'旧成员'})).me.code;
    old.close();
    assert.throws(()=>openHub(env.BAOYING_DATA_DIR,{origin:signed.origin}),/另一个站点/);
  }else assert.equal(spawnSync(process.execPath,[cli,'init-db'],{cwd:dir,env:{...process.env,...env}}).status,0);
  const previous=process.env,cwd=process.cwd();
  try{
    process.env={...previous,...env};
    hub=openHub(env.BAOYING_DATA_DIR,{origin:env.BAOYING_ORIGIN,bindLocal:promote});
    if(promote){
      hub.close();
      assert.throws(()=>openHub(env.BAOYING_DATA_DIR,{origin:'https://mismatch.example.test:9443',bindLocal:true}),/不符/);
      hub=openHub(env.BAOYING_DATA_DIR,{origin:env.BAOYING_ORIGIN});
      const direct={socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(local).host}};
      const snapshot=hub.process('state',packet('state'),direct);
      assert.equal(snapshot.me.code,existing);
      assert.equal(snapshot.origin,local);
      assert.equal(readInvite(hub.process('invite',packet('invite'),direct).invitation).origin,signed.origin);
      direct.headers['x-forwarded-proto']='https';
      assert.throws(()=>hub.process('state',packet('state'),direct),{status:401});
    }
  }finally{process.env=previous}
  backend=hubServer(hub).listen(0,'127.0.0.1');
  await once(backend,'listening');
  try{
    process.chdir(dir);
    edge=createEdge({...env,BIIN_TLS_ROLE:'hub',BIIN_UPSTREAM_PORT:backend.address().port}).server;
  }finally{process.chdir(cwd)}
  edge.listen(0,'127.0.0.1');
  await once(edge,'listening');

  // Keep Host, SNI, certificate checks and request signatures intact. Route both test names only to this edge.
  const request=https.request.bind(https);
  const transport={hostname:'127.0.0.1',port:edge.address().port,ca:fs.readFileSync(path.join(dir,'tls.crt')),agent:false};
  t.mock.method(dns,'lookup',async host=>{
    assert.equal(host,signed.hostname);
    return [{family:4,address:'93.184.216.34'}];
  });
  t.mock.method(https,'request',(url,options,callback)=>{
    assert.equal(url.origin,signed.origin);
    return request({...options,...transport,lookup:undefined,servername:url.hostname,path:url.pathname,
      headers:{...options.headers,host:url.host}},callback);
  });
  let cookie='',csrf='';
  async function control(route,body){
    const req=request({...transport,servername:admin.hostname,path:'/admin/'+route,method:body?'POST':'GET',
      headers:{host:admin.host,origin:admin.origin,cookie,'x-baoying-csrf':csrf,'content-type':'application/json'}});
    const pending=once(req,'response');
    req.end(JSON.stringify(body));
    const [res]=await pending;
    let raw='';for await(const part of res)raw+=part;
    assert.equal(res.statusCode,200,route);
    if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0];
    return JSON.parse(raw);
  }
  const probe=async(domain,route,body)=>{
    const req=request({...transport,servername:domain.hostname,path:route,method:body?'POST':'GET',
      headers:{host:domain.host,'content-type':'application/json'}});
    const result=once(req,'response');req.end(body);
    const [res]=await result;res.resume();
    assert.equal(res.statusCode,body?401:200);
    return res.headers['x-biin-instance'];
  };
  const id=(await fetch('http://127.0.0.1:'+backend.address().port+'/health')).headers.get('x-biin-instance');
  assert.match(id,/^[a-f0-9]{24}$/);
  assert.equal(await probe(signed,'/v1/join','{}'),id);
  assert.equal(await probe(admin,'/admin/session'),id);
  const setup=new URL(hub.issueSetup());
  assert.equal(setup.origin,admin.origin);
  await control('setup/exchange',{ticket:setup.hash.slice('#setup='.length)});
  csrf=(await control('setup',{password:'Aa1-'+randomBytes(20).toString('hex')})).csrf;

  const code='618273',command=action=>control('command',{action,code});
  async function join(invitation){
    assert.equal(readInvite(invitation).origin,signed.origin);
    const root=fs.mkdtempSync(path.join(dir,'workspace-'));
    const opc=createOpcNetwork({root,store:{snapshot:()=>({records:[]})},bridgeToken:randomBytes(32).toString('hex')});
    const result=await opc.handle({method:'POST',path:'/opc/join',actor:{source:'local',roles:['admin']},
      body:{invitation,name:'合成工作室'}});
    assert.equal(result.origin,signed.origin);
    assert.equal(result.me.code,code);
  }
  const first=await command('invite');
  const state=await control('state');
  assert.equal(state.origin,signed.origin);
  await control('command',{action:'cancelInvite',id:state.invites.find(row=>row.code===code).id});
  const second=await command('invite');
  await assert.rejects(join(first.ticket),{status:410});
  await join(second.ticket);
  await assert.rejects(join(second.ticket),{status:410});
  await command('revoke');
  await join((await command('recover')).ticket);
});

test('旧中台发布记录经原签名验证后展示给公网工作室，不改历史文件或信任其他地址',async t=>{
  const {signRecord,validateRecord,digest}=await import('../lib/update-format.mjs');
  const {createReleases}=await import('../network/releases.mjs');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'biin-catalog-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const legacyOrigin='http://127.0.0.1:8790',origin='https://network.example.test:9443';
  const {privateKey}=generateKeyPairSync('ed25519'),dir=path.join(directory,'releases');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir,'release-signing.pem'),privateKey.export({format:'pem',type:'pkcs8'}));
  const url='https://download.example.test/android.apk',catalog=path.join(dir,'catalog.json');
  const row=signRecord({id:'01234567-0000-4000-8000-0123456789ab',origin:legacyOrigin,platform:'android',version:'1.0.0',
    notes:'样例',at:new Date().toISOString(),size:0,sha256:digest(url),name:'demo.apk',url},privateKey);
  const releases=createReleases({hub:{origin,legacyOrigin},directory});
  const list=()=>releases.handle({req:{method:'GET'},path:'/admin/releases/list',admin:{role:'owner'},reply:(status,result)=>({status,result})});
  fs.writeFileSync(catalog,JSON.stringify([row]));
  const {status,result}=await list();
  assert.equal(status,200);
  validateRecord(result.items[0],result.publicKey,origin);
  assert.deepEqual(JSON.parse(fs.readFileSync(catalog,'utf8')),[row]);
  for(const bad of [{...row,notes:'改动'},signRecord({...row,origin:'https://other.example.test'},privateKey)]){
    fs.writeFileSync(catalog,JSON.stringify([bad]));
    assert.equal((await list()).status,403);
  }
});
