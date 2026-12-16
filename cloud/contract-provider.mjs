import fs from 'node:fs';
import {normalizeAI} from '../desktop/docx.mjs';
const fail=(message,status=502)=>Object.assign(Error(message),{status});

// Only account authentication crosses the internal bridge. Model credentials
// stay in Xiaobai; old explicitly configured standalone credentials remain valid.
export function createContractProvider(ai,{fetchImpl=fetch}={}){
 const base=ai.replace(/\/$/,'');
 async function call(route,body,headers={}){
  const forwarded={...(headers.cookie?{Cookie:headers.cookie}:{}),...(headers.authorization?{Authorization:headers.authorization}:{}),...(headers['x-csrf-token']?{'X-CSRF-Token':headers['x-csrf-token']}:{}),...(body?{'Content-Type':'application/json'}:{})};
  let response;
  try{response=await fetchImpl(base+route,{method:body?'POST':'GET',headers:forwarded,redirect:'error',signal:AbortSignal.timeout(body?100000:5000),...(body?{body:JSON.stringify(body)}:{})});}
  catch{throw fail('小柏合同识别服务暂不可达或等待超时；模板原件已保留，请先核对后台调用记录，避免连续重试',503);}
  let value;try{value=await response.json()}catch{throw fail('小柏合同识别服务返回异常；模板原件已保留');}
  if(response.status===404)throw fail('小柏版本尚未支持统一合同识别，请部署本次完整升级包',409);
  if(!response.ok){const safe=[401,403,409,429].includes(response.status);throw fail(safe&&typeof value?.error==='string'?value.error.slice(0,240):'合同识别未完成，请检查小柏的模型配置、额度或网络；模板原件已保留',safe?response.status:502);}
  return value;
 }
 return {
  async status(headers){const s=await call('/api/integrations/ledger/contract-status',undefined,headers);if(typeof s?.configured!=='boolean'||typeof s?.model!=='string'||s?.source!=='xiaobai'||s?.budgeted!==true)throw fail('小柏版本尚未支持统一合同识别，请部署本次完整升级包',409);return s;},
  analyze(info,headers){return call('/api/integrations/ledger/contracts',{paragraphs:info.paragraphs.filter(p=>p.text.trim())},headers);}
 };
}

export function cloudContractAI(local,provider,headers=()=>({})){
 // A present but unreadable legacy file is an error, never a reason to switch
 // to another chargeable credential. No source choice or secret is overwritten.
 const legacy=()=>fs.existsSync(local.file);
 return {
  async status(){return legacy()?{...local.status(),source:'legacy',managed:false,budgeted:false}:{...await provider.status(headers()),managed:true};},
  save(value){return {...local.save(value),source:'legacy',managed:false,budgeted:false};},
  import(file){return {...local.import(file),source:'legacy',managed:false,budgeted:false};},
  async test(){
   if(legacy())return local.test();
   const s=await provider.status(headers());if(!s.configured)throw fail('小柏尚未配置模型连接，请到管理页“连接与设置 → Agent Plan 与模型”保存现有凭据',409);
   return {ok:true,model:s.model,source:'xiaobai',checked:'configuration'};
  },
  async fields(info){
   if(legacy())return local.fields(info);
   const value=await provider.analyze(info,headers());
   if(!value?.result||typeof value.result!=='object')throw fail('小柏未返回完整合同字段；模板原件已保留');
   return {...normalizeAI(info,value.result),model:value.model,usage:value.usage||{},source:'xiaobai',budgeted:true};
  }
 };
}
