import crypto from 'node:crypto';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
export function createContactRecognition(ai,{fetchImpl=fetch,now=Date.now}={}){
 const cache=new Map(),pending=new Map();
 return async(input,headers={},actor='')=>{
  const text=input?.text;if(typeof text!=='string'||!text.trim()||text.length>16000)throw fail('请粘贴1至16000字的往来方资料');
  const key=crypto.createHash('sha256').update(actor+'\0'+text).digest('hex');
  for(const[k,v]of cache)if(v.expires<now())cache.delete(k);
  const old=cache.get(key);if(old){if(old.error)throw fail(old.error,old.status);return {...old.value,cached:true};}
  if(pending.has(key))return pending.get(key);
  if(pending.size>=2)throw fail('正在识别其他资料，请稍后再试',429);
  const task=(async()=>{try{
   const forwarded={'Content-Type':'application/json',...(headers.cookie?{Cookie:headers.cookie}:{}),...(headers.authorization?{Authorization:headers.authorization}:{}),...(headers['x-csrf-token']?{'X-CSRF-Token':headers['x-csrf-token']}:{})};
   const response=await fetchImpl(ai+'/api/integrations/ledger/contacts',{method:'POST',headers:forwarded,body:JSON.stringify({text}),redirect:'error',signal:AbortSignal.timeout(100000)});
   let value;try{value=await response.json();}catch{throw fail('识别响应不完整，原资料已保留',502);}
   if(!response.ok)throw fail(response.status===404?'请先部署配套云端升级包以启用豆包往来方识别':value.error||'豆包识别未完成',response.status===404?409:response.status);
   if(value.ok!==true||!value.fields||Array.isArray(value.fields)||typeof value.fields!=='object')throw fail('识别结果格式不正确，原资料已保留',502);
   if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(key,{value,expires:now()+600000});return value;
  }catch(error){const message=String(error.message||'识别连接中断').slice(0,240);if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(key,{error:message,status:error.status||502,expires:now()+60000});throw fail(message,error.status||502);}
  finally{pending.delete(key);}})();pending.set(key,task);return task;
 };
}
