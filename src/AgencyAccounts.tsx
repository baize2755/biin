import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Building2, Check, ChevronRight, CircleAlert, Copy, Fingerprint, KeyRound, Link2, LoaderCircle,
  LockKeyhole, Plus, Power, RefreshCw, RotateCcw, Search, ShieldCheck, UserRound, UsersRound, X,
} from "lucide-react";

type Override = "allow" | "deny";
type State = "pending" | "active" | "disabled";
type Account = {
  id:string; username:string; displayName:string; roles:string[];
  overrides:Record<string,Override>; permissions?:string[]; effectivePermissions:string[];
  assignedProjects?:string[]|"all"; clientIds:string[]; supplierIds:string[]; status:State; createdAt?:string; updatedAt?:string;
};
type Preset = {id:string;label:string;permissions:string[];scope:"internal"|"client"|"supplier"|"staff"};
type Permission = {staff?:boolean;id:string;label:string;group:string;description?:string};
type Contact = {id:string;name:string;role:string};
type Data = {
  ok:boolean; actorId:string; accounts:Account[]; rolePresets:Preset[]; permissionCatalog:Permission[];
  projects?:Array<{id:string;name:string;code:string;status?:string}>; contacts:Contact[]; bootstrap?:{id:string;displayName:string;immutable:boolean}; activationTtlSeconds:number;
};
type Command = {action:string;id?:string;[key:string]:unknown};
type Outcome = {ok:boolean;account?:Account; activationToken?:string; activationExpiresAt?:string; error?:string};
type AccountCloud = {list():Promise<Data>;command(x:Command):Promise<Outcome>};
type WindowAccounts = Window & {filmledger?:{accounts?:AccountCloud}};
type Props = {onChanged?:()=>void};
type Editor = {account:Account|null};
type Reveal = {link:string;displayName:string;expiresAt?:string};
type Confirmation = {account:Account;action:"reset"|"disable"|"enable"|"revoke_sessions";label:string;description:string};
const STATE:Record<State,string>={pending:"待激活",active:"已启用",disabled:"已停用"};
const GROUP_LABEL:Record<string,string>={
  accounts:"账号管理",sales:"客户与销售",project:"项目制作",procurement:"供应商与采购",
  delivery:"交付验收",finance:"财务",settings:"系统设置",portal:"外部门户",
};
const PERMISSION_LABEL:Record<string,string>={
  "accounts.manage":"管理账号及权限","sales.read":"查看销售与客户","sales.write":"编辑商机与报价","sales.approve":"审批报价与赢单",
  "project.read":"查看项目","project.write":"编辑项目","procurement.read":"查看采购","procurement.write":"编辑采购","procurement.approve":"审批采购",
  "delivery.read":"查看交付","delivery.write":"编辑交付","delivery.approve":"审核交付","finance.read":"查看财务","finance.write":"处理财务",
  "settings.manage":"管理系统设置","portal.supplier":"进入供应商门户","portal.client":"进入客户门户",
};
const DATE=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",dateStyle:"medium",timeStyle:"short"});
const date=(v?:string)=>{if(!v)return "—";const d=new Date(v);return Number.isFinite(d.getTime())?DATE.format(d):"—";};
function api(){
  const accountCloud=(window as WindowAccounts).filmledger?.accounts;
  if(!accountCloud?.list||!accountCloud?.command)throw Error("账号管理需要连接柏策work 云端工作台。");
  return accountCloud;
}
function Button({children,onClick,primary=false,disabled=false,busy=false,type="button"}:{children:ReactNode;onClick?:()=>void;primary?:boolean;disabled?:boolean;busy?:boolean;type?:"button"|"submit"}){
  return <button className={`aacc-button${primary?" aacc-primary":""}`} type={type} onClick={onClick} disabled={disabled||busy}>{busy&&<LoaderCircle size={15} className="aacc-spin"/>}{children}</button>;
}
function Alert({children}:{children:ReactNode}){return <p className="aacc-error" role="alert"><CircleAlert size={17}/>{children}</p>;}
function IconButton({label,onClick,disabled=false,children}:{label:string;onClick:()=>void;disabled?:boolean;children:ReactNode}){
  return <button type="button" className="aacc-icon-button" onClick={onClick} aria-label={label} title={label} disabled={disabled}>{children}</button>;
}
function Dialog({title,desc,close,locked=false,wide=false,children}:{title:string;desc?:string;close:()=>void;locked?:boolean;wide?:boolean;children:ReactNode}){
  const node=useRef<HTMLDialogElement>(null);
  useEffect(()=>{node.current?.showModal();},[]);
  return <dialog ref={node} className={`aacc-dialog ${wide?"aacc-wide":""}`} aria-label={title} onCancel={(e)=>{e.preventDefault();if(!locked)close();}}>
    <header><div><h3>{title}</h3>{desc&&<p>{desc}</p>}</div><IconButton label="关闭窗口" onClick={close} disabled={locked}><X size={20}/></IconButton></header>
    {children}
  </dialog>;
}
function Blank({title,subtitle}:{title:string;subtitle:string}){
  return <div className="aacc-empty"><span><UsersRound size={24}/></span><strong>{title}</strong><p>{subtitle}</p></div>;
}
function uniqueSelected(ids:string[],id:string,checked:boolean){return checked?[...new Set([...ids,id])]:ids.filter(x=>x!==id);}
function PermissionGroup({title,rows,defaults,overrides,effective,valid,hasInternal,change,restore}:{title:string;rows:Permission[];defaults:Map<string,string[]>;overrides:Record<string,Override>;effective:Set<string>;valid:Set<string>;hasInternal:boolean;change:(id:string,on:boolean)=>void;restore:(id:string)=>void}){
  return <fieldset className="aacc-permission-group"><legend>{title}</legend>
    {rows.map(p=>{
      const defaultFrom=defaults.get(p.id)||[];
      const state=overrides[p.id];
      const forbidden=!hasInternal&&!p.id.startsWith("portal.");
      const awaitingScope=p.id.startsWith("portal.")&&effective.has(p.id)&&!valid.has(p.id);
      return <div className="aacc-permission" key={p.id}><label>
        <input type="checkbox" checked={effective.has(p.id)&&!forbidden} disabled={forbidden} onChange={e=>change(p.id,e.target.checked)}/>
        <span><strong>{p.label||PERMISSION_LABEL[p.id]||p.id}</strong><small>{forbidden?"需选择内部角色":awaitingScope?"需要先绑定组织":p.description|| (defaultFrom.length?`角色默认 · ${defaultFrom.join("、")}`:"角色默认未开放")}</small></span>
      </label><div className="aacc-permission-side">
        <span className={`aacc-source ${state==="allow"?"aacc-allow":state==="deny"?"aacc-deny":""}`}>{state==="allow"?"单独允许":state==="deny"?"单独禁止":"沿用角色"}</span>
        {state&&<button className="aacc-text" type="button" onClick={()=>restore(p.id)} aria-label={`恢复 ${p.label||PERMISSION_LABEL[p.id]||p.id} 的角色默认`}>恢复默认</button>}
      </div></div>;
    })}
  </fieldset>;
}
function ScopePicker({type,active,contacts,ids,change}:{type:"client"|"supplier";active:boolean;contacts:Contact[];ids:string[];change:(ids:string[])=>void}){
  const [q,setQ]=useState("");
  const label=type==="client"?"客户":"供应商";
  const selected=new Set(ids);
  const visible=contacts.filter(c=>c.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
  const unknown=ids.filter(id=>!contacts.some(c=>c.id===id));
  return <fieldset className="aacc-scope"><legend><Building2 size={14}/>{label}范围</legend>
    {!active&&<p>当前未开放{label}门户。下方已选范围不会授予访问权。</p>}
    {active&&!contacts.length&&<p>尚未登记{label}，请先到原合作方目录添加。</p>}
    {!!contacts.length&&<label className="aacc-scope-search"><Search size={14}/><input type="search" aria-label={`搜索绑定${label}`} placeholder={`搜索${label}`} value={q} onChange={e=>setQ(e.target.value)}/></label>}
    <div className="aacc-scope-list">
      {visible.map(c=><label key={c.id}><input type="checkbox" checked={selected.has(c.id)} onChange={e=>change(uniqueSelected(ids,c.id,e.target.checked))}/><span>{c.name}</span></label>)}
      {unknown.map(id=><label key={id}><input type="checkbox" checked onChange={()=>change(ids.filter(x=>x!==id))}/><span>已不可用的绑定 · {id}</span></label>)}
    </div>
    {!!contacts.length&&!visible.length&&<p>没有匹配的{label}。</p>}
    <small>已选 {ids.length} 家。只能访问绑定组织内对应门户允许的单据。</small>
  </fieldset>;
}

const staffRole=(id:string)=>id==="employee"||id==="contractor";
const scheduleGrants=["project.progress","project.createTask","project.editTask","project.archiveTask"];
function ProjectScope({projects=[],ids,all,company,toggle,change}:{projects?:Data["projects"];ids:string[];all:boolean;company:boolean;toggle:(v:boolean)=>void;change:(v:string[])=>void}){
 const [search,setSearch]=useState("");
 const matches=projects.filter(p=>(p.code+" "+p.name).toLowerCase().includes(search.trim().toLowerCase()));
 const gone=ids.filter(id=>!projects.some(p=>p.id===id));
 return <fieldset className="aacc-scope aacc-projects">
  <legend>项目范围</legend>
  {company&&<div className="aacc-choices">
   <label><input type="radio" name="projectRange" checked={!all} onChange={()=>toggle(false)}/>指定项目</label>
   <label><input type="radio" name="projectRange" checked={all} onChange={()=>toggle(true)}/>全部项目（含以后新增）</label>
  </div>}
  {all?<p>此账号可查看已有和以后新增的项目。以下权限对全部项目生效。</p>:<>
   <div className="aacc-scope-row"><label className="aacc-scope-search"><Search size={14}/><input type="search" aria-label="搜索分配项目" placeholder="搜索项目编号或名称" value={search} onChange={e=>setSearch(e.target.value)}/></label>
   <span>已选 {ids.length} 个项目</span></div>
   <div className="aacc-scope-list">
    {matches.map(p=><label key={p.id}><input type="checkbox" checked={ids.includes(p.id)} onChange={e=>change(uniqueSelected(ids,p.id,e.target.checked))}/><span>{p.code} · {p.name}</span><small>{p.status}</small></label>)}
    {gone.map(id=><label key={id}><input type="checkbox" checked onChange={()=>change(ids.filter(x=>x!==id))}/>项目已不可用，请取消勾选</label>)}
    {!matches.length&&<p>{!projects.length?"请先在项目管理中创建项目。":"没有符合条件的项目。"}</p>}
   </div>
   <small>仅开放勾选的项目。下方权限对所选项目统一生效。</small>
  </>}
 </fieldset>;
}

function AccountEditor({editor,data,busy,error,close,save}:{editor:Editor;data:Data;busy:boolean;error:string;close:()=>void;save:(input:Command)=>void}){
  const account=editor.account;
  const [roles,setRoles]=useState(account?.roles||[]);
  const [overrides,setOverrides]=useState<Record<string,Override>>(account?.overrides||{});
  const [supplierIds,setSupplierIds]=useState(account?.supplierIds||[]);
  const [clientIds,setClientIds]=useState(account?.clientIds||[]);
  const [formError,setFormError]=useState("");
  const staff=roles.some(staffRole);
  const [projectIds,setProjects]=useState<string[]>(Array.isArray(account?.assignedProjects)?account.assignedProjects:[]);
  const [all,setAll]=useState(account?.assignedProjects==="all");
  const switchRole=(id:string,on:boolean)=>{
    setFormError("");
    if(staff||staffRole(id)){
      setRoles(on?[id]:[]);
      setOverrides({});setSupplierIds([]);setClientIds([]);setAll(false);setProjects([]);
    }else setRoles(uniqueSelected(roles,id,on));
  };
  const defaults=new Map<string,string[]>();
  for(const preset of data.rolePresets){
    if(!roles.includes(preset.id))continue;
    for(const permission of preset.permissions)defaults.set(permission,[...(defaults.get(permission)||[]),preset.label]);
  }
  const effective=new Set(defaults.keys());
  for(const [key,value] of Object.entries(overrides)){
    if(value==="allow")effective.add(key);
    else if(value==="deny")effective.delete(key);
  }
  const groups=new Map<string,Permission[]>();
  for(const p of data.permissionCatalog.filter(p=>!!p.staff===staff))groups.set(p.group,[...(groups.get(p.group)||[]),p]);
  const portalClient=effective.has("portal.client"),portalSupplier=effective.has("portal.supplier");
  const contactsClient=data.contacts.filter(c=>c.role==="客户"||c.role==="client");
  const contactsSupplier=data.contacts.filter(c=>c.role==="供应商"||c.role==="supplier");
  const hasInternal=staff||data.rolePresets.some(p=>roles.includes(p.id)&&p.scope==="internal");
  const activeClientScope=clientIds.some(id=>contactsClient.some(c=>c.id===id));
  const activeSupplierScope=supplierIds.some(id=>contactsSupplier.some(c=>c.id===id));
  const valid=new Set([...effective].filter(id=>id==="portal.client"?activeClientScope:id==="portal.supplier"?activeSupplierScope:hasInternal));
  const patch=(id:string,on:boolean,restore=false)=>setOverrides(prev=>{
    const next={...prev};
    if(restore)delete next[id];else next[id]=on?"allow":"deny";
    if(id==="project.schedule"&&!on)for(const key of scheduleGrants)next[key]="deny";
    if(scheduleGrants.includes(id)&&on)delete next["project.schedule"];
    return next;
  });
  const reset=(id:string)=>patch(id,defaults.has(id),true);
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setFormError("");
    if(!roles.length){setFormError("至少选择一个角色模板。");return;}
    if(staff&&!all&&(!projectIds.length||projectIds.some(id=>!data.projects?.some(p=>p.id===id)))){setFormError("请为员工指定至少一个可用项目。");return;}
    if(!hasInternal&&[...effective].some(id=>!id.startsWith("portal."))){setFormError("要开放公司业务权限，请添加内部角色，或恢复相关权限的角色默认。");return;}
    if(clientIds.length>100||supplierIds.length>100){setFormError("客户及供应商范围各可绑定最多 100 家。");return;}
    if(portalClient&&!activeClientScope){setFormError("已开放客户门户，请至少绑定一家有效客户，或取消该权限。");return;}
    if(portalSupplier&&!activeSupplierScope){setFormError("已开放供应商门户，请至少绑定一家有效供应商，或取消该权限。");return;}
    if(clientIds.some(id=>!contactsClient.some(c=>c.id===id))||supplierIds.some(id=>!contactsSupplier.some(c=>c.id===id))){
      setFormError("请取消已经不可用的组织绑定后再保存。");return;
    }
    const values=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
    save({action:account?"update":"invite",...(account?{id:account.id}:{}),username:values.username.trim(),displayName:values.displayName.trim(),roles,overrides,clientIds,supplierIds,assignedProjects:staff?(all?"all":projectIds):[]});
  }
  const selected=data.rolePresets.filter(p=>roles.includes(p.id));
  return <Dialog title={account?"编辑账号与权限":"创建账号"} desc={account?`${account.displayName} · ${account.username}`:"选择需要的角色，并按工作范围调整权限。"} close={close} locked={busy} wide>
    <form className="aacc-editor" onSubmit={submit}>
      <div className="aacc-fields"><label>显示名称<input name="displayName" defaultValue={account?.displayName} placeholder="例如 陈一 · 项目负责人" maxLength={120} required/></label>
      <label>登录账号<input name="username" defaultValue={account?.username} placeholder="3–64 位字母、数字或 . _ -" autoCapitalize="none" autoComplete="off" spellCheck={false} minLength={3} maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9._\u002D]{2,63}" required/></label></div>
      <div className="aacc-section-heading"><div><h4>角色模板</h4><p>员工按项目分配，单独使用。切换到员工角色会重置原权限。其他角色可以叠加。</p></div><span className="aacc-count">{selected.length} 个角色</span></div>
      <div className="aacc-role-grid">{data.rolePresets.map(role=><label key={role.id} className={roles.includes(role.id)?"aacc-checked":""}>
        <input type="checkbox" checked={roles.includes(role.id)} disabled={!!account&&account.id===data.actorId&&staffRole(role.id)} onChange={e=>switchRole(role.id,e.target.checked)}/>
        <span><strong>{role.label}</strong><small>{role.id==="employee"?"指定或全部项目":role.id==="contractor"?"仅指定项目 · 默认只读":role.scope==="supplier"?"供应商门户":role.scope==="client"?"客户门户":"内部工作台"}</small></span>
      </label>)}</div>
      {staff&&<p className="aacc-basic"><ShieldCheck size={15}/>项目基本信息 · 名称、编号、类别和状态始终可见</p>}
      {staff&&<ProjectScope projects={data.projects} ids={projectIds} all={all} company={roles[0]==="employee"} toggle={setAll} change={setProjects}/>}
      <div className="aacc-section-heading"><div><h4>细分权限</h4><p>{staff?"不开放合同、账务明细、工作云盘和协作网络。开启节点操作将自动开放排期。":"项目权限按公司范围授予。如需按项目授权，请选择员工角色。门户访问还需绑定组织。"}</p></div>
        <Button onClick={()=>setOverrides({})} disabled={!Object.keys(overrides).length}><RotateCcw size={14}/>全部恢复角色默认</Button>
      </div>
      <div className="aacc-legend"><span><i className="aacc-default-dot"/>沿用角色</span><span><i className="aacc-allow-dot"/>单独允许</span><span><i className="aacc-deny-dot"/>单独禁止</span><span className="aacc-effective">{valid.size} 项有效</span></div>
      <div className="aacc-permission-wrap">{[...groups].map(([group,rows])=><PermissionGroup key={group} rows={rows} title={GROUP_LABEL[group]||group} defaults={defaults}
        overrides={overrides} effective={effective} valid={valid} hasInternal={hasInternal} change={patch} restore={reset}/>)}</div>
      {(portalClient||portalSupplier||!!supplierIds.length||!!clientIds.length)&&<><div className="aacc-section-heading"><div><h4>门户组织绑定</h4><p>权限决定能否进入门户，组织绑定决定能看到哪些公司的记录。</p></div></div>
        <div className="aacc-scopes">
          {(portalClient||!!clientIds.length)&&<ScopePicker type="client" active={portalClient} contacts={contactsClient} ids={clientIds} change={setClientIds}/>}
          {(portalSupplier||!!supplierIds.length)&&<ScopePicker type="supplier" active={portalSupplier} contacts={contactsSupplier} ids={supplierIds} change={setSupplierIds}/>}
        </div></>}
      {account&&<p className="aacc-save-note">{account.status==="pending"?"保存待激活账号会换发链接，先前链接将失效。":"保存账号变更会撤销该账号现有会话，请让对方重新登录。"}</p>}
      {(formError||error)&&<Alert>{formError||error}</Alert>}
      <footer><Button disabled={busy} onClick={close}>取消</Button><Button type="submit" primary busy={busy}>{account?"保存权限":"创建并生成激活链接"}</Button></footer>
    </form>
  </Dialog>;
}
function Activation({reveal,close}:{reveal:Reveal;close:()=>void}){
  const input=useRef<HTMLInputElement>(null);
  const [copyState,setCopyState]=useState("");
  async function copy(){
    try{if(!navigator.clipboard)throw Error();await navigator.clipboard.writeText(reveal.link);setCopyState("已复制。未自动发送。");}
    catch{input.current?.focus();input.current?.select();setCopyState("已选中链接。请用系统复制后再发送。");}
  }
  return <Dialog title="激活链接" desc={`${reveal.displayName} · 请手动复制给本人`} close={close}>
    <div className="aacc-activation"><span className="aacc-token-icon"><Link2 size={22}/></span>
      <p>链接只在本次操作后显示，供本人设置密码，一次使用后失效。系统不会自动发送。</p>
      <label>一次性激活链接<input ref={input} readOnly value={reveal.link}/></label>
      {reveal.expiresAt&&<p className="aacc-expiry">有效期至 {date(reveal.expiresAt)}（北京时间）</p>}
      {copyState&&<p className="aacc-copy-status" role="status">{copyState}</p>}
      <footer><Button onClick={close}>关闭</Button><Button primary onClick={()=>void copy()}><Copy size={15}/>复制链接</Button></footer>
    </div>
  </Dialog>;
}
function getConfirm(account:Account,action:Confirmation["action"]):Confirmation{
  if(action==="reset")return {account,action,label:account.status==="pending"?"换发激活链接":"重置并生成链接",description:"换发后旧链接、当前密码及已登录会话立即失效。新链接只显示一次，请手动交给本人。"};
  if(action==="disable")return {account,action,label:"停用账号",description:"账号将无法继续登录，现有会话和待用激活链接会失效。角色及记录保留。"};
  if(action==="enable")return {account,action,label:"启用账号",description:"恢复账号登录资格。如果此账号尚未设置密码，会生成新激活链接。"};
  return {account,action,label:"撤销所有会话",description:"让该账号已登录的设备退出。角色和账号启用状态不变，对方仍可重新登录。"};
}

export default function AgencyAccounts({onChanged}:Props={}){
  const [data,setData]=useState<Data|null>(null);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [editor,setEditor]=useState<Editor|null>(null);
  const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
  const [reveal,setReveal]=useState<Reveal|null>(null);
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState<State|"">("");
  const [expanded,setExpanded]=useState("");
  const writing=useRef(false);
  const requestId=useRef(0);
  async function load(){
    const id=++requestId.current;
    setLoading(true);setLoadError("");
    try{
      const result=await api().list();
      if(!result.ok)throw Error("无法读取云端账号。");
      if(id===requestId.current)setData(result);
    }catch(e){if(id===requestId.current)setLoadError(e instanceof Error?e.message:"无法读取云端账号。");}
    finally{if(id===requestId.current)setLoading(false);}
  }
  useEffect(()=>{void load();return ()=>{requestId.current++;};},[]);
  async function mutate(input:Command){
    if(writing.current)return;
    writing.current=true;setBusy(true);setError("");setNotice("");
    try{
      const result=await api().command(input);
      if(!result.ok)throw Error(result.error||"操作未完成。");
      const account=result.account;
      setEditor(null);setConfirmation(null);
      if(result.activationToken){
        const url=new URL("/ledger/portal/",(window as any).BAICE_PUBLIC_ORIGIN || window.location.origin);
        url.hash="activation="+encodeURIComponent(result.activationToken);
        setReveal({link:url.href,displayName:account?.displayName||"账号持有人",expiresAt:result.activationExpiresAt});
      }
      setNotice(result.activationToken?"已生成激活链接。":input.action==="revoke_sessions"?"已撤销现有会话。":"账号设置已保存。");
      await load();
      try{onChanged?.();}catch{}
    }catch(e){setError(e instanceof Error?e.message:"操作未完成。");}
    finally{setBusy(false);writing.current=false;}
  }
  function openEdit(account:Account|null){setError("");setNotice("");setExpanded("");setEditor({account});}
  function openConfirm(account:Account,action:Confirmation["action"]){setError("");setNotice("");setConfirmation(getConfirm(account,action));}
  const roleName=(id:string)=>data?.rolePresets.find(p=>p.id===id)?.label||id;
  const orgName=(id:string)=>data?.contacts.find(c=>c.id===id)?.name||"范围已不可用";
  const queryText=query.trim().toLocaleLowerCase();
  const accounts=data?.accounts||[];
  const ready=accounts.filter(a=>a.status==="active").length;
  const pending=accounts.filter(a=>a.status==="pending").length;
  const visible=accounts.filter(a=>(!filter||a.status===filter)&&[a.displayName,a.username,...a.roles.map(roleName),...a.clientIds.map(orgName),...a.supplierIds.map(orgName)]
    .join(" ").toLocaleLowerCase().includes(queryText));
  return <div className="aacc">
    <section className="aacc-hero"><div><span className="aacc-overline">成员管理</span><h2>账号与权限</h2><p>为员工分配项目与排期权限，或为客户、供应商开通门户。</p></div>
      {data&&<Button primary onClick={()=>openEdit(null)} disabled={busy||loading}><Plus size={16}/>创建账号</Button>}</section>
    {data&&<div className="aacc-metrics">
      <div><span><UsersRound size={16}/>账号总数</span><strong>{accounts.length}</strong></div>
      <div><span><ShieldCheck size={16}/>已启用</span><strong>{ready}</strong></div>
      <div><span><KeyRound size={16}/>待激活</span><strong>{pending}</strong></div>
    </div>}
    {data?.bootstrap&&!(window as any).BAICE_STANDALONE&&<div className="aacc-owner"><LockKeyhole size={16}/><span><strong>{data.bootstrap.displayName}</strong>由原身份服务管理，此处不可编辑、停用或重置。</span></div>}
    <section className="aacc-panel"><header><div><h3>账号目录</h3><p>检查当前角色、有效权限与已绑定的外部组织。</p></div><Button onClick={()=>void load()} busy={loading}><RefreshCw size={15}/>刷新</Button></header>
      {loadError&&<Alert>{loadError}</Alert>}
      {notice&&<p className="aacc-notice" role="status"><Check size={15}/>{notice}</p>}
      {data&&<>
        <div className="aacc-filter"><label><Search size={16}/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label="搜索账号、角色或组织" placeholder="搜索账号、角色或组织"/></label>
        <select aria-label="账号状态筛选" value={filter} onChange={e=>setFilter(e.target.value as State|"")}><option value="">所有状态</option>{Object.entries(STATE).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></div>
        {visible.length?<div className="aacc-table-scroll"><table className="aacc-table" aria-label="账号目录"><thead><tr><th scope="col">账号</th><th scope="col">角色与权限</th><th scope="col">项目或组织范围</th><th scope="col">状态</th><th scope="col">管理</th></tr></thead>
          <tbody>{visible.map(a=><tr key={a.id}>
            <td><span className="aacc-person"><i><UserRound size={16}/></i><span><strong>{a.displayName}</strong><small>{a.username}{data.actorId===a.id?" · 当前账号":""}</small></span></span></td>
            <td><div className="aacc-tags">{a.roles.map(r=><span key={r}>{roleName(r)}</span>)}{!a.roles.length&&<span>无角色模板</span>}</div><small>{a.effectivePermissions.length} 项有效权限{Object.keys(a.overrides).length?" · 含单独设置":""}</small></td>
            <td><small>{a.roles.some(staffRole)?(a.assignedProjects==="all"?"全部项目":(a.assignedProjects?.length||0)+" 个指定项目"):<>{a.clientIds.length?`${a.clientIds.length} 家客户`:""}{a.clientIds.length&&a.supplierIds.length?" · ":""}{a.supplierIds.length?`${a.supplierIds.length} 家供应商`:""}{!a.clientIds.length&&!a.supplierIds.length?"—":""}</>}</small></td>
            <td><span className={`aacc-state aacc-${a.status}`}>{STATE[a.status]}</span></td>
            <td><div className="aacc-row-actions"><button className="aacc-text" type="button" onClick={()=>openEdit(a)}>编辑权限</button>
              <button className="aacc-text" type="button" aria-expanded={expanded===a.id} onClick={()=>setExpanded(expanded===a.id?"":a.id)}>管理 <ChevronRight size={13}/></button></div>
              {expanded===a.id&&<div className="aacc-more">
                {a.status!=="disabled"&&<><button className="aacc-text" type="button" onClick={()=>openConfirm(a,"reset")}><KeyRound size={14}/>{a.status==="pending"?"换发激活链接":"重置与换发链接"}</button>
                  {a.status==="active"&&<button className="aacc-text" type="button" onClick={()=>openConfirm(a,"revoke_sessions")}><Fingerprint size={14}/>撤销会话</button>}
                  <button className="aacc-text aacc-risk" type="button" onClick={()=>openConfirm(a,"disable")}><Power size={14}/>停用账号</button></>}
                {a.status==="disabled"&&<button className="aacc-text" type="button" onClick={()=>openConfirm(a,"enable")}><Power size={14}/>启用账号</button>}
              </div>}
            </td>
          </tr>)}</tbody></table></div>:<Blank title={query||filter?"没有匹配的账号":"暂无已建账号"} subtitle={query||filter?"换个关键词或清除筛选。":"创建账号并选择角色，再手动复制激活链接。"} />}
      </>}
      {!data&&loading&&<div className="aacc-loading" role="status"><LoaderCircle className="aacc-spin" size={17}/>正在读取账号目录</div>}
    </section>
    {data&&editor&&<AccountEditor key={editor.account?.id||"create"} data={data} editor={editor} busy={busy} error={error} close={()=>{if(!busy)setEditor(null);}} save={(cmd)=>void mutate(cmd)}/>}
    {confirmation&&<Dialog title={confirmation.label} desc={confirmation.account.displayName+" · "+confirmation.account.username} close={()=>{if(!busy)setConfirmation(null);}} locked={busy}>
      <div className="aacc-confirm"><p>{confirmation.description}</p>{error&&<Alert>{error}</Alert>}<footer>
        <Button onClick={()=>setConfirmation(null)} disabled={busy}>取消</Button><Button primary busy={busy} onClick={()=>void mutate({action:confirmation.action,id:confirmation.account.id})}>{confirmation.label}</Button>
      </footer></div>
    </Dialog>}
    {reveal&&<Activation reveal={reveal} close={()=>setReveal(null)}/>}
  </div>;
}
