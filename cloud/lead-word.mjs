// Read the main text of common Word 97–2003 briefs on installations without antiword.
// [MS-CFB] 2.2–2.6, [MS-DOC] 2.4.1 Retrieving Text, 2.5 FIB, 2.9.73 FcCompressed.
// Never scan raw bytes for strings. Ignore unused streams, metadata and field instructions.
const end=0xfffffffe, unused=0xffffffff, maxBytes=8*1024*1024;
function check(ok){
 if(!ok)throw Error('无法读取旧版 Word 正文，请另存为 DOCX 或 PDF。');
}
const word=(buf,start)=>buf.readUInt16LE(start);
const dword=(buf,start)=>buf.readUInt32LE(start);
function readCompound(buf){
 check(Buffer.isBuffer(buf)&&buf.length>=1024&&buf.length<=maxBytes);
 check(buf.subarray(0,8).toString('hex')==='d0cf11e0a1b11ae1');
 const version=word(buf,26),shift=word(buf,30),sector=2**shift;
 check((version===3&&shift===9||version===4&&shift===12)&&word(buf,28)===0xfffe);
 check(word(buf,32)===6&&dword(buf,56)===4096&&buf.length%sector===0);
 const count=buf.length/sector-1,per=sector/4;
 function block(n){
  check(Number.isInteger(n)&&n>=0&&n<count);
  return buf.subarray((n+1)*sector,(n+2)*sector);
 }
 const fatCount=dword(buf,44),difatCount=dword(buf,72);
 check(fatCount>0&&fatCount<=Math.ceil(count/per)+1&&difatCount<=Math.ceil(fatCount/(per-1)));
 const fat=[],seen=new Set();
 function collect(bytes,slots){
  for(let i=0;i<slots&&fat.length<fatCount;i++){
   const n=dword(bytes,i*4);
   check(!seen.has(n));seen.add(n);fat.push(block(n));
  }
 }
 collect(buf.subarray(76),109);
 let index=dword(buf,68);
 for(let i=0;i<difatCount;i++){
  check(!seen.has(index));seen.add(index);
  const entry=block(index);
  collect(entry,per-1);index=dword(entry,sector-4);
 }
 check(fat.length===fatCount&&fat.length*per>=count);
 const sectorAt=n=>dword(fat[Math.floor(n/per)],n%per*4);
 function chain(first,size,width,at,read){
  check(size===null||Number.isSafeInteger(size)&&size>=0&&size<=buf.length);
  const visited=new Set(),parts=[];
  const bound=size===null?count:Math.ceil(size/width);
  for(let n=first;n!==end;n=at(n)){
   check(!visited.has(n)&&parts.length<bound);
   visited.add(n);parts.push(read(n));
  }
  check(size===null||parts.length===bound);
  return Buffer.concat(parts).subarray(0,size??undefined);
 }
 const standard=(first,length)=>chain(first,length,sector,sectorAt,block);
 const directory=standard(dword(buf,48),null);
 function entry(id){
  check(id*128+128<=directory.length);
  const e=directory.subarray(id*128,(id+1)*128),len=word(e,64);
  check(len>=2&&len<=64&&len%2===0&&word(e,len-2)===0);
  return {name:e.subarray(0,len-2).toString('utf16le'),type:e[66],
   left:dword(e,68),right:dword(e,72),child:dword(e,76),
   first:dword(e,116),size:version===3?dword(e,120):Number(e.readBigUInt64LE(120))};
 }
 const root=entry(0);
 check(root.type===5);
 // Only direct children of the root can be the document or its table.
 const agenda=[root.child],visited=new Set([0]),streams=new Map();
 while(agenda.length){
  const id=agenda.pop();
  if(id===unused)continue;
  check(!visited.has(id));visited.add(id);
  const e=entry(id);
  check(!/^(?:macros|objectpool|vba|encryptedpackage|encryptioninfo)$/i.test(e.name));
  if(e.type===2){
   check(!streams.has(e.name));streams.set(e.name,e);
  }
  agenda.push(e.left,e.right);
 }
 let miniFat,mini;
 return name=>{
  const e=streams.get(name);
  check(e?.size>0);
  if(e.size>=4096)return standard(e.first,e.size);
  miniFat??=standard(dword(buf,60),dword(buf,64)*sector);
  mini??=standard(root.first,root.size);
  return chain(e.first,e.size,64,n=>dword(miniFat,n*4),n=>{
   check(n*64<mini.length&&n*4+4<=miniFat.length);
   return mini.subarray(n*64,n*64+64);
  });
 };
}
function visibleText(raw){
 const stack=[];let hidden=0,out='';
 for(const ch of raw){
  if(ch==='\x13'){stack.push(true);hidden++}
  else if(ch==='\x14'&&stack.at(-1)){stack[stack.length-1]=false;hidden--}
  else if(ch==='\x15'){if(stack.pop())hidden--}
  else if(!hidden)out+=ch;
 }
 return out.replace(/[\r\x07\x0b\x0c]+/g,'\n').replace(/[\x00-\x08\x0e-\x1f]/g,'').trim();
}
export function legacyWordText(bytes){
 const stream=readCompound(bytes),doc=stream('WordDocument');
 check(doc.length>=426&&word(doc,0)===0xa5ec&&word(doc,2)>=0xc1);
 const flags=word(doc,10);
 check(!(flags&0x8100)&&word(doc,32)===14&&word(doc,62)===22&&word(doc,152)>33);
 const textCount=dword(doc,76),endFile=dword(doc,64);
 check(textCount>0&&textCount<=85000&&endFile<=doc.length);
 const table=stream(flags&0x200?'1Table':'0Table');
 const offset=dword(doc,418),size=dword(doc,422);
 check(offset+size<=table.length&&size>=21);
 const clx=table.subarray(offset,offset+size);
 let pos=0;
 while(clx[pos]===1)pos+=3+word(clx,pos+1);
 check(clx[pos]===2);
 const length=dword(clx,pos+1),pieces=(length-4)/12;
 check(pos+5+length<=clx.length&&Number.isInteger(pieces)&&pieces>0&&pieces<=85000);
 const plc=clx.subarray(pos+5,pos+5+length),pcd=(pieces+1)*4;
 check(dword(plc,0)===0);
 let total=0,raw='';
 const ansi=new TextDecoder('windows-1252');
 for(let i=0;i<pieces&&total<textCount;i++){
  const last=Math.min(dword(plc,4*i+4),textCount),span=last-total;
  const value=dword(plc,pcd+8*i+2);
  const compressed=(value&0x40000000)!==0;
  const start=(value&0x3fffffff)/(compressed?2:1),stop=start+span*(compressed?1:2);
  check(span>0&&Number.isInteger(start)&&start>=426&&stop<=endFile);
  raw+=compressed?ansi.decode(doc.subarray(start,stop)):doc.toString('utf16le',start,stop);
  total=last;
 }
 check(total===textCount);
 const text=visibleText(raw);
 check(text);
 return text;
}
