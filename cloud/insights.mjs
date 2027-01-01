import {answerFacts} from './insight-facts.mjs';
import {has,scopedStaff} from './agency-authority.mjs';
import {obj,str,digest,fail,number} from '../network/protocol.mjs';

const MODULES=['calendar','projects','leads','pitch','money','tax'];
const sensitive=new Set(['money','tax','pitch']);
const empty=()=>({revision:0,enabled:false,financial:false,modules:['calendar','projects','leads']});
const admin=a=>a?.source==='local'&&a.isWorkspaceOwner&&a.roles?.includes('admin')&&!scopedStaff(a)&&
  ['accounts.manage','settings.manage','finance.read','procurement.approve','project.read'].every(p=>has(a,p));
const fingerprint=a=>digest(JSON.stringify([a.id,a.isWorkspaceOwner,a.roles,a.permissions,a.assignedProjects]));
const interrupted='方舟未完成分析，已保留工作台核对结果。请核对连接和服务额度。';
const scopeLabel={calendar:'排期',projects:'项目',leads:'线索',pitch:'共担',money:'收支',tax:'税务'};
const local='工作台核对 · 未调用外部模型';
function provenance(job){
  if(!job.binding)return {analysisState:'local',used:job.reply.used};
  const via=job.origin==='hub'?'经柏应中台':'工作台直连';
  const [analysisState,detail]=job.canceled?['stopped','分析已停止']:
    job.warning?['failed','分析未完成']:job.running?['running',job.text?'正在回复':'正在请求']:['complete','已回复'];
  return {analysisState,used:'工作台核对 · 火山方舟 '+detail+'（'+via+'）'};
}
// Highlight decisions are deterministic on the private workspace. A generated
// reply cannot manufacture figures, switch a scope or choose financial cards.
function highlights({cards=[],topic,stats,summary,lines}){
  if(!cards.length)return [];
  if(topic==='projects'&&(!stats?.项目数||!stats?.未完成节点&&!stats?.已完成节点))return [];
  if(topic==='calendar'&&!stats?.本人确认&&!stats?.本人暂占&&!stats?.工作室其他安排&&!stats?.提醒或已完成)return [];
  if(topic==='leads'&&!lines.length&&/未找到|没有|样本不足/.test(summary))return [];
  const meaningful=c=>!['未排期','待核对',''].includes(c.value)&&
    !/^(?:¥\s*)?0(?:\.0+)?\s*(?:项|笔|份|个|次|条|天|%)?$/.test(c.value);
  if(!cards.some(meaningful))return [];
  return cards.filter((c,i)=>meaningful(c)||i===0&&c.kind==='amount'||
    c.kind==='count'&&c.detail&&/(?:已登记|另有)\s*[1-9]\d*\s*项/.test(c.detail)).slice(0,4);
}
const invalid=()=>fail('账号或授权已变化，请重新提问。',403);
const idOf=value=>{
  const v=str(value,'会话编号',84);
  if(!/^[\w-]{12,84}$/.test(v))fail('请重新打开助手。');
  return v;
};
export function sourceInfo(info,billing){
  const hub=info.origin==='hub',g=billing?.grants,rate=g?.billing||billing?.billing;
  const points=rate?.free?0:rate?.rates?.doubao;
  const fee=hub?Number.isInteger(points)?points===0?'当前免扣点':'成功一次 '+points+' 点':'按服务点与订单中的授权计费':'按自有 Agent Plan 套餐计量';
  const limit=hub&&Number.isInteger(g?.doubao)?' · 今日 '+(g.usedDoubao||0)+' / '+g.doubao+' 次':'';
  return {origin:info.origin,ready:!!info.configured,source:hub?'经柏应中台发送至火山方舟 Agent Plan':'由工作台直连火山方舟 Agent Plan',
    charge:fee+limit,model:info.model||'ark-code-latest'};
}

export function createInsights({store,standalone=true,calendar,readPitch,connection,status,terms,explain,clock=Date.now}){
  const db=store.sqlite;
  db.exec('CREATE TABLE IF NOT EXISTS agency_insight_preferences(owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, binding TEXT NOT NULL, data TEXT NOT NULL)');
  const jobs=new Map(),requests=new Map();
  const owner=a=>standalone&&admin(a);
  const preferences=a=>{
    const row=owner(a)&&db.prepare('SELECT * FROM agency_insight_preferences WHERE owner=?').get(a.id);
    if(!row)return empty();
    const values=JSON.parse(row.data);
    const changed=values.enabled&&(!row.binding||row.binding!==connection());
    return {...values,revision:row.revision,enabled:!!values.enabled&&!changed,changed:!!changed};
  };
  const finish=(j,error='')=>{
    if(error)j.warning=error;
    j.running=false;
    j.wake?.(); clearTimeout(j.idle);
  };
  const cancel=(j,clear=false)=>{
    if(!j)return;
    if(j.running)j.controller.abort();
    j.canceled=true;
    finish(j);
    if(clear){clearTimeout(j.expires);j.text='';j.reply=null;j.context={};jobs.delete(j.id)}
  };
  const stopAll=()=>{for(const j of jobs.values())cancel(j,true)};
  function sweep(){
    for(const j of jobs.values())if(clock()-j.at>10*60*1000)cancel(j,true);
    for(const [id,r] of requests)if(clock()-r.at>15*60*1000)requests.delete(id);
  }
  function idle(j){
    clearTimeout(j.idle);
    if(!j.running)return;
    j.idle=setTimeout(()=>cancel(j),25000);
    j.idle.unref();
  }
  const permitted=(a,job)=>!!a&&a.source==='local'&&job.fp===fingerprint(a);
  function checkJob(actor,job){
    if(!job||!permitted(actor,job)){cancel(job,true);invalid()}
    if(job.binding){
      const pref=preferences(actor);
      if(!pref.enabled||pref.revision!==job.revision||connection()!==job.binding){cancel(job,true);invalid()}
    }
  }
  const policy=async(actor,verify)=>{
    if(!owner(actor))return {...empty(),canManage:false};
    const meta=await terms(actor);
    const current=await verify();
    if(!owner(current)||current.id!==actor.id)invalid();
    return {...preferences(current),canManage:true,...sourceInfo(status(),meta)};
  };
  async function handle({actor,session,body,verify}){
    if(!session||actor?.source!=='local'||!['finance.read','project.read','sales.read'].some(key=>has(actor,key)))restricted();
    const scope=digest(session);
    const {action}=obj(body);
    sweep();
    if(action==='settings')return policy(actor,verify);
    if(action==='configure'){
      if(!owner(actor))restricted();
      const current=await verify();
      if(!owner(current)||fingerprint(current)!==fingerprint(actor))invalid();
      const prior=preferences(current);
      if(number(body.revision,'设置版本')!==prior.revision)fail('设置已变化，请重新核对。',409);
      if(typeof body.enabled!=='boolean'||typeof body.financial!=='boolean'||
         !Array.isArray(body.modules)||body.modules.some(m=>!MODULES.includes(m)))fail('请核对经营问答选项。');
      const enabled=body.enabled,financial=enabled&&body.financial;
      if(enabled&&(!status().configured||!connection()||body.origin!==status().origin))
        fail('请核对当前服务来源并重新开启。',409);
      const modules=[...new Set(body.modules)].filter(m=>!sensitive.has(m)||financial);
      if(enabled&&!modules.length)fail('至少选择一个可分析的模块。');
      const next={enabled,financial,modules};
      db.prepare('INSERT OR REPLACE INTO agency_insight_preferences VALUES (?,?,?,?)')
        .run(actor.id,prior.revision+1,enabled?connection():'',JSON.stringify(next));
      stopAll();
      return policy(current,verify);
    }
    if(action==='resume'){
      const current=await verify();
      const valid=Array.isArray(body.ids)&&body.ids.length>0&&body.ids.length<=24&&body.ids.every(k=>{
        const j=jobs.get(scope+':'+idOf(k));
        if(!j||!j.reply)return false;
        checkJob(current,j);
        return true;
      });
      return {valid};
    }
    if(action==='forget'){
      for(const j of jobs.values())if(j.scope===scope)cancel(j,true);
      return {cleared:true};
    }
    const requestId=idOf(body.id),id=scope+':'+requestId;
    const job=jobs.get(id);
    if(action==='stop'){
      cancel(job);
      return {done:true,stopped:true};
    }
    if(action==='read'){
      if(!job)fail('会话已过期，请重新提问。',404);
      checkJob(actor,job);
      const offset=number(body.offset??0,'读取进度',0,16000);
      if(job.running&&offset===job.text.length){
        if(job.wake)fail('正在等待回复，请稍后再试。',409);
        await new Promise(r=>{
          const done=()=>{clearTimeout(timer);job.wake=null;r()};
          const timer=setTimeout(done,1200);job.wake=done;
        });
      }
      checkJob(await verify(),job);
      if(jobs.get(id)!==job)invalid();
      idle(job);
      if(offset>job.text.length)fail('进度已变化。',409);
      return {chunk:job.text.slice(offset),offset:job.text.length,done:!job.running,stopped:!!job.canceled,warning:job.warning||'',...provenance(job)};
    }
    if(action!=='ask')fail('没有此助手操作。');
    const text=str(body.text,'问题',600);
    const input=obj(body.context||{}),context={};
    for(const key of ['projectId','leadId','page'])if(input[key])context[key]=str(input[key],'当前范围',120);
    if(input.pitch)context.pitch={id:str(input.pitch.id,'线索编号',100),audience:input.pitch.audience==='network'?'network':'local'};
    const hash=digest(JSON.stringify([text,context,body.previous,body.analyze]));
    if(requests.has(id)){
      if(!job||hash!==requests.get(id).hash)fail('这次提问已处理，请使用新的问题编号。',409);
      checkJob(actor,job);
      if(!job.reply)fail('正在读取，请稍后重试。',409);
      return {...job.reply,running:job.running,analysis:job.text,warning:job.warning||'',...provenance(job)};
    }
    const prior=body.previous?jobs.get(scope+':'+idOf(body.previous)):null;
    if(prior)checkJob(actor,prior);
    if(body.previous&&!prior&&!context.projectId&&!context.pitch)fail('上次问题的范围已过期，请重新说明日期或项目。',409);
    const busy=[...jobs.values()].filter(j=>j.scope===scope);
    if(busy.filter(j=>j.running||!j.reply).length>=2||[...requests.entries()].filter(([k,r])=>k.startsWith(scope+':')&&clock()-r.at<60_000).length>=45)
      fail('提问较频繁，请稍后再试。',429);
    if(busy.length>=24)cancel(busy.find(j=>!j.running&&j.reply),true);
    if(jobs.size>=256)fail('助手正在处理较多请求，请稍后再试。',429);
    const j={id,scope,at:clock(),fp:fingerprint(actor),controller:new AbortController(),text:'',running:false};
    jobs.set(id,j);requests.set(id,{hash,at:j.at});
    j.expires=setTimeout(()=>cancel(j,true),10*60*1000);
    j.expires.unref();
    try{
      const facts=await answerFacts({actor,store,text,context,prior:prior?.context,calendar:()=>calendar(actor),readPitch:body=>readPitch(actor,body)});
      checkJob(await verify(),j);
      if(j.canceled||jobs.get(id)!==j)invalid();
      const {stats,context:next,analyze,requiredModules=[facts.topic],...reply}=facts;
      j.context=next;
      const pref=preferences(actor);
      const missing=requiredModules.filter(m=>!pref.modules.includes(m)||sensitive.has(m)&&!pref.financial);
      const canAnalyze=!!stats&&owner(actor)&&pref.enabled&&!missing.length&&!!status().configured;
      j.reply={...reply,cards:highlights(facts),id:requestId,canAnalyze,canManage:owner(actor),running:false,
        analysisState:'local',used:local};
      if(stats&&canAnalyze&&(body.analyze===true||analyze&&body.analyze!==false)){
        j.binding=connection();j.revision=pref.revision;j.origin=status().origin;
        checkJob(await verify(),j);
        if(j.canceled||!j.binding)invalid();
        j.running=true;
        j.reply.running=true;
        Object.assign(j.reply,provenance(j));
        j.reply.shared=Object.entries(stats).map(([k,v])=>k+' · '+v);
        const signal=j.controller.signal;
        idle(j);
        const deliver=async chunk=>{
          if(signal.aborted||jobs.get(id)!==j)invalid();
          checkJob(await verify(),j);
          if(signal.aborted||typeof chunk!=='string'||j.text.length+chunk.length>16000)invalid();
          j.text+=chunk;
          j.wake?.();
        };
        // No model instruction or observation comes from a client-supplied record.
        // The fixed advice section cannot change a verified fact or launch an action.
        void Promise.resolve().then(async()=>{
          checkJob(await verify(),j);
          if(signal.aborted)invalid();
          await explain({facts:stats,cancel:signal,onChunk:deliver});
          if(signal.aborted)return;
          checkJob(await verify(),j);
          if(!j.text.trim())throw Error('Empty analysis');
          finish(j);
        }).catch(()=>{if(!signal.aborted)finish(j,interrupted)});
      }else if((analyze||body.analyze===true)&&!canAnalyze&&owner(actor)){
        j.reply.used+='。'+(!stats?'暂无足够的汇总数据。':pref.changed?'服务来源已变更，请在设置中重新确认。':
          !pref.enabled?'可在问答设置中开启智能分析。':missing.length?'未授权分析'+missing.map(m=>scopeLabel[m]).join('、')+'，请在问答设置中核对范围。':
          '当前方舟连接不可用，请核对服务来源。');
      }
      return j.reply;
    }catch(e){cancel(j,true);throw e}
  }
  function restricted(){fail('请使用有权限的工作台账号。',403)}
  return {handle,stopAll,busy:()=>Array.from(jobs.values()).some(j=>j.running)};
}
