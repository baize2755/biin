import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fail,obj,digest} from '../network/protocol.mjs';
import {companyInput,providerCredentials,companyQueries} from '../lib/company-queries.mjs';
import {projectBudgets} from './project-budget.mjs';
import {localAIConfigured} from './workspace-ai.mjs';

// Prices are a studio's display-only estimates, never provider credentials or billing instructions.
function priceList(raw){
  const next={local:{},hub:{}};
  for(const [source,rates] of Object.entries(obj(raw))){
    if(!Object.hasOwn(next,source))fail('请核对计费来源。');
    for(const [key,value] of Object.entries(obj(rates))){
      if(!['search','fuzzy','identity','verify','risk'].includes(key)||typeof value!=='number'||
        !Number.isFinite(value)||value<0||value>999999||Number(value.toFixed(4))!==value)
        fail('请核对用途和参考单价，金额最多四位小数。');
      next[source][key]=value;
    }
  }
  return next;
}

export function workspaceServices({store,root,safe,opc,query}){
  const file=path.join(root,'workspace-providers.bin');
  const lookup=companyQueries(query),budget=projectBudgets(store);
  function load(){
    if(!fs.existsSync(file))return {};
    try{return JSON.parse(safe.decryptString(fs.readFileSync(file)))}
    catch{fail('无法解密工作室的服务设置，请核对备份。',409)}
  }
  function save(data){
    if(!safe.isEncryptionAvailable())fail('工作室安全存储不可用。',409);
    const tmp=file+'.'+randomUUID();
    try{
      fs.writeFileSync(tmp,safe.encryptString(JSON.stringify(data)),{mode:0o600,flag:'wx',flush:true});
      fs.renameSync(tmp,file);
    }finally{fs.rmSync(tmp,{force:true})}
  }
  const selected=(data,provider)=>data[provider+'Hub']?'hub':'local';
  function sourceId(){return load().doubaoHub||''}
  async function chat({messages,maxTokens,responseFormat,cancel}){
    const identity=sourceId();
    if(cancel?.aborted)fail('任务已停止。',409);
    const result=await opc.callProvider({action:'use',provider:'doubao',input:{messages,maxTokens,responseFormat}},identity);
    if(identity!==sourceId()||cancel?.aborted)fail('任务已停止或服务来源已变更。',409);
    if(typeof result.text!=='string'||!result.text.trim())fail('中台未返回有效的模型响应。',422);
    return result;
  }
  function status(data,grants){
    return {qcc:{configured:!!data.credentials,source:selected(data,'qcc'),prices:data.prices??{local:{},hub:{}}},
      doubao:{configured:localAIConfigured(),source:selected(data,'doubao')},...(grants?{grants}:{})};
  }
  async function manage(raw){
    const body=obj(raw),data=load();
    if(body.action==='status')return status(data);
    if(body.action==='prices')data.prices=priceList(body.prices);
    else if(body.action==='save')data.credentials=providerCredentials(body,'qcc');
    else if(body.action==='clear')delete data.credentials;
    else if(body.action==='grants'){
      const {grants}=await opc.callProvider({action:'grants'},opc.providerIdentity());
      return status(load(),grants);
    }else if(body.action==='source'){
      const {provider,source}=body;
      if(!['qcc','doubao'].includes(provider)||!['hub','local'].includes(source)||body.confirmed!==true)fail('请选择并确认服务来源。');
      if(source==='hub'){
        const id=opc.providerIdentity();
        const {grants}=await opc.callProvider({action:'grants'},id);
        if(!grants?.[provider])fail('中台尚未开通这项服务，可保留使用自有凭据。',403);
        const current=load();
        current[provider+'Hub']=id;
        save(current);
        return status(current,grants);
      }
      delete data[provider+'Hub'];
    }else fail('无此服务操作。');
    save(data);
    return status(data);
  }
  async function company(raw){
    const input=companyInput(raw),data=load();
    if(raw.expectedSource!==undefined&&raw.expectedSource!==selected(data,'qcc'))fail('企业查询来源已变更，请核对后重新确认。',409);
    if(!data.qccHub&&!data.credentials)fail('请先在企业设置配置企查查，或选择已获授权的中台服务。',409);
    const response=data.qccHub?await opc.callProvider({action:'use',provider:'qcc',input},data.qccHub):
      await lookup({scope:digest(JSON.stringify(data.credentials)),credentials:data.credentials,input});
    const current=load();
    if(current.qccHub!==data.qccHub||JSON.stringify(current.credentials)!==JSON.stringify(data.credentials))fail('服务配置已变更，请重新查询。',409);
    return response;
  }
  return {sourceId,chat,manage,company,budget};
}
