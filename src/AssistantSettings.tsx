import {useEffect,useRef,useState} from 'react';
import {Sparkles,ChevronRight,CheckCircle2,KeyRound,RefreshCw,ShieldCheck} from 'lucide-react';

import {InsightSettings} from './InsightPanel';

type Status={model:string;origin?:string;configured:boolean;mode:'agent_plan';error?:string;tested?:boolean;available:boolean};
type Action='save'|'test'|'clear';
async function invoke(data?:Record<string,unknown>):Promise<Status>{
 const res=await (window as any).filmledger.workspaceFetch('/ledger/api/assistant/'+(data?'config':'status'),
  data?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
 const dto=await res.json().catch(()=>null);
 if(!res.ok||!dto)throw Error(dto?.error||'连接暂时不可用，请稍后再试。');
 return dto;
}
function broadcast(s:Status){
 (window as any).BAICE_AI=s.configured;
 window.dispatchEvent(new CustomEvent('baice-ai-changed',{detail:s.configured}));
}
export default function AssistantSettings(){
 const [status,setStatus]=useState<Status>(),[error,fail]=useState(''),[message,say]=useState(''),[editing,edit]=useState(false),[busy,run]=useState<Action>();
 const input=useRef<HTMLInputElement>(null),lock=useRef(false);
 useEffect(()=>{
  let alive=true;
  let revision=0;
  function refresh(){
   const current=++revision;
   invoke().then(s=>{if(alive&&current===revision){setStatus(s);broadcast(s);fail('');say('');edit(false)}}).catch(e=>{if(alive&&current===revision)fail(e.message)});
  }
  refresh();window.addEventListener('biin-doubao-source',refresh);
  return()=>{alive=false;window.removeEventListener('biin-doubao-source',refresh)};
 },[]);
 async function act(action:Action){
  if(lock.current)return;
  const key=input.current?.value.trim();
  if(action==='save'&&!key){input.current?.focus();fail('请输入专属 API Key。');return}
  if(action==='clear'&&!confirm('停用豆包并清除本工作台保存的连接？项目和已生成的草稿都会保留。'))return;
  lock.current=true;run(action);say('');fail('');
  try{
   const response=invoke(action==='save'?{action,key}:{action,confirmed:true});
   if(input.current)input.current.value='';
   const s=await response;
   setStatus(s);broadcast(s);edit(false);window.dispatchEvent(new Event('biin-doubao-local'));
   say(action==='clear'?'已停用，原有资料不变。':action==='save'?'已连接并加密保存，新材料会自动识别。':'连接正常，已收到模型回复。');
  }catch(e:any){fail((e.message||'连接未完成。')+(action==='save'&&status?.configured?' 原连接仍保留。':''))}
  finally{run(undefined);lock.current=false}
 }
 const ready=status?.configured,hub=status?.origin==='hub';
 return <details className="w31-entry wa33" id="assistant-settings" onToggle={e=>{if(!e.currentTarget.open){if(input.current)input.current.value='';edit(false)}}}>
   <summary><span><Sparkles size={17}/>豆包助手</span><small>{hub?(ready?'柏应中台 · 按授权使用':'柏应中台 · 待核对'):ready?'已连接 · 自动识别':status?'连接 Agent Plan':error?'请检查连接':'读取中…'}</small><ChevronRight size={16}/></summary>
   <div className="wa33-body">
    <InsightSettings/>
    <section className="wa33-panel wa34-plan">
     <div className="wa33-header"><h3>{ready?<CheckCircle2 size={18}/>:<KeyRound size={18}/>}火山方舟 Agent Plan</h3>
     <span className="wa33-label">{ready?'已启用':hub?'待核对':'仅用订阅接口'}</span></div>
     {hub&&status?.error&&<p role="status">{status.error} 请在「企业核验与服务来源」查看。</p>}
     {hub?<p>工作台经柏应中台使用豆包，自动识别与预算中的文字、图片等会经过中台。可在「企业核验与服务来源」查看授权和额度，或切回工作台自有来源后管理自有密钥。</p>:<>
     <p>连接一次，整理线索、做项目方案、上传合同或票据时，豆包会自动处理相关文字和图片。草稿由你核对，委托和入账仍需确认。</p>
     {status&&(!ready||editing)&&<form className="wa34-connect" onSubmit={e=>{e.preventDefault();void act('save')}} autoComplete="off">
      <label htmlFor="wa34-api">Agent Plan 专属 API Key</label>
      <div><input ref={input} type="password" autoComplete="new-password" spellCheck={false} required maxLength={512} id="wa34-api" disabled={!!busy} placeholder="粘贴专属 API Key"/>
       <button type="submit" className="button primary" disabled={!!busy}>{busy==='save'?'正在验证…':'连接并保存'}</button>
       {ready&&<button type="button" className="button" disabled={!!busy} onClick={()=>{edit(false);fail('')}}>取消</button>}</div>
     </form>}
     {ready&&!editing&&<div className="wa33-line">
      <small>模型由方舟控制台设置 · {status?.model}</small>
      <div className="wa33-actions">
       <button type="button" className="button" disabled={!!busy} onClick={()=>void act('test')}><RefreshCw size={14}/>{busy==='test'?'测试中…':'测试连接'}</button>
       <button type="button" className="button" disabled={!!busy} onClick={()=>{edit(true);say('');fail('')}}>更换密钥</button>
       <button type="button" className="button" disabled={!!busy} onClick={()=>void act('clear')}>停用</button>
      </div>
     </div>}
     </>}
     {(error||status?.error)&&<p role="alert">{error||status?.error}</p>}
     {message&&<p role="status">{message}</p>}
     {!hub&&<small className="wa33-hint"><ShieldCheck size={16}/><span>只连接 Agent Plan，不切换到按量接口。密钥在本工作台加密保存，不与伙伴共享。请确认材料可发送给方舟。图片识别需所选模型支持视觉。</span></small>}
    </section>
   </div>
 </details>;
}
