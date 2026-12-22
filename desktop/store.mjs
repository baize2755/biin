import {projectSequence} from '../lib/identifiers.mjs';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';import path from 'node:path';
export const env={DB:null,BUCKET:null};
export const OWNER='local-owner';
export class LocalStore{
 constructor(directory){this.directory=path.resolve(directory);fs.mkdirSync(directory,{recursive:true});this.attachments=path.join(directory,'attachments');fs.mkdirSync(this.attachments,{recursive:true});this.sqlite=new DatabaseSync(path.join(directory,'filmledger.sqlite3'));this.sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');const version=Number(this.sqlite.prepare('PRAGMA user_version').get().user_version);if(version===0){this.sqlite.exec('BEGIN IMMEDIATE');try{this.sqlite.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));this.sqlite.exec('PRAGMA user_version=1');this.sqlite.exec('COMMIT')}catch(e){this.sqlite.exec('ROLLBACK');throw e;}}else if(version!==1)throw Error('该数据文件版本高于本程序，请使用更新版本打开。');this.sqlite.exec('CREATE TABLE IF NOT EXISTS ledger_sequences(owner TEXT PRIMARY KEY NOT NULL, project INTEGER NOT NULL DEFAULT 0)');
 const history=[];for(const r of this.sqlite.prepare("SELECT data FROM ledger_records WHERE owner=? AND kind='project'").all(OWNER)){try{history.push(JSON.parse(r.data))}catch{}}
 for(const r of this.sqlite.prepare('SELECT before,after FROM ledger_audit WHERE owner=?').all(OWNER)){for(const value of [r.before,r.after])if(value){try{const item=JSON.parse(value);if(item.kind==='project')history.push(item)}catch{}}}
 this.sqlite.prepare('INSERT INTO ledger_sequences(owner,project) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET project=MAX(project,excluded.project)').run(OWNER,projectSequence(history));
 const check=this.sqlite.prepare('PRAGMA quick_check').get();if(Object.values(check)[0]!=='ok')throw Error('数据库完整性检查未通过。请保留原文件并从备份恢复。');}
 prepare(sql){const store=this;let args=[];const p={sql,get args(){return args},bind(...a){args=a;return p},async all(){return {results:store.sqlite.prepare(sql).all(...args)}},async first(){return store.sqlite.prepare(sql).get(...args)||null},async run(){const r=store.sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}}};return p;}
 async batch(statements){this.sqlite.exec('BEGIN IMMEDIATE');try{const result=statements.map(s=>({success:true,meta:{changes:Number(this.sqlite.prepare(s.sql).run(...s.args).changes)}}));this.sqlite.exec('COMMIT');return result}catch(e){this.sqlite.exec('ROLLBACK');throw e;}}
 filePath(key){if(!new RegExp('^'+OWNER+'/[a-f0-9-]{36}$').test(key))throw Error('附件编号无效');return path.join(this.attachments,key.split('/')[1]);}
 bucket(){const self=this;return {async put(key,stream){const file=self.filePath(key),tmp=file+'.part';try{fs.writeFileSync(tmp,Buffer.from(await new Response(stream).arrayBuffer()),{mode:0o600});const fd=fs.openSync(tmp,'r+');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.renameSync(tmp,file)}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}},async get(key){const f=self.filePath(key);return fs.existsSync(f)?{body:fs.readFileSync(f)}:null},async delete(key){const f=self.filePath(key);if(fs.existsSync(f))fs.unlinkSync(f)}};}
 snapshot(){return ledgerSnapshot(this.sqlite);}
 revision(){return this.sqlite.prepare('SELECT revision FROM ledger_meta WHERE owner=?').get(OWNER)?.revision||0;}
 checkpoint(){this.sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE)');}
 close(){this.checkpoint();this.sqlite.close();}
}
export function initializeStore(directory){const store=new LocalStore(directory);env.DB=store;env.BUCKET=store.bucket();return store;}
export function ledgerSnapshot(sqlite){return {records:sqlite.prepare('SELECT id,kind,data FROM ledger_records WHERE owner=? ORDER BY id').all(OWNER).map(x=>({...JSON.parse(x.data),id:x.id,kind:x.kind})),uploads:sqlite.prepare('SELECT * FROM ledger_uploads WHERE owner=? ORDER BY id').all(OWNER),audit:sqlite.prepare('SELECT * FROM ledger_audit WHERE owner=? ORDER BY at,id').all(OWNER)};}
