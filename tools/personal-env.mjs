import fs from 'node:fs';
import path from 'node:path';
import {parseEnv} from 'node:util';

export async function personalEnv(root,multi=false){
 const dot=path.join(root,'.env');
 let env={};
 if(fs.existsSync(dot)){
  try{
   if(!fs.lstatSync(dot).isFile()||fs.statSync(dot).size>32768)throw Error();
   env=parseEnv(fs.readFileSync(dot,'utf8').replace(/^\uFEFF/,''));
  }catch{throw Error('无法读取 .env，请检查文件大小和权限。')}
 }
 // Whitelist these settings. No expansion, command evaluation or inherited credentials in child browsers.
 let key=(process.env.ARK_API_KEY||env.ARK_API_KEY||'').trim();
 delete process.env.ARK_API_KEY;
 return key;
}
export function browserEnv(){
 const env={...process.env};
 for(const name of Object.keys(env))if(/ARK_(KEY|API_KEY)|LEDGER_BRIDGE_TOKEN|OPENAI_API_KEY/i.test(name))delete env[name];
 return env;
}
