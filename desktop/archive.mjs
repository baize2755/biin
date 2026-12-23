// ZIP store method, interoperable with Windows Explorer. No native addon or online service.
import {deflateRawSync} from 'node:zlib';import fs from 'node:fs';import crypto from 'node:crypto';
const table=Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0});
export function crc32(buf){let c=0xffffffff;for(const b of buf)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export const sha256=b=>crypto.createHash('sha256').update(b).digest('hex');
// Accept an iterable, so a backup can calculate its manifest while writing each attachment once.
export function writeZip(output,entries,{compress=false}={}){
 const fd=fs.openSync(output,'wx',0o600),directory=[];
 let offset=0,count=0;
 function write(bytes){
  if(offset+bytes.length>0xffffffff)throw Error('备份超过 ZIP32 容量，请使用工作台加密整套备份。');
  for(let start=0;start<bytes.length;){
   const written=fs.writeSync(fd,bytes,start,bytes.length-start);
   if(written<=0)throw Error('文件写入未完成。');
   start+=written;
  }
  offset+=bytes.length;
 }
 try{
  for(const e of entries){
   if(++count>65535)throw Error('备份内文件过多');
   const name=Buffer.from(e.name,'utf8'),bytes=e.bytes??fs.readFileSync(e.file);
   const input=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
   const packed=compress?deflateRawSync(input):input;
   const crc=crc32(input),h=Buffer.alloc(30);
   h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);
   h.writeUInt16LE(compress?8:0,8);h.writeUInt32LE(crc,14);h.writeUInt32LE(packed.length,18);
   h.writeUInt32LE(input.length,22);h.writeUInt16LE(name.length,26);
   const c=Buffer.alloc(46);
   c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);h.copy(c,6,4,30);
   c.writeUInt32LE(offset,42);directory.push(c,name);
   write(h);write(name);write(packed);
  }
  const start=offset;
  for(const entry of directory)write(entry);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(count,8);end.writeUInt16LE(count,10);
  end.writeUInt32LE(offset-start,12);end.writeUInt32LE(start,16);write(end);fs.fsyncSync(fd);
 }finally{fs.closeSync(fd)}
}
// Importing a ledger into a different workspace uses strict mode. Every stored
// entry must be represented exactly once, with identical local and central metadata.
export function readZip(file,{strict=false}={}){
 const fd=fs.openSync(file,'r');
 try{
  const stat=fs.fstatSync(fd);
  if(stat.size>0xffffffff)throw Error('备份文件过大');
  function read(position,length){
   if(position+length>stat.size)throw Error('备份文件越界');
   const bytes=Buffer.alloc(length);
   for(let n=0;n<length;){
    const count=fs.readSync(fd,bytes,n,length-n,position+n);
    if(!count)throw Error('备份文件不完整');
    n+=count;
   }
   return bytes;
  }
  const size=Math.min(stat.size,65557),tail=read(stat.size-size,size);
  let e=-1;
  for(let i=size-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50){e=i;break}
  if(e<0)throw Error('不是有效的完整备份文件');
  const count=tail.readUInt16LE(e+10),cdSize=tail.readUInt32LE(e+12),cdOffset=tail.readUInt32LE(e+16);
  if(cdSize>64*1024*1024||cdOffset+cdSize>stat.size)throw Error('备份目录无效');
  if(strict&&(tail.readUInt32LE(e+4)!==0||tail.readUInt16LE(e+8)!==count||
     e+22+tail.readUInt16LE(e+20)!==size||cdOffset+cdSize!==stat.size-size+e))throw Error('备份目录不一致');
  const cd=read(cdOffset,cdSize),result=new Map(),spans=[];
  let at=0;
  for(let i=0;i<count;i++){
   if(at+46>cd.length||cd.readUInt32LE(at)!==0x02014b50)throw Error('备份目录损坏');
   const flags=cd.readUInt16LE(at+8),method=cd.readUInt16LE(at+10),crc=cd.readUInt32LE(at+16);
   const compressed=cd.readUInt32LE(at+20),n=cd.readUInt16LE(at+28),extra=cd.readUInt16LE(at+30);
   const comment=cd.readUInt16LE(at+32),position=cd.readUInt32LE(at+42);
   if(at+46+n+extra+comment>cd.length)throw Error('备份目录损坏');
   const raw=cd.subarray(at+46,at+46+n),name=raw.toString('utf8');
   if((flags&1)||method!==0||compressed>256*1024*1024)throw Error('仅支持本程序生成的未加密完整备份');
   if(name.includes('..')||name.startsWith('/')||name.includes('\\')||result.has(name))throw Error('备份包含无效路径或重复文件');
   const h=read(position,30);
   if(h.readUInt32LE(0)!==0x04034b50)throw Error('备份文件头损坏');
   const offset=position+30+h.readUInt16LE(26)+h.readUInt16LE(28);
   if(offset+compressed>cdOffset)throw Error('备份文件越界');
   if(strict){
    if((flags&~0x800)||cd.readUInt16LE(at+34)!==0||cd.readUInt32LE(at+24)!==compressed||
       h.readUInt16LE(6)!==flags||h.readUInt16LE(8)!==method||h.readUInt32LE(14)!==crc||
       h.readUInt32LE(18)!==compressed||h.readUInt32LE(22)!==compressed||h.readUInt16LE(26)!==n||
       !read(position+30,n).equals(raw))throw Error('备份文件头与目录不符');
    spans.push([position,offset+compressed]);
   }
   result.set(name,{size:compressed,read(){
    const b=read(offset,compressed);
    if(crc32(b)!==crc)throw Error('备份数据校验失败：'+name);
    return b;
   }});
   at+=46+n+extra+comment;
  }
  if(strict){
   let next=0;
   for(const [start,end] of spans.sort((a,b)=>a[0]-b[0])){
    if(start!==next)throw Error('备份含重复或未登记的文件');
    next=end;
   }
   if(at!==cd.length||next!==cdOffset)throw Error('备份目录不完整');
  }
  return {entries:result,close(){fs.closeSync(fd)}};
 }catch(e){fs.closeSync(fd);throw e;}
}
