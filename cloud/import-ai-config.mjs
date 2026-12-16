// Deployment-only stdin import. Never print credentials or replace an existing key.
import fs from 'node:fs';
import path from 'node:path';
import {AISettings} from '../desktop/doubao.mjs';
import {cloudSecretStorage} from './secrets.mjs';
const root=path.resolve(process.env.LEDGER_DATA_DIR||'/ledger-data');
const bytes=fs.readFileSync(0);if(bytes.length>65536)throw Error('配置输入过大');
let config;try{config=JSON.parse(bytes)}catch{throw Error('小柏配置读取失败，未更改已有豆包配置')}
const ai=new AISettings(root,cloudSecretStorage(process.env.LEDGER_BRIDGE_TOKEN));
if(fs.existsSync(ai.file)){
 const status=ai.status();if(!status.configured)throw Error('已有豆包凭据无法读取，请在账本内重新配置；未覆盖原凭据');
 console.log(JSON.stringify({ok:true,preserved:true,model:status.model}));
}else{
 const mode=config.provider_mode==='agent_plan'?'agent_plan':'ark';
 const key=mode==='agent_plan'?config.plan_api_key:config.api_key;
 const model=config.model_routes?.vision||config.model;
 if(typeof key!=='string'||!key.trim()){console.log(JSON.stringify({ok:false,configured:false,message:'小柏没有可用Key，请在账本豆包设置中连接'}));process.exitCode=2;}
 else if(!/^[\w.:-]{1,160}$/.test(model||''))throw Error('视觉模型名称无效，未写入配置');
 else{const status=ai.save({mode,key,model});console.log(JSON.stringify({ok:true,imported:true,configured:status.configured,model:status.model}));}
}
