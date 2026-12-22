// Only the confirmed keyword or company name goes upstream. No contact record or ledger uploads.
import {queryQcc,mergeQccReport,fuzzyPageIndex} from './qcc.mjs';
import {fail,obj,str,digest} from '../network/protocol.mjs';
export const scenes=['search','fuzzy','identity','verify','risk','report'];
export function companyInput(raw) {
  const {scene,confirmed}=obj(raw);
  if (!scenes.includes(scene)||confirmed!==true) fail('请确认本次企业查询和可能产生的费用。');
  const keyword=str(raw.keyword,scene==='fuzzy'?'搜索关键词':'企业全称',160);
  if(keyword.length<2||/[\p{Cc}\p{Cf}]/u.test(keyword))fail('请填写至少两个有效字符。');
  if(scene==='fuzzy')return {scene,keyword,pageIndex:fuzzyPageIndex(raw.pageIndex),confirmed:true};
  const companyName=scene==='search'?'':str(raw.companyName||keyword,'公司全称',160);
  if(scene!=='search'&&companyName.length<2)fail('请提供完整的企业名称。');
  const creditCode=scene!=='verify'?'':str(raw.creditCode??'','统一社会信用代码',18,false).toUpperCase();
  if((creditCode||scene==='verify')&&!/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(creditCode))fail('请核对 18 位统一社会信用代码。');
  return {scene,keyword:companyName||keyword,companyName,creditCode,confirmed:true};
}
export function providerCredentials(body,provider){
  function check(value){
    if(typeof value!=='string'||!/^[!-~]{6,512}$/.test(value.trim()))fail('请核对服务商凭据，去除空格和前缀。');
    return value.trim();
  }
  return {key:check(body.key),...(provider==='qcc'?{secret:check(body.secret)}:{})};
}
// A process-local cache bounds retention. Scope it to the same tenant, grant and credential revision.
export function companyQueries(query=queryQcc,now=Date.now) {
  const cache=new Map(),pending=new Map();
  const id=(scope,scene,keyword,creditCode,pageIndex)=>digest(JSON.stringify([
    scope,scene==='report'?'risk':scene,keyword,creditCode,scene==='fuzzy'?fuzzyPageIndex(pageIndex):null
  ]));
  function read(key){
    const hit=cache.get(key);
    if(hit?.expires>now())return hit.data;
    cache.delete(key);
  }
  return async function lookup({scope,input,credentials,reserve=()=>{},allowProfile=true}){
    const {scene,keyword,creditCode}=input;
    const key=id(scope,scene,keyword,creditCode,input.pageIndex);
    let data=read(key),cached=!!data;
    if(!data){
      let work=pending.get(key);
      if(!work){
        if(pending.size>=12)fail('查询繁忙，请稍候重试。',429);
        reserve();
        work=Promise.resolve().then(()=>query({...input,...credentials})).then(result=>{
          if(cache.size>=256)cache.delete(cache.keys().next().value);
          cache.set(key,{expires:now()+86400000,data:result});
          return result;
        }).finally(()=>pending.delete(key));
        pending.set(key,work);
      }else cached=true;
      data=await work;
    }
    const report={...data,scene,cached};
    if(scene==='report'&&allowProfile){
      const profile=read(id(scope,'identity',keyword,creditCode))||read(id(scope,'identity',keyword,''));
      if(profile)return {...mergeQccReport(report,profile),cached};
    }
    return report;
  };
}
