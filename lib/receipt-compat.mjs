// Compatibility with the recognition response used by the separately supplied Harmony app.
export function legacyReceipt(result){
 const docs=result.documents||[],doc=docs[0]||{},multiple=docs.length!==1,negative=doc.redInvoice===true||doc.totalAmount<0||doc.netAmount<0||doc.taxAmount<0;
 const currency=['CNY','RMB','人民币'].includes(doc.currency)?'CNY':doc.currency||'';
 const scalar=n=>n===null||n===undefined?'':Number(n).toFixed(2);
 const allowed=!multiple&&!negative&&!doc.inconsistent&&currency==='CNY'&&['invoice','receipt'].includes(doc.kind);
 const fields={date:doc.kind==='receipt'?doc.paymentDate||'':doc.issueDate||'',amount:scalar(doc.totalAmount),net_amount:scalar(doc.netAmount),vat:doc.kind==='invoice'?scalar(doc.taxAmount):'',rate:doc.kind==='invoice'&&doc.taxRate!==null&&doc.taxRate!==undefined?String(doc.taxRate):'',invoice:doc.invoiceNumber||'',seller:doc.seller?.name||'',buyer:doc.buyer?.name||'',payer:doc.payer?.name||'',payee:doc.payee?.name||'',currency,memo:doc.summary||''};
 const confidenceKeys={date:doc.kind==='receipt'?'paymentDate':'issueDate',amount:'totalAmount',net_amount:'totalAmount',vat:'taxAmount',rate:'taxRate',invoice:'invoiceNumber',memo:'summary'};
 const field_confidence={},needs_review=[];
 for(const key of Object.keys(fields)){const confidence=doc.confidence?.[confidenceKeys[key]||key]||(key==='date'?doc.confidence?.date:0)||0;field_confidence[key]=confidence>=.8?'high':confidence>0?'medium':'low';if(key!=='currency'&&(!fields[key]||confidence<.8))needs_review.push(key);}
 if(!allowed)for(const key of ['date','amount','net_amount','vat','rate','invoice','memo'])if(!needs_review.includes(key))needs_review.push(key);
 // Multiple independent documents never expose an arbitrary first total to old clients.
 if(multiple)for(const key of Object.keys(fields))if(key!=='currency')fields[key]='';
 const warnings=[...(result.warnings||[]),...docs.flatMap(d=>d.warnings||[])];if(multiple)warnings.push('此附件含多张票据，请在网页中选择一张，或分别上传；未自动相加');
 let source='豆包票据识别';
 if(result.source==='pdf-text')source='PDF 本地文本提取';
 else if(result.source==='pdf-and-ai')source='PDF 文本与豆包票据识别';
 return {...fields,document_type:doc.kind||'unknown',multiple_documents:multiple,red_invoice:!!negative,auto_fill_allowed:allowed,field_confidence,needs_review,warnings:[...new Set(warnings)],duplicate_records:doc.duplicateRecords||[],attachment_id:result.fileId,model:result.model,source,notice:'仅识别票面事实，核对后由本人保存。',documents:docs};
}
