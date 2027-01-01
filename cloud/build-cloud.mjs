import {VERSION} from '../lib/ledger.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
// Reuse the versioned renderer shipped with the original app. No CDN or runtime npm install.
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.join(here,'..'),out=path.join(here,'public');
fs.mkdirSync(out,{recursive:true});
let bundle=fs.readFileSync(path.join(root,'renderer/app.js'),'utf8');
const pairs=[['本机数据与完整备份','云端数据与完整备份'],['无需登录 · 无需网络 · 账务与附件保存在本机','本人账户连接 · 正式账务与附件保存在云端'],['离线桌面版','云端工作台'],['正式账套目录','当前账套'],['打开文件夹','数据说明'],['查看自动备份','下载完整备份'],['账务变更后及退出时更新本日快照，保留最近30天的本机备份。','服务器在账务变更后自动备份，保留最近30天。'],['重新读取本机正式账套','重新读取云端正式账套'],['正式账套保存于本机','正式账套保存于云端'],['正式数据由本机数据库管理，退出程序、重启电脑后仍保留。','正式数据由云端数据库管理，手机与电脑共用同一账套。'],['密钥在本机系统加密保存','密钥在云端加密保存'],['本机加密凭据','云端加密凭据'],['本机API凭据','云端API凭据'],['从小柏配置 / 云端包导入','从本人小柏配置导入'],['请从安装后的桌面程序打开','请连接你的云端账户'],['本机账套读取失败','云端账套读取失败']];
const escaped=s=>Array.from(s,c=>c.codePointAt(0)>127?(c.codePointAt(0)<=0xffff?'\\u'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'):JSON.stringify(c).slice(1,-1)):c).join('');
for(const [a,b] of pairs){bundle=bundle.replaceAll(a,b).replaceAll(escaped(a),escaped(b));}
fs.writeFileSync(path.join(out,'app.js'),bundle);
for(const [a,b] of [['renderer/style.css','style.css'],['build/biin-public.png','icon.png']])fs.copyFileSync(path.join(root,a),path.join(out,b));
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#243e65"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="柏应"><title>柏应 · 影视广告协作</title><link rel="icon" type="image/png" href="/ledger/icon.png"><link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./icon.png"><link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="./panel.css"><script defer src="./account-session.js?v='+VERSION+'"></script><script defer src="./bridge.js"></script><script defer src="./app.js"></script><script defer src="./panel.js"></script></head><body><div id="root"></div></body></html>');
fs.writeFileSync(path.join(out,'manifest.webmanifest'),JSON.stringify({name:'柏应',short_name:'柏应',id:'/ledger/',start_url:'/ledger/',scope:'/ledger/',share_target:{
 action:'/ledger/share-lead',method:'POST',enctype:'multipart/form-data',
 params:{title:'title',text:'text',url:'url',files:[{name:'materials',accept:[
  'image/jpeg','image/png','image/webp','application/pdf','text/plain','text/markdown','text/csv',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation'
 ]}]}
},display:'standalone',lang:'zh-CN',background_color:'#f5f7fb',theme_color:'#243e65',icons:[{src:'./icon.png',sizes:'512x512',type:'image/png',purpose:'any'}]})+'\n');
// Cache no financial responses or local replicas. Offline use remains the desktop local ledger.
fs.copyFileSync(path.join(here,'lead-share-worker.js'),path.join(out,'sw.js'));
console.log('Cloud assets built from the retained renderer.');
