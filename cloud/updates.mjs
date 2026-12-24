import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {parentPort,workerData} from 'node:worker_threads';

import {remote,opcProblem} from './opc-network.mjs';
import {signedBytes} from '../network/protocol.mjs';
import {cloudSecretStorage} from './secrets.mjs';
import {validateRecord,hubOnly,harmonyStoreUrl,fingerprint,compare,reject,readBundle,maxPackage} from '../lib/update-format.mjs';

const HARMONY_DOWNLOAD_WINDOW=8*1024*1024;

export function createUpdates({root,bridgeToken,send,bodyJSON,version,maintenance}){
 const credentials=path.join(root,'opc-connection.bin'),trustFile=path.join(root,'release-trust.json');
 const supervised=!!(parentPort&&workerData?.baiceSupervisor===1);
 const seal=cloudSecretStorage(bridgeToken);
 const read=()=>fs.existsSync(credentials)?JSON.parse(seal.decryptString(fs.readFileSync(credentials))):null;
 const trust=()=>fs.existsSync(trustFile)?JSON.parse(fs.readFileSync(trustFile,'utf8')):null;
 const installEnabled=supervised&&process.env.BAICE_DISABLE_OTA!=='1';
 const meta=()=>({current:version,installEnabled,last:workerData?.last||null,mode:process.env.BAICE_PUBLIC_ORIGIN?'cloud':'local'});
 let working=false;
 if(supervised)parentPort.on('message',event=>{if(event?.type==='update-result'){workerData.last=event.last;working=false}});
 async function call(c,op,data={}){
  const key=crypto.createPrivateKey(c.key);
  const envelope={publicKey:crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url'),time:Date.now(),nonce:crypto.randomBytes(20).toString('base64url'),data};
  envelope.signature=crypto.sign(null,signedBytes(c.origin,op,envelope),key).toString('base64url');
  try{return await remote(c.origin,op,envelope)}
  catch(e){
   if(e.status&&e.status<500)throw e;
   const detail=opcProblem(e);
   const operation=op==='releases/file'?'下载更新文件失败。':'读取发布目录失败。';
   reject(operation+(detail.includes('[OPC-')?detail:'请检查工作台到中台的网络连接。'),409);
  }
 }
 async function catalog(c){
  const list=await call(c,'releases/list',{catalog:2}),saved=trust();
  if(list.origin!==c.origin||!list.publicKey||!Array.isArray(list.items))reject('发布源信息不正确。',409);
  if(saved&&(saved.origin!==list.origin||saved.key!==list.publicKey))reject('发布方或密钥变更。请联系运营方核验，已停止安装。',409);
  const items=list.items.map(m=>validateRecord(m,list.publicKey,c.origin)).filter(m=>!hubOnly(m.platform)).sort((a,b)=>compare(b.version,a.version));
  return {...meta(),connected:true,fingerprint:fingerprint(list.publicKey),origin:c.origin,publicKey:list.publicKey,trusted:!!saved,items};
 }
 function packageHeaders(item,size){
  return {'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+item.name+'"',
   'Content-Length':size,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 }
 async function releaseChunk(c,item,offset){
  const chunk=await call(c,'releases/file',{id:item.id,offset});
  const bytes=Buffer.from(chunk.base64||'','base64');
  if(chunk.id!==item.id||chunk.offset!==offset||!bytes.length||offset+bytes.length>item.size)reject('下载数据不一致。',409);
  return bytes;
 }
 async function download(c,m,res){
  const hash=crypto.createHash('sha256'),buffers=[];
  if(m.platform==='workspace'&&m.size>maxPackage)reject('程序包过大。');
  let offset=0;
  while(offset<m.size){
   if(res?.destroyed)return;
   const b=await releaseChunk(c,m,offset);
   hash.update(b);offset+=b.length;
   if(res){
    if(res.destroyed)return;
    if(offset===m.size&&hash.digest('hex')!==m.sha256)reject('安装包校验失败。',409);
    if(!res.write(b))await new Promise(resolve=>{const done=()=>{res.off('drain',done);res.off('close',done);resolve()};res.once('drain',done);res.once('close',done)});
   }else buffers.push(b);
  }
  if(res){res.end();return}
  if(hash.digest('hex')!==m.sha256)reject('升级包校验失败。',409);
  return Buffer.concat(buffers)
 }
 async function harmonyStatus(c){
  const connected=!!c?.code&&!c.revoked;
  if(!connected)return {connected:false,trusted:false,items:[]};
  const list=await catalog(c);
  const items=list.trusted?list.items.filter(item=>item.platform==='harmony'&&(!item.url||harmonyStoreUrl(item.url))):[];
  return {connected:true,trusted:list.trusted,origin:list.origin,fingerprint:list.fingerprint,items};
 }
 async function harmonyDownload(c,query,res){
  const status=await harmonyStatus(c);
  if(!status.connected)reject('请先在协作网络连接工作室。',409);
  if(!status.trusted)reject('请先由工作室管理员核对柏应发布方签名指纹。',403);
  const item=status.items.find(row=>row.id===query.get('id')&&!row.url);
  if(!item)reject('鸿蒙安装包不存在或已撤回。',404);
  if(!query.has('offset')){
   res.writeHead(200,packageHeaders(item,item.size));
   try{return await download(c,item,res)}catch{res.destroy();return}
  }
  const raw=query.get('offset'),offset=Number(raw);
  if(!/^\d{1,9}$/.test(raw)||!Number.isSafeInteger(offset)||offset>=item.size||offset%HARMONY_DOWNLOAD_WINDOW!==0){
   reject('鸿蒙安装包下载位置无效。');
  }
  const size=Math.min(HARMONY_DOWNLOAD_WINDOW,item.size-offset),chunks=[];
  for(let position=offset;position<offset+size;){
   if(res.destroyed)return;
   const bytes=await releaseChunk(c,item,position);
   if(position+bytes.length>offset+size)reject('下载数据不一致。',409);
   chunks.push(bytes);position+=bytes.length;
  }
  if(res.destroyed)return;
  res.writeHead(200,packageHeaders(item,size));
  res.end(Buffer.concat(chunks,size));
 }
 return {busy:()=>working,async handle({req,res,path:p,query}){
  const c=read(),connected=!!c?.code&&!c.revoked;
  if(req.method==='GET'&&p==='/api/updates/harmony/status')return send(res,await harmonyStatus(c));
  if(req.method==='GET'&&p==='/api/updates/harmony/download')return await harmonyDownload(c,query,res);
  if(p.startsWith('/api/updates/harmony/'))reject('没有此操作。',404);
  if(p==='/api/updates/status'&&req.method==='GET')return send(res,connected?await catalog(c):{...meta(),connected:false,items:[]});
  if(!connected)reject('请先在协作网络连接工作室。',409);
  if(p==='/api/updates/download'&&req.method==='GET'){
   const list=await catalog(c),item=list.items.find(m=>m.id===query.get('id'));
   if(!list.trusted)reject('请先核对发布方签名指纹。',403);if(!item||item.url||hubOnly(item.platform))reject('安装包不可用。',404);
   res.writeHead(200,packageHeaders(item,item.size));
   return await download(c,item,res)
  }
  if(req.method!=='POST')reject('无此操作。',405);
  const body=await bodyJSON(req);
  if(p==='/api/updates/trust'){
   const list=await catalog(c);
   if(body.fingerprint!==list.fingerprint||body.origin!==c.origin||body.verified!==true)reject('签名指纹校验未通过。',409);
   if(!trust())fs.writeFileSync(trustFile,JSON.stringify({origin:list.origin,key:list.publicKey}),{flag:'wx',mode:0o600,flush:true});
   return send(res,{...list,trusted:true});
  }
  if(p!=='/api/updates/install')reject('没有此操作。',404);
  if(!installEnabled)reject('该服务由外部运维管理，请通过独立工作台启动入口使用在线升级。',409);
  if(maintenance?.busy())reject('请等备份或迁移结束再升级。',409);
  if(working)reject('正在升级，请等待当前任务完成。',409);
  if(typeof body.password!=='string'||body.password.trim().length<12||body.password.length>512||body.confirm!==true)reject('请核对备份密码和升级提示。');
  working=true;let queued=false;
  try{
   const list=await catalog(c);const item=list.items.find(m=>m.id===body.id&&m.platform==='workspace');
   if(!list.trusted||!item||item.sha256!==body.sha256||compare(item.version,version)<=0)reject('请核对发布方，并选择高于当前版本的有效发布。',409);
   const bytes=await download(c,item);
   readBundle(bytes,item.version);
   const current=read();
   if(current?.origin!==c.origin||current?.code!==c.code||!(await catalog(current)).items.some(m=>m.id===item.id&&m.sha256===item.sha256))reject('发布已变更，升级取消。',409);
   queued=true;
   res.once('finish',()=>parentPort.postMessage({type:'install',bytes,record:item,password:body.password}));
   return send(res,{accepted:true,version:item.version},202);
  }finally{if(!queued)working=false}
 }};
}
