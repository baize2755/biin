// Read-only diagnostic for a standard biin-net installation. Never evaluate the EnvironmentFile.
import fs from 'node:fs';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {hubOriginAliases} from '../../network/hub-update.mjs';
import {signedBytes} from '../../network/protocol.mjs';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import {BlockList} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {endpoint,adminEndpoint,checkTLS} from './preflight.mjs';

const local='http://127.0.0.1:8790';
const data='/var/lib/biin-net/data';
const needDomain='未找到可用于工作室接入的公网 HTTPS 域名。请核实协作服务地址，不要使用本机地址或管理网址代替。';
class Diagnosis extends Error{
 constructor(message,code=1){super(message);this.code=code}
}
function check(ok,message){if(!ok)throw new Diagnosis(message)}
function config(dir){
 const read=name=>fs.readFileSync(dir+'/'+name,'utf8').trim();
 let signed,admin;
 try{
  const value=read('origin');
  signed=endpoint(value);
  check(signed.kind==='domain'&&signed.origin===value&&!/[.](localhost|local|internal)$/.test(signed.host),needDomain);
 }catch{throw new Diagnosis(needDomain)}
 try{
  if(fs.lstatSync(dir+'/admin-origin',{throwIfNoEntry:false})){
   const value=read('admin-origin');
   admin=adminEndpoint(signed.origin,value);
   check(admin.origin===value,'管理地址格式错误。');
  }
 }catch{throw new Diagnosis('管理域名配置异常。请核实两个域名不同且 HTTPS 端口相同。')}
 const common=new Map(),error='运行配置与标准中台地址、端口或数据目录不一致，请核对 common、origin 与 admin-origin。';
 for(const line of read('common').split(/\r?\n/)){
  if(!line.trim()||line.trimStart().startsWith('#'))continue;
  const row=/^([A-Z_][A-Z_0-9]*)=(.*)$/.exec(line);
  check(row&&!common.has(row[1]),error);
  common.set(row[1],row[2]);
 }
 check(common.get('BAOYING_ORIGIN')===signed.origin&&common.get('BAOYING_ADMIN_ORIGIN')===admin?.origin&&
  common.get('BAOYING_DATA_DIR')===data&&common.get('BAOYING_PORT')==='8790'&&common.get('BAOYING_PRIVATE_ADMIN')==='1'&&
  common.get('BIIN_TLS_ROLE')==='hub'&&common.get('BIIN_UPSTREAM_PORT')==='8790',error);
 try{
  for(const site of admin?[signed,admin]:[signed])checkTLS(site,dir+'/tls.crt',dir+'/tls.key');
 }catch{throw new Diagnosis('证书预检未通过。请核实域名、证书有效期和配套私钥。')}
 let aliases;
 try{aliases=hubOriginAliases(signed.origin,common.get('BIIN_PUBLIC_ORIGIN_ALIASES'))}
 catch{throw new Diagnosis('旧协作入口配置有误。请核对 BIIN_PUBLIC_ORIGIN_ALIASES，仅保留同域其他端口的 HTTPS 根地址。')}
 return {signed,admin,aliases};
}
function database(file,signed){
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  const values=new Map(db.prepare("SELECT key,value FROM config WHERE key IN ('origin','public_origin')").all().map(r=>[r.key,r.value]));
  const original=values.get('origin');
  if(original===local&&!values.has('public_origin'))
   throw new Diagnosis('配置和证书预检通过，但数据库仍只绑定本机。先备份并核实公网协作地址，确认后仅在首次绑定时显式设置 BAOYING_BIND_LOCAL=1。完成后移除该设置并重新检查。',2);
  check(original&&(values.has('public_origin')?values.get('public_origin'):original)===signed.origin,
   '数据库绑定的协作地址与公网配置不一致。请检查部署目录，勿直接修改数据库。');
 }finally{db.close()}
}

// Match the workbench's public address selection and connect to that result without a second lookup.
const reserved=new BlockList();
for(const subnet of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12',
 '192.0.0.0/24','192.0.2.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']){
 const [ip,bits]=subnet.split('/');reserved.addSubnet(ip,+bits);
}
function publicLookup(host,options,done){
 dns.lookup(host,{all:true},(err,rows)=>{
  const result=rows?.find(({address,family})=>family===4?!reserved.check(address):
   /^[23][0-9a-f]{3}:/i.test(address)&&!/^(2001:0*:|2001:db8:|2002:)/i.test(address));
  if(err||!result)return done(new Error('无公网解析'));
  if(options.all)done(null,[result]);else done(null,result.address,result.family);
 });
}
// A throwaway, unregistered key reaches the member check without consuming an invitation.
// An incorrect origin must fail earlier. No signed body or response details are logged.
async function checkSignature(origin,identity,expected,label,op='state'){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const body={publicKey:publicKey.export({format:'der',type:'spki'}).toString('base64url'),
  nonce:randomBytes(20).toString('hex'),time:Date.now(),data:op==='providers'?{action:'grants'}:{}};
 body.signature=sign(null,signedBytes(identity,op,body),privateKey).toString('base64url');
 try{
  await new Promise((resolve,reject)=>{
   const request=https.request(new URL('/v1/'+op,origin),{
    method:'POST',agent:false,rejectUnauthorized:true,lookup:publicLookup,minVersion:'TLSv1.2',
    signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json','cache-control':'no-store'}
   },res=>{
    if(res.statusCode!==401){res.destroy();return reject()}
    let text='';
    res.setEncoding('utf8');
    res.on('error',reject);
    res.on('data',s=>{text+=s;if(text.length>2048){res.destroy();reject()}});
    res.on('end',()=>{
     try{if(JSON.parse(text)?.error===expected)return resolve()}catch{}
     reject();
    });
   });
   request.on('error',reject);
   request.end(JSON.stringify(body));
  });
 }catch{throw new Diagnosis(label+'验签检查未通过，请核对旧入口白名单、本机代理、Host、HTTPS 转发头和时钟。')}
}
async function probe(origin,route,status,label){
 const post=route==='/v1/join',secure=origin!==local;
 const options={agent:false,signal:AbortSignal.timeout(10000),method:post?'POST':'GET',headers:{'cache-control':'no-store'}};
 if(secure)Object.assign(options,{rejectUnauthorized:true,lookup:publicLookup,minVersion:'TLSv1.2'});
 if(post)options.headers['content-type']='application/json';
 let result;
 try{
  result=await new Promise((resolve,reject)=>{
   const req=(secure?https:http).request(new URL(route,origin),options,res=>{
    resolve({status:res.statusCode,instance:res.headers['x-biin-instance']});
    res.destroy();
   });
   req.on('error',reject);
   req.end(post?'{}':undefined);
  });
 }catch{throw new Diagnosis(label+(secure?'连接失败，请核对公网解析、证书信任链及代理配置。':'连接失败，请检查中台服务。'))}
 check(result.status===status,label+'返回状态异常，请检查路由、访问控制与重定向。');
 check(typeof result.instance==='string'&&/^[a-f0-9]{24}$/.test(result.instance),label+'缺少有效实例标识，请确认已升级并保留响应头。');
 return result.instance;
}
export async function checkHubInvites({dir='/etc/biin-net/current',file=data+'/baoying.sqlite3',configOnly=false}={}){
 const {signed,admin,aliases}=config(dir);
 // SQLite can create WAL sidecars even in read-only mode. A root diagnostic
 // must leave them accessible to the service, including after a clean stop.
 const drop=file===data+'/baoying.sqlite3'&&process.geteuid?.()===0;
 if(drop){
  const db=fs.lstatSync(file);
  check(db.isFile()&&db.uid!==0&&fs.realpathSync(file)===file,'中台数据库路径或权限异常。');
  process.seteuid('biin-net');
 }
 try{database(file,signed)}finally{if(drop)process.seteuid(0)}
 if(configOnly)return '中台配置、证书预检和数据库绑定一致。尚未检查在线服务。';
 const instance=await probe(local,'/health',200,'本机服务');
 const join=await probe(signed.origin,'/v1/join',401,'工作室接入地址');
 const control=admin&&await probe(admin.origin,'/admin/session',200,'管理地址');
 check(instance===join&&(!admin||control===instance),'访问到了不同中台实例，请核对域名解析和反向代理，暂勿发送邀请。');
 const unregistered='请先接入柏应工作台。';
 await checkSignature(signed.origin,signed.origin,unregistered,'主协作入口的企业服务 /v1/providers ','providers');
 if(aliases.length){
  const member='工作台授权已失效，请联系网络运营方恢复号码。',mismatch='工作台签名校验未通过。';
  await checkSignature(signed.origin,signed.origin,member,'主协作入口');
  for(const alias of aliases){
   const old=await probe(alias,'/v1/join',401,'旧协作入口');
   const health=await probe(alias,'/health',200,'旧协作入口健康地址');
   check(old===instance&&health===instance,'旧协作入口指向不同中台，请核对代理链路。');
   await checkSignature(alias,alias,member,'旧协作入口');
   await checkSignature(alias,alias,unregistered,'旧协作入口的企业服务 /v1/providers ','providers');
   await checkSignature(alias,signed.origin,mismatch,'旧协作入口跨端口');
   await checkSignature(signed.origin,alias,mismatch,'主协作入口跨端口');
  }
 }
 return (aliases.length?'新旧协作入口验签隔离通过。':'')+'企业服务路由已到达成员鉴权，未查询实际授权。'+(admin?'工作室接入地址、管理地址及本机服务':'工作室接入地址及本机服务')+'检查通过，已确认指向同一中台。';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=process.argv.slice(2);
  check(!args.length||args.length===1&&args[0]==='--config-only','仅支持无参数检查或 --config-only。');
  console.log(await checkHubInvites({configOnly:!!args.length}));
 }catch(e){
  console.error(e instanceof Diagnosis?e.message:'无法读取中台配置或数据库，请检查标准安装路径、权限及数据库状态。');
  process.exitCode=e instanceof Diagnosis?e.code:1;
 }
}
