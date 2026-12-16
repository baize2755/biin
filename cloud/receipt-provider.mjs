// The ledger forwards account auth, never a model API key, to the existing AI service.
const fail=(message,status=502)=>Object.assign(Error(message),{status});
export function createReceiptProvider(ai,{bridgeToken='',fetchImpl=fetch}={}){
 const base=ai.replace(/\/$/,'');
 async function call(route,body,headers={},worker=false){
  const forwarded={...(headers.cookie?{Cookie:headers.cookie}:{}),...(headers.authorization?{Authorization:headers.authorization}:{}),...(headers['x-csrf-token']?{'X-CSRF-Token':headers['x-csrf-token']}:{}),...(body?{'Content-Type':'application/json'}:{})};
  if(worker)forwarded['X-Ledger-Bridge']=bridgeToken;
  let response;try{response=await fetchImpl(base+route,{method:body?'POST':'GET',headers:forwarded,redirect:'error',signal:AbortSignal.timeout(body?100000:5000),...(body?{body:JSON.stringify(body)}:{})})}catch{throw fail('小柏视觉服务暂不可达或识别超时；附件已保留，请稍后重试',503);}
  let value;try{value=await response.json()}catch{throw fail('小柏视觉服务返回异常；附件已保留');}
  if(!response.ok){const safe=[401,403,409,429].includes(response.status);throw fail(safe&&typeof value?.error==='string'?value.error.slice(0,240):'豆包识别未完成，请检查小柏的图片模型、额度或网络；附件已保留',response.status);}
  return value;
 }
 const imagePayload=images=>({images:images.map(image=>({mime:image.mime,data:image.bytes.toString('base64')}))});
 return {
  async status(headers){const value=await call('/api/integrations/ledger/receipt-status',undefined,headers);if(typeof value?.configured!=='boolean'||typeof value?.model!=='string'||typeof value?.connection_id!=='string')throw fail('小柏版本尚未支持统一票据识别，请部署本次完整整合包',409);return value;},
  recognize(images,{headers}={}){return call('/api/integrations/ledger/receipts',imagePayload(images),headers);},
  recognizeAsWorker(images){return call('/internal/ledger/external-receipt',imagePayload(images),{},true);}
 };
}
