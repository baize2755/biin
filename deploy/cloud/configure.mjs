// Legacy 3.4.3 only. Do not run on 3.5.0, which already includes HTTPS support.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const dir=process.argv[2];
function patch(name,hash,ops){
 const f=path.join(dir,name);
 let s=fs.readFileSync(f,'utf8');
 if(createHash('sha256').update(s).digest('hex')!==hash)throw Error('Expected exact 3.4.3 source: '+name);
 for(const [a,b] of ops){if(!s.includes(a))throw Error('Cannot patch '+name);s=s.replace(a,b)}
 fs.writeFileSync(f,s,{encoding:'utf8'});
}
patch('cloud/server.mjs','203064666ca265c88f090c1e1d6fed15b568ac0aec7d2a57350625e82e75d1db',[
 ['const requestContext={ip:req.socket.remoteAddress||\'unknown\'};',`const direct=req.socket.remoteAddress;
  const fromGateway=direct==='127.0.0.1'&&process.env.BAICE_PUBLIC_ORIGIN&&forwardedProtocol(req)==='https';
  const requestContext={ip:fromGateway&&isIP(req.headers['x-real-ip']||'')?req.headers['x-real-ip']:direct||'unknown'};`],
 ['async function route(req,res){',"import {isIP} from 'node:net';\nasync function route(req,res){"],
 ["if(req.headers.host!==host)throw fail('请使用配置的工作台地址',403);",`const localManagement=req.socket.remoteAddress==='127.0.0.1'&&req.headers.host==='127.0.0.1:'+process.env.LEDGER_PORT;
  if(req.headers.host!==host&&!localManagement)throw fail('请使用配置的工作台地址',403);
  if(localManagement)delete req.headers['x-forwarded-proto'];`]
]);
patch('cloud/public/access.html','26decce4591a8c74bbade62e7c56235d8e803b4ed8683fcdbdbbaadf0ddeafdc',[
 ['工作室 · 登录','柏策 · 云端登录'],['STUDIO WORKSPACE','柏策　/　BIIN'],['OPC NETWORK　 /　 3.0','云端工作台　 /　 3.4.3'],['独立工作台','已连接柏策云端'],['登录工作室','登录柏策'],['工作台密码','柏策账号密码'],['客户、项目、协作与账务，都在自己的工作室。','换一台电脑，继续处理同一份项目、客户和账务。'],['<div role="alert">','<p>使用工作台账号登录，无需输入服务器密码。</p><div role="alert">']
]);
