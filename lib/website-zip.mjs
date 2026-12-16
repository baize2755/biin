import { createReadStream } from 'node:fs';
import { crc32 } from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { siteError } from './website.mjs';

// ZIP32 STORE with data descriptors. A large video flows straight to the response
// without synchronous reads, a temporary copy or buffering an entire file.
function prepare(entries){
  let length=22;
  const files=entries.map(e=>{
    const name=Buffer.from(e.name,'utf8'),size=e.bytes?.length??e.size;
    if(!Number.isSafeInteger(size)||size<0||name.length>65535)throw siteError('请重新选择素材。');
    length+=30+16+46+2*name.length+size;
    return {...e,name,size};
  });
  if(files.length>=65535||length>=0xffffffff)throw siteError('离线包应小于 4 GB，请减少素材或先压缩视频。',413);
  return {files,length};
}
async function* archive(files){
  const directory=[];
  let offset=0;
  const now=new Date();
  const date=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
  const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
  for(const {name,size,bytes,open} of files){
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(0x0808,6); // UTF-8 and trailing descriptor
    local.writeUInt16LE(time,10);
    local.writeUInt16LE(date,12);
    local.writeUInt16LE(name.length,26);
    yield local;
    yield name;
    let crc=0,n=0;
    const source=bytes?[bytes]:createReadStream(open());
    for await (const chunk of source){
      n+=chunk.length;
      if(n>size)throw siteError('导出时素材发生变化，请重试。');
      crc=crc32(chunk,crc);
      yield chunk;
    }
    if(n!==size)throw siteError('素材读取不完整，请重试。');
    const descriptor=Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50);
    descriptor.writeUInt32LE(crc,4);
    descriptor.writeUInt32LE(size,8);
    descriptor.writeUInt32LE(size,12);
    yield descriptor;
    const central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20,4);
    local.copy(central,6,4,14);
    descriptor.copy(central,16,4,16);
    central.writeUInt16LE(name.length,28);
    central.writeUInt32LE(offset,42);
    directory.push(central,name);
    offset+=30+name.length+size+16;
  }
  const table=Buffer.concat(directory);
  yield table;
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length,8);
  end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(table.length,12);
  end.writeUInt32LE(offset,16);
  yield end;
}
export async function exportZip(req,res,entries){
  const {files,length}=prepare(entries);
  res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="portfolio.zip"','Content-Length':length});
  if(req.method==='HEAD')return res.end();
  await pipeline(Readable.from(archive(files),{objectMode:false}),res);
}
