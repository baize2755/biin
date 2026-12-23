// Run offline from a reviewed source checkout. Never put the signing key on the hub.
import {createHash,generateKeyPairSync,createPrivateKey} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ownerOnly} from '../cloud/windows-private.mjs';
import {buildHubPackage,verifyHubPackage,MAX_HUB_PACKAGE} from '../network/hub-update.mjs';

const root=fs.realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const digest=b=>createHash('sha256').update(b).digest('hex');
function check(ok,reason){if(!ok)throw Object.assign(Error(reason),{status:400})}
function offlineLocation(filename){
  const parent=fs.realpathSync(path.dirname(path.resolve(filename)));
  for(let dir=parent;;dir=path.dirname(dir)){
    check(dir!==root&&!fs.existsSync(path.join(dir,'.git')),'请将中台签名私钥存放在代码仓库之外。');
    if(path.dirname(dir)===dir)break;
  }
  return path.join(parent,path.basename(path.resolve(filename)));
}
function keygen(destination){
  const dir=offlineLocation(destination);
  fs.mkdirSync(dir,{mode:0o700});
  ownerOnly(dir,true);
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const publicPem=publicKey.export({type:'spki',format:'pem'});
  const priv=path.join(dir,'hub-update-private.pem');
  fs.writeFileSync(priv,privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o600,flush:true});
  ownerOnly(priv);
  fs.writeFileSync(path.join(dir,'hub-update-public.pem'),publicPem,{flag:'wx',mode:0o644,flush:true});
  console.log('已生成专用密钥。仅向中台提供 hub-update-public.pem，私钥请离线加密备份。');
  console.log('公钥 PEM 文件 SHA-256',digest(publicPem));
}
function readFile(file,limit,privateFile=false){
  const stat=fs.lstatSync(file);
  check(stat.isFile()&&stat.size>0&&stat.size<=limit,'输入文件类型或大小异常。');
  if(privateFile){
    check(stat.nlink===1&&path.basename(file)!=='release-signing.pem','请使用中台自助升级专用私钥。');
    check(process.platform==='win32'||(stat.mode&0o077)===0,'仅允许私钥所有者访问文件，请先收紧私钥文件权限。');
  }
  return fs.readFileSync(file);
}
function run(command,...args){
  if(command==='keygen'&&args.length===1)return keygen(args[0]);
  if(command==='build'&&[3,4].includes(args.length)){
    const [privateFile,output,notes]=args;
    check(output.endsWith('.biinhub'),'中台升级包须使用 .biinhub 后缀。');
    let key=readFile(offlineLocation(privateFile),4096,true);
    if(args.length===4){
      const passphrase=readFile(offlineLocation(args[3]),4096,true).toString('utf8').trim();
      check(key.toString('utf8').startsWith('-----BEGIN ENCRYPTED PRIVATE KEY-----')&&passphrase,'请核对加密签名文件和口令文件。');
      key=createPrivateKey({key,passphrase}).export({format:'pem',type:'pkcs8'});
    }
    const bytes=buildHubPackage(root,key,notes.replace(/\r\n/g,'\n').trim());
    fs.writeFileSync(output,bytes,{flag:'wx',mode:0o600,flush:true});
    console.log(path.basename(output),bytes.length,'SHA-256',digest(bytes));
    return;
  }
  if(command==='verify'&&args.length===3){
    const [publicFile,input,currentVersion]=args;
    const pack=verifyHubPackage(readFile(input,MAX_HUB_PACKAGE),readFile(publicFile,4096),currentVersion);
    console.log('验签通过',pack.version,pack.files.length,'SHA-256',pack.sha256);
    return;
  }
  check(false,'用法：node tools/build-hub-update.mjs keygen 新目录 | build 专用私钥 文件.biinhub "更新说明" [口令文件路径] | verify 专用公钥 文件.biinhub 当前版本');
}
try{run(...process.argv.slice(2))}
catch(e){
  console.error(e.status?e.message:e.code==='EEXIST'?'目标已存在，已停止以避免覆盖。':'操作失败，请核对输入文件、专用密钥、输出目录及权限。');
  process.exitCode=1;
}
