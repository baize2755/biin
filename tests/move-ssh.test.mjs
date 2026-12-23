import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {buffer} from 'node:stream/consumers';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import childProcess from 'node:child_process';
import {inspectHost,openDestination,resolveDestination} from '../tools/move-ssh.mjs';

const input={domain:'New.Example.org',username:'root'};
const source='https://old.example.org',ip='45.70.20.5',old='45.70.20.6';
const fingerprint='SHA256:'+randomBytes(32).toString('base64').slice(0,-1);
const secret=()=>randomBytes(33).toString('hex')+' @#测试! ';
function dns(addresses=[ip],ipv6=[],previous=[old]){
  return {
    async resolve4(name){
      if(name==='old.example.org.')return previous;
      assert.equal(name,'new.example.org.');
      return addresses;
    },
    async resolve6(name){
      assert.equal(name,'new.example.org.');
      if(ipv6 instanceof Error)throw ipv6;
      return ipv6;
    }
  };
}
const destination=(fields={})=>resolveDestination({...input,...fields},source,dns());

test('搬家只接受完整域名、安全登录名和 SSH 端口，绝不采用用户提供的 IP、命令或配置',async()=>{
  const result=await destination({ip:'127.0.0.1',command:'unsafe',options:['unsafe']});
  assert.deepEqual(result,{domain:'new.example.org',username:'root',port:22,ip});
  assert.ok(Object.isFrozen(result));
  for(const [field,values] of Object.entries({
    domain:['localhost','site.local','test.internal','evil..org','192.0.2.1','127.1','0x7f.0.0.1','123.org:444',
      '[::1]','user@other.org','other.org/','https://other.org','*.other.org','-host.org','bad-.org',
      'old.example.org','x'.repeat(64)+'.org','x.org\n','项目.中国','x.org\0test'],
    username:['','-oProxyCommand=foo','root user','name@mail','a:b','user\n','a'.repeat(33),null],
    port:[0,23,80,443,1023,65536,' 22','022',true,[22],'22 -F','22\n',null]
  }))for(const value of values)await assert.rejects(destination({[field]:value}),{code:'SSH_DESTINATION'});
  await assert.rejects(resolveDestination(input,'',dns()),{code:'SSH_DESTINATION'});
});

test('搬家拒绝内网、特殊地址、旧服务器别名、本机地址及不确定的 DNS 答复',async t=>{
  t.mock.method(os,'networkInterfaces',()=>({eth0:[{address:'45.70.20.8'}]}));
  for(const address of ['0.1.2.3','10.12.34.56','100.64.0.1','100.127.255.255','127.0.0.1','168.63.129.16',
    '169.254.169.254','172.31.255.255','192.0.0.8','192.0.2.12','192.31.196.0','192.52.193.1','192.88.99.0',
    '192.168.17.13','192.175.48.1','198.18.1.1','198.19.1.2','198.51.100.5','203.0.113.1','239.255.255.255',
    '255.255.255.255','45.70.20.8','::ffff:127.0.0.1','foo',old]){
    await assert.rejects(resolveDestination(input,source,dns([address])),{code:'SSH_DNS'});
  }
  for(const resolver of [dns([]),dns([ip,old]),dns([ip,ip]),dns([ip],['2001:db8::1']),
    dns([ip],[],[old,ip]),dns([ip],[],[]),dns([ip],Object.assign(Error('opaque'),{code:'ETIMEOUT'}))]){
    await assert.rejects(resolveDestination(input,source,resolver),{code:'SSH_DNS'});
  }
  await assert.rejects(resolveDestination(input,'https://'+ip,dns()),{code:'SSH_DNS'});
  assert.equal((await resolveDestination(input,'https://'+old,dns([ip],Object.assign(Error(),{code:'ENODATA'})))).ip,ip);
});

// The test process never invokes an SSH client or a DNS service. This stand-in
// runs the real ASKPASS helper with simulated OpenSSH prompts over a Unix socket.
const mockSSH=String.raw`
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const [mode,ip,port,user,key]=process.argv.slice(1);
const host=port==='22'?ip:'['+ip+']:'+port;
const ask=message=>spawnSync(process.env.SSH_ASKPASS,[message],{stdio:['ignore','pipe','ignore'],timeout:5000}).stdout;
const prompt=user+'@'+ip+"'s password: ";
if(mode==='failed'){process.stderr.write('server output');process.exit(1)}
if(mode==='early'){ask(prompt);process.exit(1)}
if(mode==='hang'){setInterval(()=>{},60000)}else{
  const type=mode==='wrongType'?'RSA':'ED25519';
  const aliases=port==='22'?'':"This key is not known by any other names.\n";
  const pin=ask("The authenticity of host '"+host+" ("+host+")' can't be established.\n"+
    type+" key fingerprint is "+key+".\n"+aliases+
    "Are you sure you want to continue connecting (yes/no/[fingerprint])? ");
  if(!pin||pin.toString()!==key)process.exit(2);
  const bytes=ask(mode==='badPrompt'?'Please send a password: ':prompt);
  if(!bytes?.length||ask(prompt)?.length)process.exit(3);
  process.stdout.write(createHash('sha256').update(bytes).digest('hex'));
  process.stdin.pipe(process.stdout);
}
`;

const script="set -eu\nprintf '%s\\n' 'fixture'\n";
const linux={skip:process.platform!=='linux'};
function mockInstallation(t,mode='ok',untrusted=''){
  const tools=path.resolve(import.meta.dirname,'../tools');
  const target=path.join(tools,'move-target.sh'),askpass=path.join(tools,'move-askpass.mjs');
  const {lstatSync,readFileSync}=fs;
  t.mock.method(fs,'lstatSync',(file,...args)=>{
    if(![tools,target,askpass].includes(file))return lstatSync(file,...args);
    const info=lstatSync(file===target?askpass:file,...args);
    info.uid=file===untrusted?1000:0;
    info.mode=(info.mode&~0o777)|(file===tools?0o755:0o644);
    return info;
  });
  t.mock.method(fs,'readFileSync',(file,...args)=>file===target?script:readFileSync(file,...args));
  const {spawn}=childProcess;
  const log=[];
  t.mock.method(childProcess,'spawn',(exe,args,options)=>{
    const {env}=options;
    const helper=env.SSH_ASKPASS;
    const record={exe,args,options,dir:path.dirname(helper),wrapper:readFileSync(helper,'utf8'),
      dirMode:fs.statSync(path.dirname(helper)).mode&0o777,helperMode:fs.statSync(helper).mode&0o777,
      socketMode:fs.statSync(helper+'.sock').mode&0o777};
    log.push(record);
    const ip=args[args.indexOf('--')+1],port=args[args.indexOf('-p')+1],user=args[args.indexOf('-l')+1];
    return spawn(process.execPath,['-e',mockSSH,'--',mode,ip,port,user,fingerprint],options);
  });
  return log;
}

test('预览只在拒绝主机密钥确认前读取一次 ED25519 指纹，不执行命令或发起认证',linux,async t=>{
  const log=mockInstallation(t);
  assert.equal(await inspectHost(await destination()),fingerprint);
  assert.equal(log.length,1);
  const [{exe,args,options,dir,dirMode,helperMode,socketMode}]=log;
  assert.equal(exe,'/usr/bin/ssh');
  assert.deepEqual(args.slice(-3),['-N','--',ip]);
  for(const option of ['-T','-4','-a','-x','-oHostKeyAlgorithms=ssh-ed25519','-oPasswordAuthentication=no',
    '-oClearAllForwardings=yes','-oIdentityAgent=none','-oUserKnownHostsFile=/dev/null',
    '-oGlobalKnownHostsFile=/dev/null','-oPubkeyAuthentication=no','-oKbdInteractiveAuthentication=no',
    '-oStrictHostKeyChecking=ask','-oConnectionAttempts=1'])assert.ok(args.includes(option),option);
  assert.equal(args[args.indexOf('-F')+1],'/dev/null');
  assert.deepEqual(Object.keys(options.env).sort(),['DISPLAY','LC_ALL','PATH','SSH_ASKPASS','SSH_ASKPASS_REQUIRE']);
  assert.equal(options.env.SSH_ASKPASS_REQUIRE,'force');
  assert.equal(options.stdio[2],'ignore');
  assert.equal(dirMode,0o700);
  assert.equal(helperMode,0o700);
  assert.equal(socketMode,0o600);
  assert.ok(!fs.existsSync(dir));
});

test('核准指纹后只提供一次密码，严格隔离进程参数、环境、临时文件和传输内容',linux,async t=>{
  const log=mockInstallation(t);
  for(const username of ['root','opc-user']){
    const password=secret(),port=username==='root'?'22':'22022';
    const peer=await openDestination(await destination({username,port}),fingerprint,
      username==='root'?password:Buffer.from(password));
    try{
      const record=log.at(-1),{args}=record;
      assert.ok(!JSON.stringify(record).includes(password));
      assert.ok(!fs.existsSync(record.dir));
      assert.ok(args.includes('-oNumberOfPasswordPrompts=1'));
      assert.ok(args.includes('-oPasswordAuthentication=yes'));
      assert.equal(args.at(-2),ip);
      const prefix=username==='root'?'':'/usr/bin/sudo -n -- ';
      assert.equal(args.at(-1),"exec "+prefix+"/bin/bash --noprofile --norc -c '"+script.replaceAll("'","'\\''")+"'");
      const data=randomBytes(1024);
      peer.stdin.end(data);
      const reply=await buffer(peer.stdout);
      assert.equal(reply.toString('utf8',0,64),createHash('sha256').update(password).digest('hex'));
      assert.ok(data.equals(reply.subarray(64)));
    }finally{peer.stop();peer.stop()}
  }
});

for(const [mode,code] of [['wrongType','SSH_IDENTITY'],['early','SSH_IDENTITY'],['wrongHost','SSH_IDENTITY'],
  ['badPrompt','SSH_LOGIN'],['failed','SSH_CONNECT']]){
  test('指纹或登录失败即停止，清理通道并只给出安全提示 '+mode,linux,async t=>{
    const log=mockInstallation(t,mode);
    const pin=mode==='wrongHost'?'SHA256:'+'A'.repeat(43):fingerprint;
    const password=secret();
    await assert.rejects(openDestination(await destination(),pin,password),err=>
      err.code===code&&!err.message.includes(password)&&!err.message.includes('server output'));
    assert.equal(log.length,1);
    assert.ok(!fs.existsSync(log[0].dir));
  });
}

test('拒绝伪造目的地、错误格式指纹、非法密码以及非受信安装文件',linux,async t=>{
  const log=mockInstallation(t,'ok',path.resolve(import.meta.dirname,'../tools/move-target.sh'));
  const target=await destination();
  await assert.rejects(inspectHost({...target}),{code:'SSH_DESTINATION'});
  await assert.rejects(openDestination({...target},fingerprint,secret()),{code:'SSH_DESTINATION'});
  await assert.rejects(openDestination(target,'SHA256:invalid',secret()),{code:'SSH_IDENTITY'});
  for(const value of [null,'','a\r','b\n','c\0d',Buffer.alloc(20),'测'.repeat(171)]){
    await assert.rejects(openDestination(target,fingerprint,value),{code:'SSH_LOGIN'});
  }
  await assert.rejects(openDestination(target,fingerprint,secret()),{code:'SSH_CONNECT'});
  assert.equal(log.length,0);
});

test('SSH 身份核实限时，超时关闭连接并清理私有通道',linux,async t=>{
  const log=mockInstallation(t,'hang');
  t.mock.timers.enable({apis:['setTimeout']});
  const check=inspectHost(await destination());
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(log.length,1);
  const result=assert.rejects(check,{code:'SSH_CONNECT'});
  t.mock.timers.tick(25000);
  await result;
  assert.ok(!fs.existsSync(log[0].dir));
});

test('取消搬家阻止新的连接，立即终止尚在等候的核验与登录',linux,async t=>{
  const log=mockInstallation(t,'hang');
  const dest=await destination();
  for(const start of [signal=>inspectHost(dest,signal),signal=>openDestination(dest,fingerprint,secret(),signal)]){
    const count=log.length;
    await assert.rejects(start(AbortSignal.abort()),{code:'SSH_CONNECT'});
    assert.equal(log.length,count);
    const controller=new AbortController();
    const check=assert.rejects(start(controller.signal),{code:'SSH_CONNECT'});
    await new Promise(resolve=>setImmediate(resolve));
    controller.abort();
    await check;
    assert.equal(log.length,count+1);
    assert.ok(!fs.existsSync(log.at(-1).dir));
  }
});
