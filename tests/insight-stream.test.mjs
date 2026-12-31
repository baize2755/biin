import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arkChat,PLAN_MODEL} from '../desktop/ark-chat.mjs';
import {randomUUID} from 'node:crypto';
const key=randomUUID();
const event=(content,finish_reason=null)=>new TextEncoder().encode('data: '+JSON.stringify({choices:[{index:0,delta:{content},finish_reason}]})+'\n\n');
const messages=[{role:'user',content:'模拟摘要'}];
test('方舟流式接口 · 完整返回前拿到第一段，并验证固定模型、地址和失败关闭',async()=>{
 let first,complete,fetches=0;
 const received=new Promise(r=>{first=r});
 const fetcher=async(url,opts)=>{
   fetches++;assert.equal(url,'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions');
   const body=JSON.parse(opts.body);
   assert.equal(body.model,PLAN_MODEL);
   assert.equal(body.stream,true);
   return new Response(new ReadableStream({start(c){
     c.enqueue(event('先核对回款。'));
     complete=()=>{c.enqueue(event('再核对发票。','stop'));c.close()};
   }}),{headers:{'content-type':'text/event-stream'}});
 };
 const pending=arkChat({key,messages,fetcher,onChunk:first});
 assert.equal(await Promise.race([received,new Promise(r=>setTimeout(r,2000,'未收到首段').unref())]),'先核对回款。');
 complete();
 assert.equal((await pending).text,'先核对回款。再核对发票。');
 assert.equal(fetches,1);
});
test('流式接口 · 断流不重发，分段敏感内容不返回，不切换其他服务',async()=>{
 for(const pieces of [['不完整'],[key.slice(0,4),key.slice(4)]]){
   const seen=[];let calls=0;
   await assert.rejects(arkChat({key,messages,fetcher:async()=>{
     calls++;return new Response(Buffer.concat(pieces.map(x=>event(x))),{headers:{'content-type':'text/event-stream'}});
   },onChunk:chunk=>seen.push(chunk)}),/不完整|敏感/);
   assert.equal(calls,1);
   if(pieces.length===2)assert.deepEqual(seen,[]);
 }
});
