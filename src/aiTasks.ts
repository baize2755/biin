export type TaskStatus='queued'|'running'|'done'|'failed'|'cancelled';
type Spec={kind:'planner'|'receipt';title:string;input:any;draft?:any};
export type AITask=Omit<Spec,'kind'>&{kind:Spec['kind']|'naming'|'assessment';projectId?:string;progress?:string;id:string;status:TaskStatus;result?:any;error?:string;createdAt:number;updatedAt:number;startedAt?:number;seen?:boolean;position?:number;source?:string};
const route='/ledger/api/assistant/tasks',active=new Map<string,Promise<any>>(),entries=new Map<string,string>(),watching=new Map<string,Promise<any>>();
const event=()=>window.dispatchEvent(new Event('baice-tasks-change'));
export const openTaskList=()=>{window.dispatchEvent(new Event('baice-open-tasks'))};
async function request(query:string='',data?:any){
 const opts:any={cache:'no-store',signal:AbortSignal.timeout(18000)};
 if(data)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 let r:Response;
 try{r=await (window as any).filmledger.workspaceFetch(route+query,opts)}catch{throw Object.assign(Error('工作台连接中断，请在「AI 任务」查看处理进度。'),{offline:true})}
 const body=await r.json().catch(()=>null);
 if(!r.ok||!body)throw Object.assign(Error(body?.error||'暂时无法读取 AI 任务。'),{status:r.status});
 return body
}
export async function listTasks():Promise<AITask[]>{return (await request()).tasks}
function serial(id:string,op:()=>Promise<any>){
 const p=(active.get(id)||Promise.resolve()).catch(()=>{}).then(op);
 active.set(id,p);
 const cleanup=()=>{if(active.get(id)===p)active.delete(id)};
 p.then(cleanup,cleanup);return p
}
export function startTask(spec:Spec):{id:string;result:Promise<any>}{
 const id=crypto.randomUUID(),body=structuredClone({...spec,id,action:'start'});
 if(spec.kind==='receipt'&&spec.input.recordId)entries.set(id,spec.input.recordId);
 const created=serial(id,async()=>{await request('',body);event()});
 const result=created.then(()=>waitTask(id));
 result.catch(()=>{});
 return {id,result}
}
export async function getTask(id:string):Promise<AITask>{
 await active.get(id);
 return request('?id='+encodeURIComponent(id))
}
export function waitTask(id:string):Promise<any>{
 const old=watching.get(id);if(old)return old;
 const p=(async()=>{
  let attempts=0,offline=0;
  for(;;){
   let job:AITask;
   try{job=await getTask(id);offline=0}catch(e:any){
    if(!e.offline||++offline>3)throw e;
    await new Promise(r=>setTimeout(r,1800));continue
   }
   if(job.status==='done'){event();return job.result}
   if(job.status==='failed'||job.status==='cancelled'){event();throw Object.assign(Error(job.error||'任务已停止。'),{result:job.result,taskId:id})}
   await new Promise(r=>setTimeout(r,document.hidden?4000:attempts++<5?750:1700))
  }
 })();
 watching.set(id,p);
 const clear=()=>watching.delete(id);p.then(clear,clear);return p
}
export function saveTaskDraft(id:string,draft:any):Promise<void>{
 const data=structuredClone(draft);
 return serial(id,async()=>{await request('',{action:'draft',id,draft:data})})
}
export function removeTask(id:string):Promise<void>{
 return serial(id,async()=>{await request('',{action:'remove',id});entries.delete(id);event()})
}
export function taskAction(id:string,action:'cancel'|'seen'):Promise<void>{
 return serial(id,async()=>{await request('',{action,id});event()})
}
export async function closeEntryTasks(recordId:string){
 await Promise.allSettled([...entries].filter(([,rec])=>rec===recordId).map(([id])=>removeTask(id)));
 await request('',{action:'saved',recordId});event()
}
