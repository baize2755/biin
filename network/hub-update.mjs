export const HUB_VERSION='3.6.2';
// Also installed as a standalone verifier outside the replaceable application.
// Keep this module independent of the payload, including lib/update-format.mjs.
import {createHash,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
import {isUtf8} from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_HUB_PACKAGE=24*1024*1024;
export const HUB_FILES=Object.freeze([
  'network/control-panel.css','network/control-panel.mjs','network/control.html','network/control.mjs',
  'network/finance.mjs','network/hub.mjs','network/hub-update.mjs','network/hub-upgrade-api.mjs',
  'network/operate.mjs','network/partnerships.mjs','network/protocol.mjs','network/providers.mjs',
  'network/release-panel.css','network/release-panel.mjs','network/releases.mjs',
  'cloud/windows-private.mjs','cloud/secrets.mjs','desktop/ark-chat.mjs','desktop/vendor/openai-sdk.mjs',
  'lib/company-queries.mjs','lib/service-tiers.mjs','lib/qcc.mjs','lib/update-format.mjs',
  'lib/partnership-money.mjs'
]);

// v1: magic | uint32be manifest length | canonical JSON manifest | exact concatenated files | Ed25519
const magic=Buffer.from('BIIN-HUB-OTA-1\n'),signatureSize=64,maxManifest=32*1024;
const sha256=data=>createHash('sha256').update(data).digest('hex');
function reject(message,status=400){throw Object.assign(new Error(message),{status})}
// Kept in the pinned standalone verifier so the updater never imports a module from the live app.
export function hubOriginAliases(origin,setting=''){
  if(setting==='')return [];
  const invalid=()=>reject('旧协作入口必须是与主协作地址同域、端口不同的规范 HTTPS 根地址。');
  if(typeof setting!=='string'||setting.length>2200)invalid();
  const primary=new URL(origin),aliases=setting.split(',');
  if(aliases.length>8||new Set(aliases).size!==aliases.length||primary.protocol!=='https:'||
    !primary.hostname.includes('.')||primary.hostname.length>253||/^[0-9.]+$|\.(?:localhost|local|internal)$/.test(primary.hostname)||
    primary.hostname.split('.').some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))invalid();
  for(const alias of aliases){
    let url;
    try{url=new URL(alias)}catch{invalid()}
    const port=Number(url.port||443);
    if(url.origin!==alias||url.protocol!=='https:'||url.hostname!==primary.hostname||
       url.port===primary.port||(port!==443&&port<1024)||[8787,8790].includes(port))invalid();
  }
  return aliases;
}
function parts(value){
  if(typeof value!=='string'||!/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/.test(value))
    reject('中台版本应为三段数字。');
  return value.split('.').map(Number);
}
export function compareHubVersions(a,b){
  const x=parts(a),y=parts(b);
  return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];
}
function sourceVersion(files){
  const source=files.find(f=>f.path==='network/hub-update.mjs').bytes.toString('utf8');
  const lines=[...source.matchAll(/^export const HUB_VERSION='([0-9.]+)';\r?$/gm)];
  if(lines.length!==1)reject('无法唯一确定中台程序版本。');
  parts(lines[0][1]);
  return lines[0][1];
}
function manifest(version,notes,files){
  if(typeof notes!=='string'||!notes.trim()||notes.length>850||/[\x00-\x09\x0b-\x1f\x7f]/.test(notes))
    reject('请填写中台升级说明，限 850 字。');
  return Buffer.from(JSON.stringify({platform:'biin-hub',version,notes,files:files.map(({path,bytes})=>{
    if(!bytes.length||!isUtf8(bytes)||bytes.includes(0)||/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(bytes.toString('utf8')))
      reject('中台包只能包含有效的程序文件。');
    return {path,size:bytes.length,sha256:sha256(bytes)};
  })}));
}
function publicKey(value){
  try{
    if(!/^-----BEGIN PUBLIC KEY-----\r?\n/.test(String(value)))throw Error();
    const key=createPublicKey(value);
    if(key.asymmetricKeyType!=='ed25519')throw Error();
    return key;
  }catch{reject('中台升级公钥未配置或格式错误，请核实首次安装。',403)}
}

export function verifyHubPackage(bytes,publicKeyPem,currentVersion){
  const begin=magic.length+4;
  if(!Buffer.isBuffer(bytes)||bytes.length<=begin+signatureSize||bytes.length>MAX_HUB_PACKAGE||
     !bytes.subarray(0,magic.length).equals(magic))reject('请上传不超过 24 MiB 的中台专用 .biinhub 升级包。');
  const body=bytes.subarray(0,-signatureSize);
  if(!verify(null,body,publicKey(publicKeyPem),bytes.subarray(-signatureSize)))
    reject('中台升级包签名不匹配或文件已损坏。',403);
  const length=body.readUInt32BE(magic.length);
  if(length>maxManifest||begin+length>=body.length)reject('中台升级包清单长度错误。');
  const raw=body.subarray(begin,begin+length);
  let header;
  try{header=JSON.parse(raw.toString('utf8'))}catch{reject('无法读取中台升级包清单。')}
  if(header?.platform!=='biin-hub'||!Array.isArray(header.files)||header.files.length!==HUB_FILES.length)
    reject('中台升级包平台或文件清单不符。');
  const {version,notes}=header;
  if(compareHubVersions(version,currentVersion)<=0)reject('仅可升级至更高的中台版本。',409);
  let offset=begin+length;
  const files=HUB_FILES.map((path,i)=>{
    const row=header.files[i];
    if(row?.path!==path||!Number.isSafeInteger(row.size)||row.size<=0||row.size>body.length-offset)
      reject('中台升级包文件路径或大小异常。');
    const bytes=body.subarray(offset,offset+row.size);
    offset+=row.size;
    return {path,bytes};
  });
  // Rebuild exactly, rejecting duplicate/extra fields, reordered names and wrong per-file digests.
  if(offset!==body.length||!manifest(version,notes,files).equals(raw))reject('中台升级包内容与清单不一致。');
  if(sourceVersion(files)!==version)reject('中台包内程序版本与声明不一致。');
  return {version,notes,files,sha256:sha256(bytes)};
}

export function buildHubPackage(root,privateKeyPem,notes){
  const base=fs.realpathSync(root);
  let remaining=MAX_HUB_PACKAGE-magic.length-4-signatureSize;
  const files=HUB_FILES.map(name=>{
    const file=path.join(base,name);
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.nlink!==1||fs.realpathSync(file)!==file||stat.size>remaining)
      reject('中台源文件类型或大小异常：'+name);
    const bytes=fs.readFileSync(file);
    remaining-=bytes.length;
    return {path:name,bytes};
  });
  const version=sourceVersion(files);
  const header=manifest(version,notes,files);
  if(header.length>maxManifest||header.length>remaining)reject('中台升级包过大。');
  const size=Buffer.alloc(4);
  size.writeUInt32BE(header.length);
  const body=Buffer.concat([magic,size,header,...files.map(f=>f.bytes)]);
  const key=createPrivateKey(privateKeyPem);
  if(key.asymmetricKeyType!=='ed25519')reject('请使用中台专用 Ed25519 私钥。');
  const bytes=Buffer.concat([body,sign(null,body,key)]);
  verifyHubPackage(bytes,createPublicKey(key).export({format:'pem',type:'spki'}),'0.0.0');
  return bytes;
}
