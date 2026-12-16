import React from 'react';
import {ReceiptText,RefreshCw,CheckCircle2,CircleAlert,LoaderCircle,RotateCcw} from 'lucide-react';
import {RECEIPT_LABELS} from '../lib/receipts.mjs';
export default function ReceiptResult({status,error,result,review,queued,onMinimize,onChoose,onRetry,onAdopt,onUndo,records,newContact}:any){
 if(status==='idle')return null;
 const display=(field:string,value:any)=>field==='contactId'||field==='projectId'?[...records,...(newContact?[newContact]:[])].find((r:any)=>r.id===value)?.name||'未匹配':field==='rate'?value+'%':String(value??'');
 return <div className={'receipt-result '+(error?'has-error':'')} aria-live="polite" aria-busy={status==='recognizing'}>
  <div className="receipt-result-title">{status==='recognizing'?<LoaderCircle size={16} className="spin"/>:error?<CircleAlert size={16}/>:<ReceiptText size={16}/>}<b>{status==='uploading'?'正在上传原件':status==='recognizing'?'豆包正在识别票据…':error?'附件已保留，识别未完成':status==='choose'?'识别到多张票据，请选本次记账的一张':result?.source==='pdf-text'||result?.model==='pdf-text'?'已从 PDF 原文提取':result?.source==='pdf-and-ai'?'已读取 PDF 并由豆包识别':'豆包已识别'}</b>{result?.cached&&<small>已复用识别结果</small>}</div>
  {status==='recognizing'&&<p>可继续填写，识别结果会保留手填内容。{queued&&<>关闭后任务仍会继续，稍后可在「AI 任务」查看。 <button className="text-button" type="button" onClick={onMinimize}>收起窗口</button></>}</p>}
  {error&&<><p role="alert">{error}</p>{onRetry&&<button className="button" type="button" onClick={onRetry}><RefreshCw size={13}/>重试识别</button>}</>}
  {status==='choose'&&<div className="receipt-choices">{result?.documents.map((d:any)=><button className="button" type="button" key={d.key} onClick={()=>onChoose(d)}><ReceiptText size={14}/>{d.invoiceNumber||d.summary||'票据 '+(Number(d.key)+1)} · {d.totalAmount===null?'金额待核对':d.currency+' '+d.totalAmount}</button>)}<p>每张票据分别记账，不会把不同发票的金额相加。</p></div>}
  {review&&status==='success'&&<>
   <div className="receipt-facts"><span>{review.document.invoiceType||(review.document.kind==='invoice'?'发票':'付款凭证')}</span>{review.document.invoiceNumber&&<span>号码 {review.document.invoiceNumber}</span>}{review.document.totalAmount!==null&&<span>{review.document.currency||'币种待核对'} {review.document.totalAmount.toFixed(2)}</span>}</div>
   <p className="receipt-applied"><CheckCircle2 size={14}/>{review.applied.length?'已填入 '+review.applied.map((k:string)=>(RECEIPT_LABELS as any)[k]).join('、'):'已有内容已保留，请核对下方识别结果'}</p>
   {newContact&&<p>保存时同步新增合作方：<b>{newContact.name}</b>{newContact.taxId?' · '+newContact.taxId:''}</p>}
   {review.conflicts?.length>0&&<div className="receipt-conflicts"><b>这些字段已有内容，请选择是否采用识别值</b>{review.conflicts.map((c:any)=><div key={c.field}><span>{(RECEIPT_LABELS as any)[c.field]}<small>{display(c.field,c.value)}</small></span><button type="button" className="text-button" onClick={()=>onAdopt(c)}>采用该值</button></div>)}</div>}
   {review.warnings?.length>0&&<ul className="receipt-warnings">{review.warnings.map((w:string,i:number)=><li key={i}>{w}</li>)}</ul>}
   <div className="receipt-result-actions"><small>尚未入账，确认后点击“保存并记账”。</small>{review.applied.length>0&&<button className="text-button" type="button" onClick={onUndo}><RotateCcw size={12}/>撤销本次填入</button>}</div>
  </>}
 </div>;
}
