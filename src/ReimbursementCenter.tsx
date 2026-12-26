import AttachmentPeek from './AttachmentPeek';
import {AssetButton,adoptedFile} from './AssetButton';
import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft, ChevronRight, Download, FileText, Link2, Plus, Upload, X} from 'lucide-react';
import {INCOME_TAX_REVIEW, MAX_LINE_FILES, MAX_REIMBURSEMENT_LINES, REIMBURSEMENT, REIMBURSEMENT_CATEGORIES, VAT_REVIEW, reimbursementTotal} from '../lib/reimbursements.mjs';
import {money} from '../lib/ledger.mjs';
import {voucherFieldsForUse} from '../lib/reimbursement-vouchers.mjs';
import ExternalReimbursements from './ExternalReimbursements';
import ReimbursementBankAccount,{type BankSummary} from './ReimbursementBankAccount';
import {AdvanceReceiptCard, ReimbursementAdvance, type AdvanceOptions, type AdvanceReceipt, type AdvanceSelection} from './ReimbursementAdvance';

const standalone = typeof window!=='undefined'&&!!(window as any).BAICE_STANDALONE;
type Row = Record<string,any>;
type Proof = {id:string;name:string;size:number;use:'invoice'|'evidence'};
type Line = {id:string;date:string;category:string;purpose:string;merchant:string;amount:string;attachments:Proof[];
    receiptStatus:string;invoiceNumber:string;invoiceTax:string;invoiceDate:string;vatReview:string;incomeTaxReview:string;taxNote:string;
    entryId?:string;supplement?:{at:string}};
type Bill = {id:string;code:string;projectId:string;contactId:string;addonId?:string;status:string;version:number;lines:Line[];attachments?:Proof[];
    payment?:{entryId:string;doc:string;date:string;amount:string;bankRef:string};updatedAt?:string;externalReceipt?:string};
type View = {bill:Bill;canReview:boolean;duplicates:{message:string}[];payments:{id:string;doc:string;date:string;amount:string}[];bankAccount?:BankSummary;
    advanceOptions?:AdvanceOptions;advanceReceipt?:AdvanceReceipt};
type Action = {type:'payment'|'supplement'|'tax'|'advance';line?:Line;values:Record<string,string>;file?:Proof};
type VoucherFields = Partial<Pick<Line,'date'|'category'|'purpose'|'merchant'|'amount'|'invoiceNumber'|'invoiceTax'|'invoiceDate'>>;
type Recognition = {use:Proof['use']|null;label:string;fields:VoucherFields;notice:string};
type Props = {records:Row[];initialId?:string;onClose:()=>void;onChanged:()=>Promise<void>};

const statusText:Record<string,string> = {draft:'草稿',approved:'待还款',paid:'已还款',advance_settled:'已用备用金核销'};
const accept = '.pdf,.jpg,.jpeg,.png,.webp';
const id = ():string => crypto.randomUUID();
const nowDate = ():string => new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const blankLine = ():Line => ({id:id(),date:'',category:'',purpose:'',merchant:'',amount:'',attachments:[],receiptStatus:'待补票',
    invoiceNumber:'',invoiceTax:'',invoiceDate:'',vatReview:'待确认',incomeTaxReview:'待确认',taxNote:''});
const isPlaceholder = (line:Line) => !line.date&&!line.category&&!line.purpose&&!line.merchant&&!line.amount&&
    !line.invoiceNumber&&!line.invoiceDate&&!line.invoiceTax&&line.receiptStatus==='待补票'&&!line.attachments.length;

function Field({label,value,onChange,type='text',options}:{label:string;value:string;onChange:(v:string)=>void;type?:string;options?:[string,string][]}) {
    return <label className="field"><span>{label}</span>{options?<select value={value} onChange={e=>onChange(e.target.value)}>
        {options.map(([key,title])=><option key={key} value={key}>{title}</option>)}
    </select>:<input type={type} inputMode={label.includes('金额')||label.includes('税额')?'decimal':undefined} value={value} onChange={e=>onChange(e.target.value)}/>}</label>;
}

function FilePicker({label,multiple=false,onChoose}:{label:string;multiple?:boolean;onChoose:(files:File[])=>void}) {
    const input=useRef<HTMLInputElement>(null);
    return <><input hidden type="file" ref={input} accept={accept} multiple={multiple} aria-label={label}
        onChange={e=>{ const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)onChoose(files); }}/>
        <button type="button" className="button" onClick={()=>input.current?.click()}><Upload size={15}/>{label}</button> <AssetButton adopt confirmAI={!standalone} label="从云盘选取" accept={accept} onFile={f=>onChoose([f])}/></>;
}

function ProofList({files,onRemove,onRecognize,onTypeChange}:{files:Proof[];onRemove?:(id:string)=>void;onRecognize?:(file:Proof)=>void;
    onTypeChange?:(id:string,use:Proof['use'])=>void}) {
    return <div className="reimburse-proof-list">{files.map(file=><div key={file.id}>
        <AttachmentPeek id={file.id} name={file.name}><button type="button" className="text-button" onClick={()=>window.filmledger.saveAttachment(file.id).catch((error:Error)=>window.alert(error.message))}>
            <FileText size={14}/>{file.name}
        </button></AttachmentPeek><div className="reimburse-proof-actions">
            {onTypeChange
                ? <select value={file.use} aria-label={'凭证类型 '+file.name} onChange={event=>onTypeChange(file.id,event.target.value as Proof['use'])}>
                    <option value="invoice">发票</option><option value="evidence">其他凭证</option>
                  </select>
                : <small>{file.use==='invoice'?'发票':'凭证'}</small>}
            {onRecognize&&<button type="button" className="text-button" onClick={()=>onRecognize(file)}>豆包识别</button>}
            {onRemove&&<button type="button" className="icon-button" aria-label={'移除 '+file.name} onClick={()=>onRemove(file.id)}><X size={14}/></button>}
        </div>
    </div>)}</div>;
}

function mergeVoucher(line:Line,attachments:Proof[],recognition?:Recognition):Partial<Line> {
    const proposal=recognition ? voucherFieldsForUse(recognition.fields,recognition.use) : {};
    const updates=Object.fromEntries(Object.entries(proposal).filter(([name,value])=>value&&!line[name as keyof VoucherFields])) as VoucherFields;
    const receiptStatus=(line.invoiceNumber||updates.invoiceNumber)&&attachments.some(file=>file.use==='invoice')?'已取得发票':'待补票';
    return {...updates,attachments,receiptStatus};
}

export default function ReimbursementCenter({records,initialId,onClose,onChanged}:Props) {
    const api=window.filmledger.reimbursements;
    const canRecognize=!standalone||!!window.filmledger.receipts;
    const [view,setView]=useState<View|null>(null),[draft,setDraft]=useState<Bill|null>(null),[expanded,setExpanded]=useState('');
    const [busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reviewNote,setReviewNote]=useState('');
    const [action,setAction]=useState<Action|null>(null);
    const [external,setExternal]=useState(false),[canReceive,setCanReceive]=useState(false);
    const working=useRef(false),alive=useRef(true),baseline=useRef(''),dialog=useRef<HTMLElement>(null);
    const label=(key:string)=>String(records.find(record=>record.id===key)?.name||'未找到');
    const listed=(records.filter(r=>r.kind===REIMBURSEMENT) as Bill[]).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));

    async function run(title:string,fn:()=>Promise<void>) {
        if(working.current)return;
        working.current=true;setBusy(title);setError('');setNotice('');
        try { await fn(); }
        catch(e) { if(alive.current)setError((e as Error).message||'操作未完成'); }
        finally { working.current=false;if(alive.current)setBusy(''); }
    }
    function show(id:string) { return run('读取报销单',async()=>{ const value=await api.detail(id);if(alive.current){setView(value);setReviewNote('');} }); }
    useEffect(()=>{
        alive.current=true;dialog.current?.focus();if(initialId)show(initialId);
        if(window.filmledger.externalReimbursements)window.filmledger.getInfo().then((info:Row)=>{
            if(alive.current)setCanReceive(info.role==='admin');
        }).catch(()=>{});
        return()=>{alive.current=false};
    },[]);
    function back() {
        if(working.current)return;
        if(action){setAction(null);setError('');return;}
        if(draft){
            if(JSON.stringify(draft)!==baseline.current&&!window.confirm('放弃这次尚未保存的修改？'))return;
            setDraft(null);setError('');return;
        }
        if(view){setView(null);setError('');return;}
        onClose();
    }
    function startDraft(existing?:Bill) {
        const value=existing ? structuredClone(existing) : {id:id(),code:'',projectId:'',contactId:'',status:'draft',version:0,lines:[blankLine()]};
        baseline.current=JSON.stringify(value);setDraft(value);setExpanded(value.lines[0].id);setError('');
    }
    const patch=(key:'projectId'|'contactId'|'addonId',value:string)=>setDraft(current=>current&&{...current,...(key==='projectId'?{addonId:''}:{}),[key]:value});
    const linePatch=(id:string,fields:Partial<Line>)=>setDraft(bill=>bill&&{...bill,lines:bill.lines.map(line=>line.id===id?{...line,...fields}:line)});
    function addLine(){ if(!draft||draft.lines.length===MAX_REIMBURSEMENT_LINES)return;const line=blankLine();setDraft({...draft,lines:[...draft.lines,line]});setExpanded(line.id); }
    async function upload(file:File,use:Proof['use']):Promise<Proof> {
        const mime:Record<string,string>={pdf:'application/pdf',jpeg:'image/jpeg',jpg:'image/jpeg',png:'image/png',webp:'image/webp'};
        const type=mime[file.name.split('.').at(-1)?.toLowerCase()||''];
        if(!type||!file.size||file.size>24*1024*1024)throw Error('请选择 24 MB 以内的 PDF 或图片');
        const source=adoptedFile(file);if(source)return {...await (window as any).filmledger.drive('/adopt',{id:source}),use};
        const reply=await window.filmledger.attach({name:file.name,mime:type,bytes:await file.arrayBuffer()});
        if(reply.status>=300||!reply.body?.id)throw Error(reply.body?.error||'附件上传失败');
        return {...reply.body,use};
    }
    const recognize=(file:Proof):Promise<Recognition>=>window.filmledger.receipts.recognize({kind:'reimbursement',fileId:file.id});

    function importVouchers(files:File[]) {
        if(!draft)return;
        const previous=draft.lines.filter(line=>!isPlaceholder(line));
        run('批量上传票据',async()=>{
            if(files.length>MAX_REIMBURSEMENT_LINES-previous.length)throw Error('本单最多 50 条明细，请减少本次上传数量');
            const imported:Line[]=[];const notes:string[]=[];
            for(const [index,file] of files.entries()){
                if(!alive.current)break;
                setBusy(`${canRecognize?'豆包识别':'上传票据'} ${index+1}/${files.length} · ${file.name}`);
                let proof:Proof|undefined;
                try{
                    proof=await upload(file,'evidence');
                    if(!canRecognize){
                        imported.push({...blankLine(),attachments:[proof]});
                        continue;
                    }
                    const reply=await recognize(proof);
                    const line=blankLine();
                    imported.push({...line,...mergeVoucher(line,[{...proof,use:reply.use||'evidence'}],reply)});
                    if(!reply.use||!Object.keys(reply.fields).length)notes.push(file.name+' · '+reply.notice);
                }catch(e){
                    if(proof)imported.push({...blankLine(),attachments:[proof]});
                    notes.push(file.name+' · '+(e as Error).message);
                }
            }
            if(!alive.current)return;
            if(imported.length){setDraft({...draft,lines:[...previous,...imported]});setExpanded(imported[0].id);}
            setNotice(canRecognize?`导入 ${imported.length} 条明细。请核对预填项并补充需要的信息。`:
                `已添加 ${imported.length} 条明细。请手动填写。`);
            if(notes.length)setError(notes.join('。'));
        });
    }

    function recognizeOriginal(line:Line,file:Proof){
        run('豆包正在识别票据',async()=>{
            const reply=await recognize(file);
            const attachments=line.attachments.map(proof=>proof.id===file.id&&reply.use?{...proof,use:reply.use}:proof);
            if(alive.current){linePatch(line.id,mergeVoucher(line,attachments,reply));setNotice(reply.label+' · '+reply.notice);}
        });
    }
    function addEvidence(line:Line,files:File[]) {
        run('上传明细原件',async()=>{
            if(line.attachments.length+files.length>MAX_LINE_FILES)throw Error('每条明细最多 8 份附件');
            const added:Proof[]=[],errors:string[]=[],read:Recognition[]=[];
            for(const file of files){
                try{
                    setBusy((canRecognize?'识别票据 · ':'上传票据 · ')+file.name);
                    const proof=await upload(file,'evidence');
                    added.push(proof);
                    if(!canRecognize)continue;
                    const reply=await recognize(proof);
                    if(reply.use)proof.use=reply.use;
                    if(Object.keys(reply.fields).length)read.push(reply);
                    else errors.push(file.name+' · '+reply.notice);
                }catch(e){errors.push(file.name+' · '+(e as Error).message);}
            }
            const primary=read.find(reply=>reply.use==='invoice')||read[0];
            if(alive.current){linePatch(line.id,mergeVoucher(line,[...line.attachments,...added],primary));if(errors.length)setError(errors.join('。'));}
        });
    }

    async function command(input:Row) {
        const out=await api.command(input);
        if(!alive.current)return;
        setDraft(null);setAction(null);setView(out.deleted?null:out);setReviewNote('');
        try{await onChanged();}catch{if(alive.current)setNotice('报销单已保存，列表同步暂未完成');}
    }
    function saveDraft() { if(draft)run('保存报销单',()=>command({action:'save',...draft,expectedVersion:draft.version})); }
    function approve() {
        if(!view||!window.confirm('确认已核对费用日期、原商家、金额及附件？审核后逐条登记员工垫付费用。'))return;
        run('审核并入账',()=>command({action:'approve',id:view.bill.id,expectedVersion:view.bill.version,confirmed:true,duplicateNote:reviewNote}));
    }
    function pickAction(type:Action['type'],line?:Line) {
        setError('');
        const values:Record<string,string>=type==='payment'?{date:nowDate(),amount:(reimbursementTotal(view!.bill.lines)/100).toFixed(2),entryId:'',bankRef:''}:
            type==='supplement'?{invoiceNumber:'',invoiceTax:'',invoiceDate:'',duplicateNote:''}:type==='advance'?{}:
                {vatReview:line!.vatReview,incomeTaxReview:line!.incomeTaxReview,taxNote:line!.taxNote};
        setAction({type,line,values});
    }
    function actionValue(key:string,value:string){setAction(current=>current&&{...current,values:{...current.values,[key]:value}});}
    function actionFile(file:File){
        if(!action)return;
        run('上传原件',async()=>{
            const proof=await upload(file,action.type==='supplement'?'invoice':'evidence');
            const next={...action,file:proof};
            if(next.type==='supplement'&&canRecognize){
                try{
                    const reply=await recognize(proof);
                    if(reply.use!=='invoice')throw Error('请按原件核对并填写发票号码。');
                    const data=reply.fields;
                    const fields=['invoiceNumber','invoiceTax','invoiceDate'] as const;
                    for(const field of fields)if(!next.values[field]&&data[field])next.values={...next.values,[field]:data[field]!};
                }catch(e){if(alive.current)setError((e as Error).message);}
            }
            if(alive.current)setAction(next);
        });
    }
    function submitAction(){
        if(!view||!action)return;
        if(action.type==='payment'&&!window.confirm('确认公司已实际打款，且所选流水或回单对应这张报销单？'))return;
        run('保存核对结果',()=>command({...action.values,action:action.type==='payment'?'repay':action.type,id:view.bill.id,
            expectedVersion:view.bill.version,lineId:action.line?.id,fileId:action.file?.id,confirmed:true}));
    }
    async function previewAdvance(selection:AdvanceSelection){
        if(!view)return;
        let preview:AdvanceReceipt|undefined;
        await run('核对备用金分摊',async()=>{
            const result=await api.command({...selection,action:'preview-advance',id:view.bill.id,expectedVersion:view.bill.version});
            preview=result.preview;
        });
        return preview;
    }
    function settleAdvance(selection:AdvanceSelection,expectedRevision?:number){
        if(!view||!window.confirm(view.bill.status==='approved'?
            '确认公司没有另行还款？系统将用备用金结算本单，并更正原垫付入账。':
            '确认这些预支对应本单费用？费用明细和原票据会保存在报销单。'))return;
        run('核销备用金',()=>command({...selection,action:'settle-advance',id:view.bill.id,expectedRevision,
            expectedVersion:view.bill.version,confirmed:true,duplicateNote:reviewNote}));
    }
    function exportBill(){if(view)run('生成会计明细',async()=>{await window.filmledger.saveReport(await api.exportCsv(view.bill.id));});}

    const total=(bill:Bill)=>money(reimbursementTotal(bill.lines));
    const title=draft?'项目报销单草稿':action?({payment:'登记整单还款',supplement:'补票到原明细',tax:'财务核对',advance:'用备用金核销'}[action.type]):view?'报销单详情':'项目报销单';
    const options=(items:string[])=>items.map(value=>[value,value] as [string,string]);
    if(external)return <ExternalReimbursements records={records as any} onChanged={onChanged}
        onBack={()=>{setExternal(false);requestAnimationFrame(()=>dialog.current?.focus());}}
        onOpenBill={id=>{setExternal(false);show(id);}}/>;
    return <div className="modal-overlay reimburse-overlay"><section className="dialog reimburse-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialog} onKeyDown={event=>{
        if(event.key==='Escape'){event.stopPropagation();back();}
        if(event.key==='Tab'){
            const nodes=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled):not([hidden]),select:not(:disabled)')||[]).filter(node=>node.getClientRects().length);
            if(nodes.length&&event.shiftKey&&document.activeElement===nodes[0]){event.preventDefault();nodes.at(-1)?.focus();}
            if(nodes.length&&!event.shiftKey&&document.activeElement===nodes.at(-1)){event.preventDefault();nodes[0].focus();}
        }
    }}>
        <header className="dialog-header"><div className="reimburse-title">{(view||draft||action)&&<button className="icon-button" aria-label="返回" onClick={back} disabled={!!busy}><ArrowLeft size={19}/></button>}
            <div><h2>{title}</h2>{view&&!action&&<small>{view.bill.code}</small>}</div></div>
            {!view&&!draft&&<button className="icon-button" aria-label="关闭项目报销单" onClick={onClose} disabled={!!busy}><X size={20}/></button>}</header>
        <div className="reimburse-body">
            {busy&&<p role="status" className="note">{busy}</p>}{error&&<p className="note warn" role="alert">{error}</p>}{notice&&<p role="status" className="note">{notice}</p>}
            <fieldset disabled={!!busy} className="reimburse-fieldset">
            {draft?<>
                <div className="form-grid">
                    <Field label="所属项目" value={draft.projectId} onChange={value=>patch('projectId',value)} options={[[ '','选择项目'],...records.filter(r=>r.kind==='project').map(r=>[r.id,`${r.code} · ${r.name}`] as [string,string])]}/>
                    {records.some(row=>row.kind==='projectAddon'&&row.projectId===draft.projectId)&&
                      <Field label="所属增项（选填）" value={draft.addonId||''} onChange={value=>patch('addonId',value)} options={[[ '','主项目'],...records.filter(row=>row.kind==='projectAddon'&&row.projectId===draft.projectId).map(row=>[row.id,row.name] as [string,string])]}/>}
                    <Field label="垫付人" value={draft.contactId} onChange={value=>patch('contactId',value)} options={[[ '','选择已登记的往来方'],...records.filter(r=>r.kind==='contact').map(r=>[r.id,`${r.name} · ${r.role}`] as [string,string])]}/>
                </div>
                {standalone&&canRecognize&&<p className="field-tip">豆包助手将自动识别新添加的票据。请核对日期、金额、商家和发票号码后保存。</p>}
                <div className="reimburse-banner"><b>{draft.lines.length} 条费用 · ¥ {total(draft)}</b><FilePicker label="批量上传发票和凭证" multiple onChoose={importVouchers}/></div>
                {draft.lines.map((line,index)=><section className="reimburse-card" key={line.id}>
                    <button className="reimburse-row" type="button" aria-expanded={expanded===line.id} onClick={()=>setExpanded(expanded===line.id?'':line.id)}>
                        <span><b>{index+1}. {line.category||line.merchant||'费用明细'}</b><small>{line.purpose||line.attachments[0]?.name||'待填写'}</small></span><strong>{line.amount?'¥ '+line.amount:'待填金额'}</strong><ChevronRight size={16}/>
                    </button>
                    {expanded===line.id&&<div className="reimburse-content">
                        <div className="form-grid">
                            <Field label="费用发生日" type="date" value={line.date} onChange={date=>linePatch(line.id,{date})}/>
                            <Field label="费用类别" value={line.category} onChange={category=>linePatch(line.id,{category})} options={[[ '','选择类别'],...options(REIMBURSEMENT_CATEGORIES)]}/>
                            <Field label="用途" value={line.purpose} onChange={purpose=>linePatch(line.id,{purpose})}/>
                            <Field label="原收款商家" value={line.merchant} onChange={merchant=>linePatch(line.id,{merchant})}/>
                            <Field label="报销金额（元）" value={line.amount} onChange={amount=>linePatch(line.id,{amount})}/>
                            <Field label="票据状态" value={line.receiptStatus} onChange={receiptStatus=>linePatch(line.id,{receiptStatus})} options={options(['待补票','已取得发票'])}/>
                            <Field label="发票号码" value={line.invoiceNumber} onChange={invoiceNumber=>linePatch(line.id,{invoiceNumber})}/>
                            <Field label="票面税额（元）" value={line.invoiceTax} onChange={invoiceTax=>linePatch(line.id,{invoiceTax})}/>
                            <Field label="开票日（选填）" type="date" value={line.invoiceDate} onChange={invoiceDate=>linePatch(line.id,{invoiceDate})}/>
                        </div>
                        <ProofList files={line.attachments} onRecognize={window.filmledger.receipts?file=>recognizeOriginal(line,file):undefined}
                            onTypeChange={(fileId,use)=>{
                                const attachments=line.attachments.map(file=>file.id===fileId?{...file,use}:file);
                                linePatch(line.id,mergeVoucher(line,attachments));
                            }}
                            onRemove={fileId=>{
                                const attachments=line.attachments.filter(file=>file.id!==fileId);
                                linePatch(line.id,{attachments,...(attachments.some(file=>file.use==='invoice')?{}:{receiptStatus:'待补票'})});
                            }}/>
                        <div className="reimburse-tools"><FilePicker label="添加票据或凭证" multiple onChoose={files=>addEvidence(line,files)}/>
                            {draft.lines.length>1&&<button className="text-button" type="button" onClick={()=>setDraft({...draft,lines:draft.lines.filter(item=>item.id!==line.id)})}>移除此明细</button>}</div>
                    </div>}
                </section>)}
                <button className="button" type="button" onClick={addLine} disabled={draft.lines.length>=MAX_REIMBURSEMENT_LINES}><Plus size={16}/>添加费用明细</button>
            </>:action&&view?<>
                {action.type==='advance'&&view.advanceOptions?<ReimbursementAdvance key={view.bill.id}
                    choices={view.advanceOptions} total={total(view.bill)} approved={view.bill.status==='approved'}
                    busy={!!busy} onPreview={previewAdvance} onCommit={settleAdvance}/>:action.type==='payment'?<>
                    <p className="reimburse-sub">应归还 {label(view.bill.contactId)} ¥ {total(view.bill)}</p>
                    {view.bankAccount!==undefined&&<ReimbursementBankAccount key={'payment-'+view.bill.id} target={{billId:view.bill.id}} summary={view.bankAccount}/>}
                    {!!view.payments.length&&<Field label="关联已有还款流水" value={action.values.entryId} onChange={value=>actionValue('entryId',value)} options={[[ '','按银行回单登记一笔还款'],...view.payments.map(item=>[item.id,`${item.date} · ${item.doc} · ¥ ${item.amount}`] as [string,string])]}/>}
                    {!action.values.entryId&&<div className="form-grid"><Field label="实际还款日" type="date" value={action.values.date} onChange={v=>actionValue('date',v)}/><Field label="实际还款金额（元）" value={action.values.amount} onChange={v=>actionValue('amount',v)}/></div>}
                    <Field label="银行回单号（选填）" value={action.values.bankRef} onChange={v=>actionValue('bankRef',v)}/>
                    <FilePicker label="上传银行回单" onChoose={files=>actionFile(files[0])}/>{action.file&&<ProofList files={[action.file]}/>}
                </>:action.type==='supplement'?<>
                    <p className="reimburse-sub">{action.line?.date} · {action.line?.purpose} · 原费用 ¥ {action.line?.amount}</p>
                    {standalone&&canRecognize&&<p className="field-tip">上传或从云盘选择的补票凭证会发给豆包助手提取票号和金额，请核对后再保存。</p>}
                    <FilePicker label={canRecognize?'上传发票并识别':'上传发票'} onChoose={files=>actionFile(files[0])}/>{action.file&&<ProofList files={[action.file]}/>}
                    <div className="form-grid"><Field label="发票号码" value={action.values.invoiceNumber} onChange={v=>actionValue('invoiceNumber',v)}/>
                        <Field label="票面税额（元）" value={action.values.invoiceTax} onChange={v=>actionValue('invoiceTax',v)}/>
                        <Field label="开票日（选填）" type="date" value={action.values.invoiceDate} onChange={v=>actionValue('invoiceDate',v)}/>
                        <Field label="重复核对说明（如有提示）" value={action.values.duplicateNote} onChange={v=>actionValue('duplicateNote',v)}/></div>
                </>:<>
                    <p className="reimburse-sub">{action.line?.purpose} · {action.line?.receiptStatus}。财务结论保存在明细，实际税务分录由财务另行登记。</p>
                    <div className="form-grid"><Field label="增值税进项抵扣" value={action.values.vatReview} onChange={v=>actionValue('vatReview',v)} options={options(VAT_REVIEW)}/>
                        <Field label="企业所得税税前扣除" value={action.values.incomeTaxReview} onChange={v=>actionValue('incomeTaxReview',v)} options={options(INCOME_TAX_REVIEW)}/>
                        <Field label="财务备注" value={action.values.taxNote} onChange={v=>actionValue('taxNote',v)}/></div>
                </>}
            </>:view?<>
                <div className="reimburse-banner"><div><b>{label(view.bill.projectId)}{view.bill.addonId?' · '+label(view.bill.addonId):''}</b><small>垫付人 {label(view.bill.contactId)} · {statusText[view.bill.status]}</small></div><strong>¥ {total(view.bill)}</strong></div>
                {view.bill.externalReceipt&&<p className="reimburse-sub">外部报销回执 {view.bill.externalReceipt}</p>}
                {view.bankAccount!==undefined&&<ReimbursementBankAccount key={view.bill.id} target={{billId:view.bill.id}} summary={view.bankAccount}/>}
                {view.bill.payment?<div className="reimburse-card reimburse-content"><b>已还款 ¥ {view.bill.payment.amount}</b><p>{view.bill.payment.date} · {view.bill.payment.doc}</p><ProofList files={view.bill.attachments||[]}/></div>:
                    view.bill.status==='approved'&&<p className="reimburse-sub">本单待还 ¥ {total(view.bill)}</p>}
                {view.advanceReceipt&&<AdvanceReceiptCard receipt={view.advanceReceipt}/>}
                {!!view.advanceOptions?.advances.length&&<div className="reimburse-card reimburse-content reimburse-advance-entry">
                    <div><b>备用金结算</b><small>选已预支的款项，原报销明细和票据可继续查看。</small></div>
                    <button className="button" onClick={()=>pickAction('advance')}>用备用金核销</button>
                </div>}
                {view.duplicates.length>0&&<div className="note warn"><div><b>发现可能重复的报销</b>{view.duplicates.map((d,i)=><p key={i}>{d.message}</p>)}
                    {view.canReview&&<Field label="重复核对说明" value={reviewNote} onChange={setReviewNote}/>}</div></div>}
                {view.bill.lines.map((line,index)=><section className="reimburse-card reimburse-content" key={line.id}>
                    <div className="reimburse-detail-line"><b>{index+1}. {line.category||'待补类别'} · {line.purpose||'待补用途'}</b><strong>¥ {line.amount||'—'}</strong></div>
                    <p>{line.date||'待补发生日'} · {line.merchant||'待补原收款商家'}</p>
                    <div className="reimburse-tax"><span className={'badge '+(line.receiptStatus==='待补票'?'orange':'green')}>{line.receiptStatus}</span><span>进项 {line.vatReview}</span><span>所得税税前 {line.incomeTaxReview}</span></div>
                    {(line.invoiceNumber||line.invoiceTax)&&<small>发票 {line.invoiceNumber||'—'} · 税额 {line.invoiceTax||'待核对'}{line.invoiceDate?' · 开票日 '+line.invoiceDate:''}</small>}
                    {line.supplement&&<small>补票时间 {line.supplement.at.slice(0,10)}</small>}
                    {line.taxNote&&<small>财务备注 {line.taxNote}</small>}
                    <ProofList files={line.attachments}/>
                    {view.bill.status!=='draft'&&<div className="reimburse-tools">{line.receiptStatus==='待补票'&&<button type="button" className="text-button" onClick={()=>pickAction('supplement',line)}>补票</button>}
                        {view.canReview&&<button type="button" className="text-button" onClick={()=>pickAction('tax',line)}>财务核对</button>}</div>}
                </section>)}
                <div className="reimburse-tools"><button className="button" onClick={exportBill}><Download size={15}/>导出明细 CSV</button>
                    <button className="text-button" onClick={()=>show(view.bill.id)}>刷新状态</button>
                    {view.bill.status==='draft'&&<><button className="text-button" onClick={()=>startDraft(view.bill)}>编辑草稿</button>
                        <button className="text-button" onClick={()=>{if(window.confirm('删除这张未入账的报销草稿？'))run('删除草稿',()=>command({action:'discard',id:view.bill.id,expectedVersion:view.bill.version}));}}>删除草稿</button></>}</div>
            </>:<>
                {!listed.length&&<p className="reimburse-empty">还没有项目报销单。可以把同一项目、同一人垫付的零散费用放进一张单。</p>}
                {listed.map(bill=><button type="button" className="reimburse-row reimburse-card" key={bill.id} onClick={()=>show(bill.id)}>
                    <span><b>{label(bill.projectId)}</b><small>{label(bill.contactId)} · {bill.lines.length} 条明细 · {statusText[bill.status]}</small><small>{bill.code}</small></span>
                    <strong>¥ {total(bill)}</strong><ChevronRight size={16}/></button>)}
            </>}
            </fieldset>
        </div>
        <footer className="reimburse-footer">{draft?<button className="button primary" disabled={!!busy} onClick={saveDraft}>保存草稿</button>:
            action?action.type!=='advance'&&<button className="button primary" disabled={!!busy} onClick={submitAction}>{action.type==='payment'?'确认还款记录':action.type==='supplement'?'保存补票':'保存财务核对'}</button>:
                view?view.canReview&&['draft','approved'].includes(view.bill.status)&&<button className="button primary" disabled={!!busy} onClick={view.bill.status==='draft'?approve:()=>pickAction('payment')}>{view.bill.status==='draft'?'审核并入账':'登记整单还款'}</button>:
                    <>{canReceive&&<button className="button" disabled={!!busy} onClick={()=>setExternal(true)}><Link2 size={16}/>外部报销</button>}
                        <button className="button primary" disabled={!!busy} onClick={()=>startDraft()}><Plus size={16}/>新建报销单</button></>}</footer>
    </section></div>;
}
