import React,{useState} from 'react';

type Source = {id:string;doc:string;date:string;amount:string;memo?:string;remaining?:string};
type Correction = {id:string;doc:string;date:string;memo:string;credit:string};
type Receipt = {allocations:Source[];expenses:{id:string;doc:string;date:string}[];correction?:{id:string;doc:string;date:string};remaining?:string;revision?:number};
export type AdvanceOptions = {advances:Source[];expenses:Source[];corrections:Correction[]};
export type AdvanceReceipt = Receipt;
export type AdvanceSelection = {advanceIds:string[];expenseIds:string[];correctionId:string};

export function AdvanceReceiptCard({receipt}:{receipt:Receipt}){
    return <section className="reimburse-card reimburse-content reimburse-advance-receipt">
        <b>{receipt.remaining===undefined?'已用备用金核销':'本次分摊'}</b>
        <dl>{receipt.allocations.map(row=><div key={row.id}>
            <dt>{row.date} · {row.doc}</dt><dd>¥ {row.amount}</dd>
        </div>)}</dl>
        {receipt.remaining!==undefined&&<p>所选预支核销后可用 <strong>¥ {receipt.remaining}</strong></p>}
        {receipt.expenses.length>0&&<small>沿用核销 {receipt.expenses.map(row=>row.doc).join('、')}</small>}
        {receipt.correction&&<small>更正凭证 {receipt.correction.doc}</small>}
    </section>;
}

function SelectRows({rows,selected,onChange,advance=false}:{rows:Source[];selected:string[];onChange:(ids:string[])=>void;advance?:boolean}){
    return <div className="reimburse-advance-list">{rows.map(row=><label className="reimburse-advance-choice" key={row.id}>
        <input type="checkbox" checked={selected.includes(row.id)} onChange={event=>onChange(event.target.checked?
            [...selected,row.id]:selected.filter(id=>id!==row.id))}/>
        <span><b>{row.date} · {row.doc || '流水'}</b><small>{advance?'目前可用 ¥ '+row.remaining:row.memo}</small></span>
        <strong>¥ {row.amount}</strong>
    </label>)}</div>;
}

export function ReimbursementAdvance({choices,total,approved,busy,onPreview,onCommit}:{
    choices:AdvanceOptions;total:string;approved:boolean;busy:boolean;
    onPreview:(selection:AdvanceSelection)=>Promise<Receipt|undefined>;onCommit:(selection:AdvanceSelection,revision?:number)=>void;
}){
    const [existing,setExisting]=useState(approved&&choices.expenses.length>0);
    const [advanceIds,setAdvances]=useState<string[]>([]),[expenseIds,setExpenses]=useState<string[]>([]);
    const [correctionId,setCorrection]=useState(''),[preview,setPreview]=useState<Receipt>();
    const selection={advanceIds,expenseIds:existing?expenseIds:[],correctionId};
    const ready=advanceIds.length>0&&(!existing||expenseIds.length>0);
    const credit=existing?'1405':'1221';
    function updateSource(value:boolean){setExisting(value);setExpenses([]);setCorrection('');setPreview(undefined);}
    return <div className="reimburse-advance">
        <div className="reimburse-banner"><b>本单需核销</b><strong>¥ {total}</strong></div>
        {choices.expenses.length>0&&<label className="field"><span>费用处理</span>
            <select value={existing?'existing':'report'} onChange={event=>updateSource(event.target.value==='existing')}>
                <option value="report">按本单费用核销</option><option value="existing">关联已有核销</option>
            </select>
        </label>}
        {existing&&<section className="reimburse-card reimburse-content"><b>原核销流水</b>
            <p>勾选实际对应本单的流水，合计须为 ¥ {total}。</p>
            <SelectRows rows={choices.expenses} selected={expenseIds} onChange={ids=>{setExpenses(ids);setPreview(undefined);}}/>
        </section>}
        <section className="reimburse-card reimburse-content"><b>选择预支备用金</b>
            <p>{existing?'原核销的金额会在核对时计入可分摊额。':'可选多笔，按预支日期从早到晚分摊。'}</p>
            <SelectRows rows={choices.advances} selected={advanceIds}
                onChange={ids=>{setAdvances(ids);setPreview(undefined);}} advance/>
        </section>
        {approved&&choices.corrections.length>0&&<label className="field"><span>核对已有调整凭证</span>
            <select value={correctionId} onChange={event=>setCorrection(event.target.value)}>
                <option value="">请选择</option>
                {choices.corrections.filter(row=>row.credit===credit).map(row=><option value={row.id} key={row.id}>{row.date} · {row.doc} · {row.memo}</option>)}
                <option value="new">确认本单尚未更正，生成更正凭证</option>
            </select>
        </label>}
        {preview&&<AdvanceReceiptCard receipt={preview}/>}
        <div className="reimburse-tools">
            <button className="button primary" type="button" disabled={busy||!ready||(!!preview&&approved&&choices.corrections.length>0&&!correctionId)}
                onClick={async()=>{if(preview)onCommit(selection,preview.revision);else setPreview(await onPreview(selection));}}>
                {preview?'确认核销':'核对核销金额'}
            </button>
        </div>
    </div>;
}
