import {personalEnv,browserEnv} from './tools/personal-env.mjs';
import {ownerOnly} from './cloud/windows-private.mjs';
import {recoverWorkspaceSwap,workspaceBridge} from './lib/workspace-swap.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
if(Number(process.versions.node.split('.')[0])<24) throw Error('需要 Node.js 24 以上版本。');
process.chdir(path.dirname(fileURLToPath(import.meta.url)));
const base=process.env.LEDGER_DATA_DIR=path.resolve(process.env.LEDGER_DATA_DIR||path.join(os.homedir(),'BaiceData'));
const port=Number(process.env.LEDGER_PORT||8787);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('请指定有效端口');
process.env.LEDGER_HOST='127.0.0.1';
process.env.LEDGER_PORT=String(port);
process.env.BAICE_STANDALONE='1';
const ownOrigin='http://127.0.0.1:'+port;
const online=process.env.BAICE_PUBLIC_ORIGIN;
if(online && (!online.startsWith('https://')||new URL(online).origin!==online))throw Error('域名格式应为 https://域名，不含路径');
const origin=online||ownOrigin;
const multi=Object.hasOwn(process.env,'BAICE_PRACTICE_STUDIO');
const mine=!online&&(!multi||process.env.BAICE_PRACTICE_STUDIO==='baice');
process.env.BAICE_PERSONAL_LOCAL=mine?'1':'0';
if(!multi){
 const personal=await personalEnv(process.cwd());
 if(mine&&personal)process.env.ARK_API_KEY=personal;
}else if(!mine)delete process.env.ARK_API_KEY;
if(process.platform==='linux'&&base==='/var/lib/biin-opc/data'&&fs.existsSync('/etc/biin-opc/transfer.hold')){
 throw Error('本机处于工作台迁移保护中。请核实唯一写入节点后由运维解除保护。');
}
const lastSwap=recoverWorkspaceSwap(base);
if(!fs.existsSync(base)){
 // A second launcher must not create an empty workspace during the rename gap.
 if(lastSwap||recoverWorkspaceSwap(base))throw Error('工作台启动状态已变更，请重新启动。');
 fs.mkdirSync(base,{recursive:true,mode:0o700});
 ownerOnly(base,true);
}
const lock=path.join(base,'.running'),key=path.join(base,'bridge.secret');
const previous=fs.lstatSync(lock,{throwIfNoEntry:false});
if(previous){
 if(!previous.isFile()||previous.nlink!==1||previous.size>32)throw Error('工作台运行锁异常。');
 const old=fs.readFileSync(lock,'utf8').trim();
 if(!/^[1-9]\d{0,9}$/.test(old))throw Error('工作台尚未完成恢复，请先核对数据目录。');
 try{process.kill(Number(old),0);throw Error('此工作区正在使用。若已启动，请打开原窗口。')}catch(e){if(e.code!=='ESRCH')throw e}
 if(fs.lstatSync(lock).ino!==previous.ino||fs.readFileSync(lock,'utf8').trim()!==old)throw Error('工作台启动状态已变更。');
 fs.unlinkSync(lock);
}
fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600,flush:true});
process.on('exit',()=>{try{if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock)}catch{}});
if(!fs.existsSync(key)){
 if(fs.existsSync(path.join(base,'data','filmledger.sqlite3')))throw Error('已有账套缺少 bridge.secret。请从完整备份还原，避免创建错误凭据。');
 fs.writeFileSync(key,crypto.randomBytes(48).toString('base64url'),{mode:0o600,flag:'wx'});
}
process.env.LEDGER_BRIDGE_TOKEN=workspaceBridge(base);
ownerOnly(key);
const {manage}=await import('./tools/workspace-manager.mjs');
await manage(base,path.dirname(fileURLToPath(import.meta.url)),lastSwap);
const link=origin+'/ledger/access/';
console.log('\n已启动工作台  '+origin+'/ledger/\n本机数据  '+base+'\n保持本窗口运行，按 Ctrl+C 安全关闭。');
const noOpen=process.argv.includes('--no-open')||online||process.platform!=='win32';
const manual=()=>console.log(link);
if(process.env.BIIN_INSTALLED_LOCAL==='1'){/* The desktop launcher opens the private setup page. */}
else if(noOpen)manual();
else{
 const child=spawn('rundll32.exe',['url.dll,FileProtocolHandler',link],{env:browserEnv(),shell:false,windowsHide:true,stdio:'ignore'});
 child.once('error',manual);child.unref();
}
if(process.env.BIIN_INSTALLED_LOCAL!=='1'&&!online)
 console.log('首次开通请在另一个私密终端运行 node tools/setup-entry.mjs（自定义端口或数据目录时请传入相同参数）。');
