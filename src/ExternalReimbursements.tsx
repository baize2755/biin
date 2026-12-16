import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,ChevronRight,Copy,Download,Link2,RefreshCw} from 'lucide-react';
import ReimbursementBankAccount,{type BankSummary} from './ReimbursementBankAccount';

type RecordRow={id:string;kind:string;name:string;code?:string;role?:string};
type InboxItem={id:string;projectId:string;label:string;status:string;expiresAt:string;receivedAt:string;receipt:string;
    billId:string;contactName?:string;lineCount?:number;total?:string};
type Proof={id:string;name:string;use:string};
type SubmittedLine={id:string;date:string;category:string;merchant:string;purpose:string;amount:string;
    receiptStatus:string;invoiceNumber:string;invoiceDate:string;invoiceTax:string;attachments:Proof[]};
type Received={item:InboxItem;contact:{type:string;name:string;phone:string;email:string};lines:SubmittedLine[];bankAccount:BankSummary};
type Props={records:RecordRow[];onBack:()=>void;onOpenBill:(id:string)=>void;onChanged:()=>Promise<void>};
const stateLabels:Record<string,string>={active:'可填写',expired:'已过期',revoked:'已撤销',received:'待核对',adopted:'已转报销草稿',discarded:'未采纳'};
const showTime=(time:string)=>new Date(time).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});

export default function ExternalReimbursements({records,onBack,onOpenBill,onChanged}:Props){
    const api=window.filmledger.externalReimbursements;
    const [items,setItems]=useState<InboxItem[]>([]),[received,setReceived]=useState<Received|null>(null);
    const [projectId,setProjectId]=useState(''),[label,setLabel]=useState(''),[hours,setHours]=useState('24');
    const [created,setCreated]=useState<{id:string;url:string;expiresAt:string}|null>(null);
    const [choice,setChoice]=useState(''),[contactId,setContactId]=useState(''),[contactName,setContactName]=useState('');
    const [busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
    const pending=useRef(false),dialog=useRef<HTMLElement>(null),shareInput=useRef<HTMLInputElement>(null);
    const projects=records.filter(row=>row.kind==='project'),contacts=records.filter(row=>row.kind==='contact');
    const projectName=(id:string)=>projects.find(project=>project.id===id)?.name||'项目已不存在';

    async function run(title:string,fn:()=>Promise<void>){
        if(pending.current)return;
        pending.current=true;setBusy(title);setError('');setNotice('');
        try{await fn();}
        catch(error){setError((error as Error).message||'操作未完成');}
        finally{pending.current=false;setBusy('');}
    }
    async function refresh(){
        const reply=await api.list();
        const next:InboxItem[]=reply.items;
        setItems(next);
        setCreated(current=>current&&next.some(item=>item.id===current.id&&item.status==='active')?current:null);
    }
    useEffect(()=>{dialog.current?.focus();void run('读取收件箱',refresh);},[]);
    function back(){
        if(pending.current)return;
        if(received){setReceived(null);setError('');setNotice('');}
        else onBack();
    }
    function open(item:InboxItem){
        run('读取提交明细',async()=>{
            const result:Received=await api.detail(item.id);
            setChoice('');setContactId('');setContactName(result.contact.name);setReceived(result);
        });
    }
    function create(event:React.FormEvent){
        event.preventDefault();
        run('生成填写链接',async()=>{
            const result=await api.command({action:'create',projectId,label,hours:Number(hours)});
            const url=new URL('/ledger/external-reimbursement/',(window as any).BAICE_PUBLIC_ORIGIN || window.location.origin);
            url.hash=result.fragment;
            setCreated({id:result.item.id,url:url.href,expiresAt:result.item.expiresAt});
            setItems(current=>[result.item,...current]);
        });
    }
    async function copy(){
        if(!created)return;
        try{await navigator.clipboard.writeText(created.url);setNotice('已复制填写链接');}
        catch{shareInput.current?.focus();shareInput.current?.select();setNotice('已选中链接，可以手动复制。');}
    }
    function resolve(action:'revoke'|'discard',id:string){
        if(!window.confirm(action==='revoke'?'撤销这个填写链接？':'不采纳这份报销？提交的明细与凭证将移出收件箱。'))return;
        run(action==='revoke'?'撤销链接':'移出收件箱',async()=>{
            await api.command({action,id});
            if(action==='discard')setReceived(null);
            await refresh();
        });
    }
    function adopt(){
        if(!received)return;
        run('转入项目报销草稿',async()=>{
            const result=await api.command({action:'adopt',id:received.item.id,contactChoice:choice,contactId,contactName});
            try{await onChanged();}catch{/* A saved draft can be opened via its ID. */}
            onOpenBill(result.id);
        });
    }
    const submissions=items.filter(item=>item.status==='received'),links=items.filter(item=>item.status!=='received');
    return <div className="modal-overlay reimburse-overlay"><section aria-label={received?'核对外部报销':'外部报销'} role="dialog" aria-modal="true"
        ref={dialog} tabIndex={-1} className="dialog reimburse-dialog" onKeyDown={event=>{
            if(event.key==='Escape'){event.stopPropagation();back();}
            if(event.key==='Tab'){
                const targets=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),input:not(:disabled)')||[]).filter(node=>node.getClientRects().length);
                if(targets.length&&event.shiftKey&&document.activeElement===targets[0]){event.preventDefault();targets.at(-1)?.focus();}
                if(targets.length&&!event.shiftKey&&document.activeElement===targets.at(-1)){event.preventDefault();targets[0].focus();}
            }
        }}>
        <header className="dialog-header"><div className="reimburse-title">
            <button onClick={back} className="icon-button" aria-label="返回" disabled={!!busy}><ArrowLeft size={19}/></button>
            <div><h2>{received?'核对外部报销':'外部报销'}</h2>{received&&<small>{received.item.receipt}</small>}</div>
        </div>{!received&&<button className="icon-button" aria-label="刷新收件箱" disabled={!!busy} onClick={()=>run('刷新收件箱',refresh)}><RefreshCw size={18}/></button>}</header>
        <div className="reimburse-body">
            {busy&&<p role="status" className="note">{busy}</p>}{error&&<p role="alert" className="note warn">{error}</p>}{notice&&<p role="status" className="note">{notice}</p>}
            <fieldset disabled={!!busy} className="reimburse-fieldset">
                {received ? <>
                    <section className="reimburse-card reimburse-content">
                        <h3>{received.contact.name}</h3>
                        <p>{received.contact.type} · {projectName(received.item.projectId)}</p>
                        {received.contact.phone&&<p>联系电话 {received.contact.phone}</p>}
                        {received.contact.email&&<p>邮箱 {received.contact.email}</p>}
                    </section>
                    <ReimbursementBankAccount key={received.item.id} target={{intakeId:received.item.id}} summary={received.bankAccount}/>
                    {received.lines.map((line,index)=><section className="reimburse-card reimburse-content" key={line.id}>
                        <div className="reimburse-detail-line"><b>{index+1}. {line.category} · {line.purpose}</b><strong>¥ {line.amount}</strong></div>
                        <p>{line.date} · {line.merchant}</p>
                        <p>{line.receiptStatus==='已取得发票'&&!line.invoiceNumber?'已附发票 · 待核对票号':line.receiptStatus}</p>
                        {line.invoiceNumber&&<small>票号 {line.invoiceNumber}{line.invoiceTax?' · 税额 ¥ '+line.invoiceTax:''}{line.invoiceDate?' · '+line.invoiceDate:''}</small>}
                        <div className="reimburse-proof-list">{line.attachments.map(file=><div key={file.id}>
                            <button className="text-button" onClick={()=>run('获取凭证',()=>api.download(received.item.id,file.id,file.name))}>
                                <Download size={14}/>{file.name}
                            </button>
                        </div>)}</div>
                    </section>)}
                    <section className="reimburse-card reimburse-content">
                        <h3>确认账本往来方</h3>
                        <label className="field"><span>处理方式</span><select value={choice} onChange={event=>setChoice(event.target.value)}>
                            <option value="">请选择</option><option value="existing">关联已有往来方</option><option value="new">按提交信息新建</option>
                        </select></label>
                        {choice==='existing'&&<label className="field"><span>账本往来方</span><select value={contactId} onChange={event=>setContactId(event.target.value)}>
                            <option value="">请选择</option>{contacts.map(contact=><option key={contact.id} value={contact.id}>{contact.name} · {contact.role||'往来方'}</option>)}
                        </select></label>}
                        {choice==='new'&&<label className="field"><span>建档名称</span><input maxLength={100} value={contactName} onChange={event=>setContactName(event.target.value)}/></label>}
                    </section>
                </>:<>
                    <form onSubmit={create} className="reimburse-card reimburse-content intake-card">
                        <h3>生成填写链接</h3>
                        <div className="form-grid">
                            <label className="field"><span>所属项目</span><select value={projectId} onChange={event=>setProjectId(event.target.value)} required>
                                <option value="">选择项目</option>{projects.map(project=><option key={project.id} value={project.id}>{project.code} · {project.name}</option>)}
                            </select></label>
                            <label className="field"><span>链接有效期</span><select value={hours} onChange={event=>setHours(event.target.value)}>
                                <option value="24">24 小时</option><option value="72">3 天</option><option value="168">7 天</option>
                            </select></label>
                            <label className="field full"><span>对外项目简称（选填）</span><input maxLength={50} value={label} onChange={event=>setLabel(event.target.value)} placeholder="对方表单只显示你填写的简称"/></label>
                        </div>
                        <div className="reimburse-tools"><button className="button primary" type="submit"><Link2 size={16}/>生成一次性链接</button></div>
                        {created&&<div className="intake-share">
                            <label className="field"><span>填写链接 · {showTime(created.expiresAt)} 到期</span>
                                <input ref={shareInput} value={created.url} readOnly onFocus={event=>event.currentTarget.select()}/></label>
                            <button className="button" type="button" onClick={copy}><Copy size={15}/>复制链接</button>
                        </div>}
                    </form>
                    <h3 className="intake-section">待核对的报销 <span>{submissions.length}</span></h3>
                    {!submissions.length&&<p className="reimburse-empty">收到的报销会显示在这里。</p>}
                    {submissions.map(item=><button className="reimburse-row reimburse-card" key={item.id} onClick={()=>open(item)}>
                        <span><b>{item.contactName}</b><small>{projectName(item.projectId)} · {item.lineCount} 条费用</small><small>{item.receipt}</small></span>
                        <strong>¥ {item.total}</strong><ChevronRight size={16}/>
                    </button>)}
                    {links.length>0&&<h3 className="intake-section">链接和处理记录</h3>}
                    {links.map(item=><section key={item.id} className="reimburse-card reimburse-content">
                        <div className="reimburse-detail-line"><b>{projectName(item.projectId)}</b><small className="badge">{stateLabels[item.status]}</small></div>
                        <p>{item.receipt||showTime(item.expiresAt)+' 到期'}{item.label?' · '+item.label:''}</p>
                        {item.status==='active'&&<button type="button" className="text-button" onClick={()=>resolve('revoke',item.id)}>撤销链接</button>}
                        {item.billId&&<button type="button" className="text-button" onClick={()=>onOpenBill(item.billId)}>打开报销单</button>}
                    </section>)}
                </>}
            </fieldset>
        </div>
        {received&&<footer className="reimburse-footer">
            <button className="text-button" disabled={!!busy} onClick={()=>resolve('discard',received.item.id)}>不采纳</button>
            <button className="button primary" disabled={!!busy||!(choice==='existing'?contactId:choice==='new'&&contactName.trim())} onClick={adopt}>转为报销草稿</button>
        </footer>}
    </section></div>;
}
