import {Resolver} from 'node:dns/promises';
import {BlockList,createServer,isIPv4} from 'node:net';
import {domainToASCII} from 'node:url';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import childProcess from 'node:child_process';

const messages={
  SSH_DESTINATION:'请核对新服务器域名、登录账号和 SSH 端口。',
  SSH_DNS:'新域名须直接指向一台不同于旧站的公网 IPv4 服务器，不能有多个地址或 IPv6 记录。',
  SSH_CONNECT:'无法连接新服务器，请检查 SSH 服务、端口和网络。',
  SSH_IDENTITY:'未能核实新服务器的 ED25519 主机指纹，已停止连接。',
  SSH_LOGIN:'未能验证服务器账号，请核对账号、密码和登录权限。'
};
const failure=code=>Object.assign(Error(messages[code]),{code});
const resolved=new WeakSet();
const special=new BlockList();
for(const [address,prefix] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['168.63.129.16',32],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],
  ['192.0.2.0',24],['192.31.196.0',24],['192.52.193.0',24],['192.88.99.0',24],
  ['192.168.0.0',16],['192.175.48.0',24],['198.18.0.0',15],['198.51.100.0',24],
  ['203.0.113.0',24],['224.0.0.0',3]
])special.addSubnet(address,prefix);

function domainName(value){
  if(typeof value!=='string'||value.length>253||!/^[a-zA-Z0-9.-]+$/.test(value))return false;
  const name=value.toLowerCase(),labels=name.split('.');
  return labels.length>=2&&domainToASCII(name)===name&&
    labels.every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))&&
    /^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(labels.at(-1))&&
    !/\.(?:internal|local|localdomain|localhost|home|lan|arpa|test|invalid|example|onion)$/.test(name);
}

// Resolve absolute names just once. Nothing supplied by the browser can
// substitute an address or SSH option between validation and the connection.
export async function resolveDestination(input,sourceOrigin,resolver=new Resolver({timeout:3000,tries:1})){
  const {domain,username,port=22}=input??{};
  let source;
  try{source=new URL(sourceOrigin)}catch{throw failure('SSH_DESTINATION')}
  const old=source.hostname.replace(/\.$/,'');
  if(source.protocol!=='https:'||source.username||source.password||(!isIPv4(old)&&!domainName(old))||
    !domainName(domain)||domain.toLowerCase()===old||typeof username!=='string'||!/^[a-z_][a-z0-9_-]{0,31}$/.test(username)||
    !['number','string'].includes(typeof port)||!/^[1-9]\d{0,4}$/.test(port)||
    (Number(port)!==22&&Number(port)<1024)||Number(port)>65535)throw failure('SSH_DESTINATION');
  const name=domain.toLowerCase();
  try{
    const [addresses,ipv6,previous]=await Promise.all([
      resolver.resolve4(name+'.'),
      resolver.resolve6(name+'.').catch(error=>{if(error.code==='ENODATA')return [];throw error}),
      isIPv4(old)?[old]:resolver.resolve4(old+'.')
    ]);
    const [ip]=addresses;
    if(addresses.length!==1||ipv6.length||!isIPv4(ip)||special.check(ip)||!previous.length||previous.includes(ip)||
      Object.values(os.networkInterfaces()).flat().some(item=>item.address===ip))throw failure('SSH_DNS');
    const destination=Object.freeze({domain:name,ip,port:Number(port),username});
    resolved.add(destination);
    return destination;
  }catch{throw failure('SSH_DNS')}
}

const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";
const askpass=path.join(import.meta.dirname,'move-askpass.mjs');
const target=path.join(import.meta.dirname,'move-target.sh');
function installed(file,directory=false){
  const stat=fs.lstatSync(file);
  if(stat.uid!==0||stat.mode&0o022||!(directory?stat.isDirectory():stat.isFile()))throw failure('SSH_CONNECT');
}
function sshArgs({ip,port,username},login){
  const args=['-4','-F','/dev/null','-T','-a','-x','-S','none',
    '-oClearAllForwardings=yes','-oIdentityAgent=none','-oPubkeyAuthentication=no',
    '-oKbdInteractiveAuthentication=no','-oHostbasedAuthentication=no','-oGSSAPIAuthentication=no',
    '-oPreferredAuthentications=password','-oPasswordAuthentication='+(login?'yes':'no'),
    '-oNumberOfPasswordPrompts=1','-oHostKeyAlgorithms=ssh-ed25519','-oFingerprintHash=sha256',
    '-oStrictHostKeyChecking=ask','-oUpdateHostKeys=no','-oVerifyHostKeyDNS=no',
    '-oUserKnownHostsFile=/dev/null','-oGlobalKnownHostsFile=/dev/null',
    '-oConnectionAttempts=1','-oConnectTimeout=12','-oServerAliveInterval=15','-oServerAliveCountMax=2',
    '-p',String(port),'-l',username];
  if(!login)return [...args,'-N','--',ip];
  installed(target);
  const script=fs.readFileSync(target,'utf8');
  const elevate=username==='root'?'':'/usr/bin/sudo -n -- ';
  return [...args,'--',ip,'exec '+elevate+'/bin/bash --noprofile --norc -c '+quote(script)];
}

// /dev/null for both host files forces an independent prompt on every
// connection. Reply with the exact fingerprint so OpenSSH also verifies it.
const fingerprintPattern=/^SHA256:[A-Za-z0-9+/]{43}$/;
function hostFingerprint(prompt,{ip,port}){
  const host=port===22?ip:'['+ip+']:'+port;
  const lines=prompt.trimEnd().split('\n');
  if(!lines[0].startsWith("The authenticity of host '"+host+" ")||
    lines.at(-1)!=='Are you sure you want to continue connecting (yes/no/[fingerprint])?')return;
  return /^ED25519 key fingerprint is (SHA256:[A-Za-z0-9+/]{43})\.$/.exec(lines[1])?.[1];
}

function connect(destination,fingerprint,secret,signal){
  const login=!!secret;
  return new Promise((resolve,reject)=>{
    let dir,listener,ssh,verified=false;
    const cancel=()=>abort('SSH_CONNECT');
    const timer=setTimeout(cancel,25000);
    const clients=new Set();
    function cleanup(){
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      secret?.fill(0);
      secret=null;
      if(listener?.listening)listener.close();
      for(const socket of clients)socket.destroy();
      // The wrapper only names the installed executable and helper. Cleanup
      // errors must never crash the workspace or affect a completed transfer.
      if(dir)try{fs.rmSync(dir,{recursive:true,force:true})}catch{}
      dir=null;
    }
    function stop(){
      if(ssh&&!ssh.killed&&ssh.exitCode===null&&ssh.signalCode===null)ssh.kill('SIGKILL');
      cleanup();
    }
    function abort(code){
      stop();
      reject(failure(code));
    }
    function answer(socket,prompt){
      if(!dir)return;
      if(!verified){
        const actual=hostFingerprint(prompt,destination);
        if(!actual||(login&&actual!==fingerprint))return abort('SSH_IDENTITY');
        if(!login){
          // Never accept the host or advance to authentication on inspection.
          stop();
          return resolve(actual);
        }
        verified=true;
        socket.end(fingerprint);
        return;
      }
      if(!secret||prompt!==destination.username+'@'+destination.ip+"'s password: ")return abort('SSH_LOGIN');
      // Stop accepting clients before sending the password. Forget it as
      // soon as the bytes have been handed off to the local helper.
      listener.close();
      const bytes=secret;
      secret=null;
      socket.end(bytes,()=>{
        bytes.fill(0);
        cleanup();
        resolve({stdin:ssh.stdin,stdout:ssh.stdout,stop});
      });
    }
    function prompt(socket){
      clients.add(socket);
      socket.on('close',()=>clients.delete(socket));
      socket.on('error',()=>abort('SSH_CONNECT'));
      let message='';
      socket.setEncoding('utf8');
      socket.on('data',chunk=>{
        message+=chunk;
        if(message.length>4096)abort('SSH_IDENTITY');
      });
      socket.on('end',()=>answer(socket,message));
    }
    try{
      if(!resolved.has(destination))return abort('SSH_DESTINATION');
      if(signal?.aborted)return cancel();
      signal?.addEventListener('abort',cancel,{once:true});
      installed(import.meta.dirname,true);
      installed(askpass);
      const args=sshArgs(destination,login);
      dir=fs.mkdtempSync('/tmp/biin-move-');
      const helper=dir+'/ask';
      fs.writeFileSync(helper,'#!/bin/sh\nexec '+quote(process.execPath)+' '+quote(askpass)+' "$@"\n',{mode:0o700,flag:'wx'});
      const env={PATH:'/usr/bin:/bin',LC_ALL:'C',DISPLAY:':0',SSH_ASKPASS:helper,SSH_ASKPASS_REQUIRE:'force'};
      listener=createServer({allowHalfOpen:true},prompt);
      listener.on('error',()=>abort('SSH_CONNECT'));
      listener.listen(helper+'.sock',()=>{
        if(!dir)return;
        try{
          fs.chmodSync(helper+'.sock',0o600);
          ssh=childProcess.spawn('/usr/bin/ssh',args,{env,stdio:['pipe','pipe','ignore']});
          ssh.stdin.on('error',()=>{});
          ssh.stdout.on('error',()=>{});
          ssh.once('error',()=>abort('SSH_CONNECT'));
          ssh.once('exit',()=>{if(dir)abort(verified?'SSH_LOGIN':'SSH_CONNECT')});
        }catch{abort('SSH_CONNECT')}
      });
    }catch{abort('SSH_CONNECT')}
  });
}

export async function inspectHost(destination,signal){
  return connect(destination,undefined,undefined,signal);
}

export async function openDestination(destination,fingerprint,password,signal){
  if(typeof fingerprint!=='string'||!fingerprintPattern.test(fingerprint))throw failure('SSH_IDENTITY');
  if((typeof password!=='string'&&!Buffer.isBuffer(password))||!password.length||Buffer.byteLength(password)>512||
    password.includes('\r')||password.includes('\n')||password.includes('\0'))throw failure('SSH_LOGIN');
  return connect(destination,fingerprint,Buffer.from(password),signal);
}
