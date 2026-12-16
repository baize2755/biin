// Offline consistency check used by upgrade-hub-343.sh, while the old unit is stopped.
import {DatabaseSync} from 'node:sqlite';
import {createHash,createPublicKey} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {validateRecord,fingerprint} from '../../lib/update-format.mjs';
import assert from 'node:assert/strict';
const root=process.argv[2];
if(!root||!path.isAbsolute(root))throw Error('需要柏应数据目录的绝对路径。');
const db=new DatabaseSync(path.join(root,'baoying.sqlite3'),{readOnly:true});
const origin='http://127.0.0.1:8790';
try{
 assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok','数据库一致性检查未通过。');
 assert.equal(db.prepare("SELECT value FROM config WHERE key='origin'").get()?.value,origin,'该工具仅适配原始私有回环中台。');
 db.prepare('SELECT username FROM by_admins LIMIT 1').get();
}finally{db.close()}
const dir=path.join(root,'releases'),index=path.join(dir,'catalog.json'),pem=path.join(dir,'release-signing.pem');
if(fs.existsSync(index)&&!fs.existsSync(pem))throw Error('已存在发布目录，缺少签名密钥。请从原备份恢复。');
if(fs.existsSync(pem)){
 const pub=createPublicKey(fs.readFileSync(pem)).export({type:'spki',format:'der'}).toString('base64url');
 const rows=fs.existsSync(index)?JSON.parse(fs.readFileSync(index,'utf8')):[];
 assert.ok(Array.isArray(rows),'版本目录无效。');
 for(const row of rows){
  if(!['workspace','android','ios','harmony'].includes(row.platform))throw Error('含 3.4.3 无法读取的发布渠道。请保留新版，禁止直接降级。');
  validateRecord(row,pub,origin);
  if(!row.url){
   const file=path.join(dir,row.id),stat=fs.lstatSync(file);
   assert.ok(stat.isFile()&&stat.size===row.size,'发布包缺失或大小不正确。');
   const sum=createHash('sha256');
   for await(const part of fs.createReadStream(file))sum.update(part);
   assert.equal(sum.digest('hex'),row.sha256,'发布包摘要不符。');
  }
 }
 console.log('原中台签名公钥指纹',fingerprint(pub),'，已核查版本',rows.length);
}
console.log('中台数据库与旧版发布格式检查通过。');
