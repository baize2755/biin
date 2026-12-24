// A release installed by the supervisor lives outside the immutable distribution.
// Read only its signed original. Never walk a user-writable version directory.
import fs from 'node:fs';
import path from 'node:path';
import {VERSION} from '../lib/ledger.mjs';
import {compare,digest,goodVersion,maxPackage,readBundle,validateRecord} from '../lib/update-format.mjs';

function requireMatch(value){
 if(!value)throw Error('无法验证搬家所需的工作台版本。');
}
function privateEntry(file,dir=false){
 const s=fs.lstatSync(file);
 requireMatch(s.uid===process.getuid()&&!(s.mode&0o022)&&(dir?s.isDirectory():s.isFile()&&s.nlink===1));
 return s;
}
function readFile(file,max){
 const s=privateEntry(file);
 requireMatch(s.size>0&&s.size<=max);
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const opened=fs.fstatSync(fd);
  requireMatch(opened.dev===s.dev&&opened.ino===s.ino&&opened.size===s.size);
  const bytes=fs.readFileSync(fd);
  requireMatch(bytes.length===s.size);
  return bytes;
 }finally{fs.closeSync(fd)}
}
const metadata=file=>JSON.parse(readFile(file,16384).toString('utf8'));

// Match the exact directory selected by tools/workspace-manager.mjs. Neither a
// neighbouring workspace's cache nor an earlier downloaded package is eligible.
export function moveRelease({base,root,program}){
 const builtin=path.join(base,'app');
 const real=fs.realpathSync.native(root);
 requireMatch(real===root&&fs.lstatSync(root).isDirectory());
 const cache=path.join(path.dirname(root),'.BaiceVersions-'+digest(real).slice(0,16));
 const pointer=path.join(cache,'active.json');
 if(!fs.lstatSync(cache,{throwIfNoEntry:false})){
  requireMatch(program===builtin);
  return null;
 }
 privateEntry(cache,true);
 const active=fs.lstatSync(pointer,{throwIfNoEntry:false})?metadata(pointer):null;
 // The supervisor writes JSON null after rolling back to the built-in version.
 if(active===null){
  requireMatch(program===builtin);
  return null;
 }
 const trust=metadata(path.join(root,'release-trust.json'));
 requireMatch(typeof trust?.origin==='string'&&!!trust.origin&&typeof trust.key==='string');
 validateRecord(active,trust.key,trust.origin);
 requireMatch(active.platform==='workspace'&&active.version===VERSION&&active.size<=maxPackage&&
  program===path.join(cache,active.id));
 privateEntry(program,true);
 const file=path.join(program,'package.bup');
 requireMatch(privateEntry(file).size===active.size);
 return {file,record:active};
}

// The release archive is rechecked in the packaging worker, before the remote
// login and before pausing the source. All exported bytes come from this read.
export function verifiedMoveFiles(release,builtinVersion){
 const {file,record}=release;
 requireMatch(goodVersion(builtinVersion)&&compare(record.version,builtinVersion)>0);
 const bytes=readFile(file,maxPackage);
 requireMatch(bytes.length===record.size&&digest(bytes)===record.sha256);
 return readBundle(bytes,record.version);
}

// Older installers pin the app version literally. Rebind just that pin in the
// disposable copy. No release-supplied shell code, relaxed match or fallback.
function installerPin(version){
 requireMatch(goodVersion(version));
 return ' grep -Eq "export const VERSION *= *[\'\\"]'+version.replaceAll('.','\\.')+
  '[\'\\"]" "$source_root/lib/ledger.mjs" || die \'本工具仅适用于完整 '+version+' 构建。\'';
}
export function pinMoveInstaller(text,from,to){
 const expected=installerPin(from);
 const lines=text.split('\n');
 const matches=lines.filter(line=>line.includes('export const VERSION'));
 requireMatch(matches.length===1&&matches[0]===expected);
 lines[lines.indexOf(expected)]=installerPin(to);
 return lines.join('\n');
}
