// Short-lived stream rendezvous over the existing signed JSON channel.
// A single upstream operation owns the quota reservation and settlement.
// Chunks, prompts and credentials are never written to the job table.
import {digest,fail,number} from './protocol.mjs';

export function providerStreams(){
  const jobs=new Map();
  function stop(job){
    job.controller.abort(); job.text=''; job.wake?.();
  }
  function expire(id,job){
    clearTimeout(job.timer);
    job.timer=setTimeout(()=>{
      if(jobs.get(id)!==job)return;
      if(!job.done)stop(job);
      jobs.delete(id);
    },job.done?60_000:25_000);
    job.timer.unref();
  }
  return async function flow({code,body,currentKey,run}){
    const {token,action}=body;
    if(typeof token!=='string'||!/^[\w-]{20,80}$/.test(token))fail('请核对本次会话编号。');
    const id=code+'/'+token;
    let job=jobs.get(id);
    if(job&&job.key!==currentKey) fail('工作室已变化。',403);
    if(action==='stream'){
      const fp=digest(JSON.stringify(body.input??{}));
      if(job&&job.fp!==fp)fail('请重新发起分析。',409);
      if(!job){
        if(jobs.size>=512||Array.from(jobs.values()).filter(v=>v.code===code).length>=32)fail('请稍后再试。',429);
        job={code,key:currentKey,fp,text:'',done:false,controller:new AbortController()};
        jobs.set(id,job);
        const hook={
          authorize:check=>{job.check=check},
          cancel:job.controller.signal,
          onChunk:piece=>{
            if(job.controller.signal.aborted)fail('已停止分析。',409);
            job.check();
            if(typeof piece!=='string'||job.text.length+piece.length>16000)fail('回复长度异常。',422);
            job.text+=piece;
            job.wake?.();
          }
        };
        run(hook).then(out=>{
          if(!job.controller.signal.aborted){
            if(!job.text)job.text=out.text;
            job.usage=out.usage;
          }
        }).catch(error=>{
          job.error=error?.status>=400&&error.status<500?error:{status:422,message:'分析未完成。'};
          job.text='';
        }).finally(()=>{job.done=true;job.wake?.();expire(id,job)});
      }
    }
    if(!job)fail('分析已过期，请重新提问。',404);
    if(action==='streamCancel'){
      stop(job);
      return {stopped:true};
    }
    const verify=()=>{
      if(job.controller.signal.aborted)fail('分析已停止。',409);
      if(job.error)fail(job.error.message,job.error.status);
      try{job.check?.()}catch(error){stop(job);throw error}
    };
    verify();
    const offset=number(body.offset??0,'读取位置',0,16000);
    if(offset>job.text.length)fail('读取进度已变化。',409);
    if(!job.done&&job.text.length===offset&&action==='streamRead'){
      if(job.wake)fail('正在读取，请稍候。',409);
      await new Promise(resolve=>{
        const end=()=>{clearTimeout(timer);job.wake=null;resolve()};
        const timer=setTimeout(end,1200);
        job.wake=end;
      });
    }
    verify();
    expire(id,job);
    return {chunk:job.text.slice(offset),offset:job.text.length,done:job.done,...(job.done?{usage:job.usage}:{})};
  };
}

