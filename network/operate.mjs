import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {once} from 'node:events';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {openHub,hubServer} from './hub.mjs';
import {ownerOnly} from '../cloud/windows-private.mjs';
const dir=path.resolve(process.env.BAOYING_DATA_DIR||path.join(os.homedir(),'BaoyingNetwork'));
const port=Number(process.env.BAOYING_PORT||8790);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('请核对 BAOYING_PORT。');
const db=path.join(dir,'baoying.sqlite3'),local='http://127.0.0.1:'+port;
const command=process.argv[2]||'open',arg=process.argv[3];
let hub,server;
async function run(){
 let origin=process.env.BAOYING_ORIGIN;
 const fresh=!fs.existsSync(db),initialize=command==='init'||command==='init-db';
 const interactive=stdin.isTTY&&stdout.isTTY;
 if((command==='admin'||command==='reset-admin')&&!interactive)
   throw Error('管理员入口仅在授权的私密交互终端提供，请勿重定向。');
 if(fresh&&!initialize&&command!=='open')throw Error('未找到现有网络，请核对数据目录。');
 if(fresh){
  if(initialize)origin=arg||origin;
  else if(command==='open'&&!origin){
   const ui=createInterface({input:stdin,output:stdout});
   try{
    console.log('第一次建立柏应网络。各家工作台只用邀请接入，无需单独登录柏应。');
    origin=(await ui.question('跨电脑协作请输入 HTTPS 根地址。本机使用请直接回车。\n> ')).trim()||local;
   }finally{ui.close()}
  }
  if(!origin)throw Error('请先执行 node network/operate.mjs init https://你的域名');
  if(!fs.existsSync(dir)){fs.mkdirSync(dir,{recursive:true,mode:0o700});ownerOnly(dir,true)}
 }
 if(initialize&&!fresh)throw Error('该网络已存在。直接启动或使用 owner 生成新的管理员邀请。');
 if(origin?.startsWith('http:')&&origin!==local)throw Error('本机请使用 '+local);
 if(fresh && origin && !/^https:\/\/[^/?#]+$/.test(origin)&&origin!==local)throw Error('请输入正确的 https://域名，不含路径或结尾斜杠。');
 const bindLocal=command==='serve'&&process.env.BAOYING_BIND_LOCAL==='1';
 if(bindLocal&&(!origin?.startsWith('https:')||process.env.BAOYING_PRIVATE_ADMIN!=='1'))
   throw Error('本机转公网需要配置 HTTPS 协作域名并隔离运营入口。');
 hub=openHub(dir,{origin,bindLocal});
 const consoleUrl=hub.adminOrigin+'/admin/';
 function announce(){
   console.log('柏应 · 私有运营中台（仅管理员）');
   if(hub.adminReady())console.log(consoleUrl);
   else if(interactive)console.log('首次开通链接 30 分钟内有效。请本人设置管理员账号和密码，切勿转发。\n'+hub.issueSetup());
   else console.log('请在私密交互终端领取首次开通链接。');
 }
 if(command==='init')announce();
 if(fresh&&(command==='init'||command==='open'))console.log('首位运营方专用邀请，24 小时内有效，仅供本人粘贴到工作台。\n'+hub.invite({admin:true}));
 switch(command){
  case 'init-db':case 'init':break;
  case 'admin':announce();break;
  case 'reset-admin':{
   if(!arg)throw Error('请指定要重置的管理员账号。');
   console.log('旧密码和已有会话已停用。30 分钟内打开以下链接重设密码，请勿转发。\n'+hub.issueSetup({username:arg,reset:true}));
   break;
  }
  case 'open':case 'serve':{
   if(hub.origin.startsWith('http:')&&hub.origin!==local)throw Error('请使用初始化时的本机端口。');
   server=hubServer(hub);server.listen(port,'127.0.0.1');await once(server,'listening');
   if(command==='open')announce();
   else console.log('柏应运营中台 '+consoleUrl+'，首次使用请在私有终端执行 node network/operate.mjs admin。');
   console.log('柏应 API 已就绪  '+hub.origin+'\n监听 '+local+'\n数据 '+dir+'\n按 Ctrl+C 关闭。');
   const close=()=>{server.close(()=>{hub.close();process.exit(0)});server.closeIdleConnections()};
   process.once('SIGINT',close);process.once('SIGTERM',close);return;
  }
  case 'list':console.table(hub.list());break;
  case 'owner':case 'invite':console.log(hub.invite({admin:command==='owner'}));break;
  case 'revoke':hub.revoke(arg);console.log('已撤销此号码的设备连接');break;
  case 'recover':
   if(!hub.list().some(x=>x.code===arg&&x.revoked))throw Error('请核准身份并先撤销旧设备。');
   console.log(hub.invite({restore:arg}));break;
  case 'cancel':console.log('已取消未使用邀请 '+hub.cancelInvites());break;
  case 'backup':{
   const dest=path.join(dir,'baoying-'+new Date().toISOString().replace(/[-:.]/g,'')+'.sqlite3');
   hub.db.exec("VACUUM INTO '"+dest.replaceAll("'","''")+"'");
   if(process.platform==='win32')ownerOnly(dest);else fs.chmodSync(dest,0o600);
   console.log('数据库一致性副本已保存，请加密后异地留存。 '+dest);
   if(fs.existsSync(path.join(dir,'releases')))console.log('此副本不含版本目录及签名密钥。请另行安全备份整个 releases 目录。');
   break
  }
  default:throw Error('可用命令 init / init-db / serve / admin / reset-admin / list / invite / owner / revoke / recover / cancel / backup');
 }
 hub.close();
}
run().catch(e=>{console.error('柏应未完成操作。'+e.message);server?.close();hub?.close();process.exitCode=1});