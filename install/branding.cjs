'use strict';
// User-specific presentation only; never changes an installed binary, account or server address.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const validName=raw=>{const s=String(raw||'').trim();if(!s||[...s].length>40||/[\x00-\x1f\x7f]/.test(s))throw Error('工作室名称须为 1–40 个可显示字符。');return s};
const dir=kind=>{if(!['cloud','local'].includes(kind))throw Error('Only independent workspaces may be personalised');return path.join(os.homedir(),'.biin-desktop',kind)};
function writeAtomic(target,data){const tmp=target+'.'+crypto.randomBytes(12).toString('hex')+'.tmp';try{fs.writeFileSync(tmp,data,{mode:0o600,flag:'wx',flush:true});fs.renameSync(tmp,target)}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}}
function readName(kind){if(kind==='hub')return '';try{return validName(fs.readFileSync(path.join(dir(kind),'brand-name.txt'),'utf8'))}catch{return ''}}
function setName(kind,name){const d=dir(kind);fs.mkdirSync(d,{recursive:true,mode:0o700});writeAtomic(path.join(d,'brand-name.txt'),validName(name));return readName(kind)}
function pngSize(data){if(!Buffer.isBuffer(data)||data.length<45||data.length>1048576||!data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||data.readUInt32BE(8)!==13||data.toString('ascii',12,16)!=='IHDR'||data.toString('ascii',data.length-8,data.length-4)!=='IEND')throw Error('Logo 须为 1 MB 以内的有效 PNG 图像。');const width=data.readUInt32BE(16),height=data.readUInt32BE(20);if(width!==height||width<16||width>256)throw Error('请将 Logo 转为 16–256 像素的正方形 PNG（建议 256 × 256）。');return width}
function setLogo(kind,file){const d=dir(kind),data=fs.readFileSync(file),size=pngSize(data);fs.mkdirSync(d,{recursive:true,mode:0o700});const ico=Buffer.alloc(22);ico.writeUInt16LE(1,2);ico.writeUInt16LE(1,4);ico[6]=ico[7]=size%256;ico.writeUInt16LE(1,10);ico.writeUInt16LE(32,12);ico.writeUInt32LE(data.length,14);ico.writeUInt32LE(22,18);writeAtomic(path.join(d,'brand.png'),data);writeAtomic(path.join(d,'brand.ico'),Buffer.concat([ico,data]));}
function iconFor(kind){if(kind!=='hub'){try{const data=fs.readFileSync(path.join(dir(kind),'brand.png'));pngSize(data);return data}catch{}}return fs.readFileSync(path.join(__dirname,'app-icon.png'))}
if(require.main===module){try{
 const kind=fs.readFileSync(path.join(__dirname,'product.txt'),'utf8').trim();const args=process.argv.slice(2);if(![2,4].includes(args.length)||args[0]!=='--name'||args.length===4&&args[2]!=='--logo')throw Error('用法：node install/branding.cjs --name "工作室名称" [--logo "256px-logo.png"]');
 const name=validName(args[1]);if(args[3])setLogo(kind,args[3]);setName(kind,name);console.log('已保存本机专属品牌。请重新打开应用。');
}catch(e){console.error(e.message);process.exitCode=1}}
module.exports={validName,readName,setName,pngSize,setLogo,iconFor};
