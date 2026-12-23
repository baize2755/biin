// Read-only diagnostic for a standard biin-net installation. Never evaluate the EnvironmentFile.
import fs from 'node:fs';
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
 return {signed,admin};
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
 const {signed,admin}=config(dir);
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
 return (admin?'工作室接入地址、管理地址及本机服务':'工作室接入地址及本机服务')+'检查通过，已确认指向同一中台。';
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
