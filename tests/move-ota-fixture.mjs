import fs from 'node:fs';
import path from 'node:path';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {packProgram,digest,signRecord} from '../lib/update-format.mjs';
import {VERSION} from '../lib/ledger.mjs';

let sample;
export function installOta({root,version=VERSION,source}){
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 const bytes=source?packProgram(source,version):(sample??=packProgram(path.dirname(import.meta.dirname),VERSION));
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const origin='https://members.example.org:9443';
 const key=publicKey.export({type:'spki',format:'der'}).toString('base64url');
 const record=signRecord({id:randomUUID(),origin,platform:'workspace',version,
  name:'BIIN.bup',notes:'搬家验证',at:new Date().toISOString(),size:bytes.length,sha256:digest(bytes),url:''},privateKey);
 const cache=path.join(path.dirname(root),'.BaiceVersions-'+digest(fs.realpathSync.native(root)).slice(0,16));
 const program=path.join(cache,record.id);
 fs.mkdirSync(program,{recursive:true,mode:0o700});
 const mode={mode:0o600,flag:'wx'};
 fs.writeFileSync(path.join(root,'release-trust.json'),JSON.stringify({origin,key}),mode);
 fs.writeFileSync(path.join(cache,'active.json'),JSON.stringify(record),mode);
 fs.writeFileSync(path.join(program,'package.bup'),bytes,mode);
 return {program,record,bytes,cache};
}
