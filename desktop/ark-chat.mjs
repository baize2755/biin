// Server-only. No caller-provided base URL, cross-provider fallback or raw upstream errors.
import OpenAI from './vendor/openai-sdk.mjs';
import {setTimeout as delay} from 'node:timers/promises';
export const PLAN_MODEL='ark-code-latest';
const baseURL='https://ark.cn-beijing.volces.com/api/plan/v3';
export function arkError(message,status=422){return Object.assign(new Error(message),{status,arkSafe:true})}
function describe(http,code,images,timeout){
 const label='Agent Plan';
 const prefix=label+' 请求未完成'+(http?'（HTTP '+http+'）':'')+'。';
 if(timeout)return arkError(label+'连接超时，已停止本次请求。请稍后重试。',504);
 if(http===401){
  if(code==='InvalidAccountStatus')return arkError(prefix+'方舟账号状态异常，请在控制台核对。',502);
  return arkError(prefix+'鉴权失败，请检查专属 API Key 和订阅状态。',502);
 }
 if(http===403)return arkError(prefix+'请检查模型权限、套餐有效期和账号状态。');
 if(http===429)return arkError(prefix+'请求过于频繁或额度已用完，请稍后重试或检查额度。',429);
 if(http>=500)return arkError(prefix+'上游服务暂不可用，请稍后重试。',502);
 if(images&&[400,404,415,422].includes(http))return arkError(prefix+'请检查图片格式，并确认方舟控制台所选模型支持图片。');
 if(http===400||http===404)return arkError(prefix+'请核对模型、接入点或消息格式。');
 return arkError(prefix+'请检查网络、模型权限和服务状态。',502);
}
async function bounded(res){
 if(!res.body)return res;
 let n=0;const parts=[];
 for await(const part of res.body){
  if((n+=part.length)>2097152)throw arkError('方舟响应过大，已停止本次读取。');
  parts.push(part);
 }
 return new Response(n?Buffer.concat(parts):null,{status:res.status,headers:res.headers});
}
function waitMillis(header,attempt){
 if(!header)return 400*2**attempt+Math.floor(Math.random()*100);
 const ms=/^\d+(\.\d+)?$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now();
 return Number.isFinite(ms)?Math.max(0,ms):500;
}
export async function arkChat({mode='agent_plan',key,messages,maxTokens,fetcher=fetch,timeout=90000,retries=2,cancel,responseFormat}){
 if(mode!=='agent_plan')throw arkError('此工作台只连接 Agent Plan。',409);
 const model=PLAN_MODEL;
 if(!key||!/^[\x21-\x7e]{10,512}$/.test(key))throw arkError('请填写有效的 Agent Plan 专属 API Key。',409);
 const images=messages.some(m=>Array.isArray(m.content)&&m.content.some(i=>i.type==='image_url'));
 const payload={model,messages,stream:false,...(responseFormat?{response_format:responseFormat}:{}),thinking:{type:'disabled'},...(maxTokens?{max_tokens:maxTokens}:{})};
 const cutOff=Date.now()+timeout;
 for(let attempt=0;attempt<=retries;attempt++){
  const left=cutOff-Date.now();
  if(left<=0)throw describe(0,null,images,true);
  if(cancel?.aborted)throw arkError('任务已停止。',409);
  const timer=AbortSignal.timeout(left),signal=cancel?AbortSignal.any([cancel,timer]):timer;
  let transportError,networkCode;
  const client=new OpenAI({
   baseURL,apiKey:key,organization:null,project:null,adminAPIKey:null,logLevel:'off',maxRetries:0,timeout:left,
   fetch:async (url,opts)=>{
    try{
     if(String(url)!==baseURL+'/chat/completions'||opts.method!=='POST')throw arkError('模型请求地址错误。');
     // Only these headers are needed by Ark. Never forward other SDK/environment credentials.
     const res=await fetcher(String(url),{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:opts.body,signal});
     return await bounded(res);
    }catch(e){networkCode=e?.cause?.code||e?.code;if(e?.arkSafe)transportError=e;throw e}
   }
  });
  try{
   const data=await client.chat.completions.create(payload,{signal});
   const item=data?.choices?.[0],text=item?.message?.content;
   if(item?.finish_reason!=='stop'||typeof text!=='string'||!text.trim())throw arkError('已收到模型响应，但输出不完整或为空。请缩短问题或切换模型。');
   if(text.includes(key))throw arkError('输出含敏感信息，已拦截。');
   const usage={};
   for(const name of ['prompt_tokens','completion_tokens','total_tokens'])if(Number.isSafeInteger(data.usage?.[name]))usage[name]=data.usage[name];
   return {text:text.trim(),model,usage};
  }catch(e){
   if(cancel?.aborted)throw arkError('任务已停止。',409);
   if(transportError)throw transportError;
   if(signal.aborted||e?.name==='APIConnectionTimeoutError')throw arkError('Agent Plan 请求超过 '+Math.ceil(timeout/1000)+' 秒，已停止等待。请稍后重试或减少参考资料。',504);
   if(['ENOTFOUND','EAI_AGAIN'].includes(networkCode))throw arkError('未能解析方舟服务地址，请检查工作台所在电脑的网络和 DNS。',502);
   if(['UND_ERR_CONNECT_TIMEOUT','ETIMEDOUT','ECONNREFUSED','ECONNRESET','UND_ERR_SOCKET','ENETUNREACH'].includes(networkCode))throw arkError('无法与方舟保持连接，请检查工作台所在电脑的网络或代理后重试。',502);
   if(/CERT|TLS/.test(networkCode||''))throw arkError('无法验证方舟服务证书，请检查电脑时间及网络证书。',502);
   if(e?.arkSafe)throw e;
   const http=Number(e?.status)||0,timeoutHit=signal.aborted||e?.name==='APIConnectionTimeoutError';
   const issue=String(e?.error?.param||'')+' '+String(e?.error?.message||'');
   if([400,422].includes(http)&&payload.response_format&&/response_format|json_schema|json_object|structured.output/i.test(issue)){
    if(payload.response_format.type==='json_schema')payload.response_format={type:'json_object'};
    else delete payload.response_format;
    // Same endpoint, only after an explicit unsupported-format rejection.
    // validatePlanResponse always checks the same schema before any mapping.
    attempt--;continue;
   }
   // An explicit rejection of this option is safe to resend without it.
   if(http===400&&payload.thinking&&/thinking/i.test(String(e?.error?.param||'')+' '+String(e?.error?.message||''))&&/unsupported|not support|unknown|不支持|未知/i.test(String(e?.error?.message||''))){
    delete payload.thinking;attempt--;continue;
   }
   const wait=waitMillis(e?.headers?.get?.('retry-after'),attempt);
   // Never replay an ambiguous timeout or a credential/permission failure.
   if(!timeoutHit&&attempt<retries&&(http===429||[500,502,503,504].includes(http))&&wait<=5000&&Date.now()+wait<cutOff){
    await delay(wait);continue;
   }
   throw Object.assign(describe(http,e?.code||e?.error?.code,images,timeoutHit),{upstreamStatus:http});
  }
 }
}
