import {createHash,createPublicKey,sign,verify} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import path from 'node:path';
import fs from 'node:fs';
// 'workspace' and the three mobile channels are the original v1 wire format.
// A desktop installer is never accepted by the OTA switcher.
export const platforms={
 workspace:{name:'工作台服务 · 云端和本地 OTA',group:'ota',types:['bup']},
 'windows-cloud':{name:'工作台云端版 · Windows',group:'cloud',types:['exe','msi','zip']},
 'macos-cloud':{name:'工作台云端版 · macOS',group:'cloud',types:['pkg','dmg','zip']},
 'windows-local':{name:'工作台纯本地版 · Windows',group:'local',types:['exe','msi','zip']},
 'macos-local':{name:'工作台纯本地版 · macOS',group:'local',types:['pkg','dmg','zip']},
 harmony:{name:'鸿蒙',group:'mobile',types:['hap','app']},
 android:{name:'Android',group:'mobile',types:['apk']},
 ios:{name:'iOS',group:'mobile',types:['ipa']},
 'windows-hub':{name:'柏应管理端 · Windows',group:'hub',types:['exe','msi','zip']},
 'macos-hub':{name:'柏应管理端 · macOS',group:'hub',types:['pkg','dmg','zip']}
};
export const labels=Object.fromEntries(Object.entries(platforms).map(([id,p])=>[id,p.name]));
export const hubOnly=platform=>Object.hasOwn(platforms,platform)&&platforms[platform].group==='hub';
export const maxPackage=48*1024*1024;
export const reject=(message,status=400)=>{throw Object.assign(Error(message),{status})};
export const digest=b=>createHash('sha256').update(b).digest('hex');
export const goodVersion=s=>typeof s==='string'&&/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/.test(s);
export const harmonyStoreUrl=value=>typeof value==='string'&&/^https:\/\/appgallery\.huawei\.com\/(?:#\/)?app\/C\d{5,20}\/?$/.test(value);
export function compare(a,b){
 if(!goodVersion(a)||!goodVersion(b))reject('版本号应为三段数字。');
 const x=a.split('.').map(Number),y=b.split('.').map(Number);
 return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];
}
export const fingerprint=pub=>digest(Buffer.from(pub,'base64url')).toUpperCase();
export const toSign=m=>Buffer.from(JSON.stringify(['baoying-release-1',m.origin,m.id,m.platform,m.version,m.notes,m.at,m.name,m.size,m.sha256,m.url||'']));
export function signRecord(data,key){return {...data,signature:sign(null,toSign(data),key).toString('base64url')}}
export function validateRecord(m,pub,origin){
 try{
  if(!m||m.origin!==origin||!Object.hasOwn(labels,m.platform)||!goodVersion(m.version)||!/^[-a-f0-9]{36}$/.test(m.id)||!Number.isSafeInteger(m.size)||m.size<0||m.size>512*1024*1024||!/^([a-f0-9]{64})$/.test(m.sha256)||typeof m.name!=='string'||!/^[^/\\:"*?<>|\x00-\x1f]{1,145}$/.test(m.name))throw Error();
  if(m.url){
   const u=new URL(m.url);
   if(m.size!==0||m.platform==='workspace'||u.protocol!=='https:'||u.username||u.password||u.href.length>1800)throw Error();
   if(platforms[m.platform].group==='mobile'&&digest(m.url)!==m.sha256)throw Error();
  }else if(!m.size||!platforms[m.platform].types.includes(m.name.split('.').pop().toLowerCase()))throw Error();
  const key=createPublicKey({key:Buffer.from(pub,'base64url'),type:'spki',format:'der'});
  if(key.asymmetricKeyType!=='ed25519'||!verify(null,toSign(m),key,Buffer.from(m.signature,'base64url')))throw Error();
  return m;
 }catch{reject('发布信息签名不正确，已停止。',403)}
}
const needed=['cloud/server.mjs','cloud/public/app.js','cloud/public/bridge.js','cloud/public/style.css','cloud/public/index.html','lib/ledger.mjs','desktop/store.mjs','desktop/schema.sql','desktop/data-route.mjs','network/protocol.mjs','cloud/updates.mjs'];
export function programFile(p){
 return typeof p==='string'&&p.length<215&&/^(cloud\/[a-zA-Z0-9_-]+\.mjs|cloud\/public\/.+|lib\/.+|network\/[A-Za-z0-9_-]+\.mjs|desktop\/(?:[a-zA-Z0-9_-]+\.mjs|schema\.sql|vendor\/.+))$/.test(p)
 &&p.split('/').every(part=>/^[\w-][\w.-]*$/.test(part)&&!part.endsWith('.')&&!/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(part))
 &&!/(?:\.env|\.bin|\.sqlite3?|\.bak|\.pem|\.key|\.log|\.exe|\.dll|\.cmd|\.ps1|\.node|\.sh)$/i.test(p);
}
export function readBundle(bytes,version){
 if(!goodVersion(version)||!bytes.length||bytes.length>maxPackage)reject('升级包大小或版本不符合要求。');
 let bundle;
 try{bundle=JSON.parse(gunzipSync(bytes,{maxOutputLength:136*1024*1024}).toString('utf8'))}catch{reject('无法读取升级包，请使用工作台构建工具生成 .bup。')}
 if(bundle?.format!=='baice-program-1'||bundle.version!==version||!Array.isArray(bundle.files)||bundle.files.length>1300)reject('升级包格式与版本不符。');
 let total=0;const files=new Map(),seen=new Set();
 for(const row of bundle.files){
  if(!row||!programFile(row.path)||seen.has(row.path.toLowerCase())||typeof row.base64!=='string')reject('升级包包含不允许的路径。');
  const buf=Buffer.from(row.base64,'base64');total+=buf.length;
  if(total>96*1024*1024||digest(buf)!==row.hash)reject('升级包文件校验失败。');
  seen.add(row.path.toLowerCase());files.set(row.path,buf);
 }
 if(needed.some(p=>!files.has(p))||files.get('lib/ledger.mjs').toString().match(/export const VERSION\s*=\s*['"]([\d.]+)['"]/)?.[1]!==version)reject('缺少工作台核心文件，或程序版本不同。');
 return files;
}
export function packProgram(root,version){
 const files=[];
 for(const part of ['cloud','desktop','network','lib']){
  for(const e of fs.readdirSync(path.join(root,part),{recursive:true,withFileTypes:true})){
   const file=path.join(e.parentPath,e.name);
   const p=path.relative(root,file).split(path.sep).join('/');
   if(e.isFile()&&programFile(p)){
    const b=fs.readFileSync(file);files.push({path:p,hash:digest(b),base64:b.toString('base64')});
   }
  }
 }
 files.sort((a,b)=>a.path.localeCompare(b.path));
 const bytes=gzipSync(JSON.stringify({format:'baice-program-1',version,files}),{level:7});
 readBundle(bytes,version);return bytes;
}
