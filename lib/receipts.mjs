// Receipt data is advisory. Posting still uses the existing validation/audit path.
import {typeInfo} from './ledger.mjs';

const text=(v,max=200)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
const idText=v=>text(v,64).replace(/\s/g,'');
const key=v=>text(v).replace(/[\s（）()]/g,'').toUpperCase();
const date=v=>{const s=text(v,20).replace(/[年/.]/g,'-').replace(/月/g,'-').replace(/日/g,'');const m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);if(!m)return '';const d=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');return !Number.isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d?d:''};
const amount=v=>{if(v===null||v===undefined||v==='')return null;if(typeof v!=='number'&&typeof v!=='string')return null;const s=String(v).replace(/[,，\s¥￥元]/g,'');if(!/^-?\d{1,11}(\.\d{1,2})?$/.test(s))return null;const n=Number(s);return Number.isFinite(n)&&Math.abs(n)<=1e10?Math.round(n*100)/100:null};
const party=p=>({name:text(p?.name),taxId:idText(p?.taxId),address:text(p?.address),phone:text(p?.phone,80),bank:text(p?.bank),bankAccount:idText(p?.bankAccount)});
const empty=v=>v===null||v===undefined||v==='';
const score=value=>{const n=typeof value==='string'&&/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)?Number(value):value;return typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1?n:0;};
export const RECEIPT_LABELS={date:'业务日期',amount:'金额',vat:'票面税额',rate:'税率',invoice:'发票号码',memo:'摘要',contactId:'合作方',projectId:'归属项目'};

export function normalizeReceiptResult(result){
 if(!result||!Array.isArray(result.documents)||result.documents.length>12)throw Error('豆包未返回有效票据信息，请重试');
 const warnings=(Array.isArray(result.warnings)?result.warnings:[]).map(v=>text(v,240)).filter(Boolean).slice(0,12),documents=[];
 for(const raw of result.documents){
  if(!raw||!['invoice','receipt','other'].includes(raw.kind))continue;
  const confidence={};for(const name of ['date','totalAmount','taxAmount','taxRate','invoiceNumber','seller','buyer','payer','payee','summary','projectName','travel','kind'])confidence[name]=score(raw.confidence?.[name]);
  let invoiceNumber=idText(raw.invoiceNumber);if(invoiceNumber&&!/^[A-Za-z0-9-]{4,64}$/.test(invoiceNumber))invoiceNumber='';
  let rate=raw.taxRate===null||raw.taxRate===undefined||raw.taxRate===''?null:Number(String(raw.taxRate).replace(/[%％]/g,''));if(!Number.isFinite(rate)||rate<0||rate>100)rate=null;
  for(const name of ['issueDate','serviceDate','paymentDate','documentDate'])confidence[name]=score(raw.confidence?.[name]??raw.confidence?.date);
  const doc={kind:raw.kind,invoiceType:text(raw.invoiceType,100),invoiceNumber,issueDate:date(raw.issueDate),serviceDate:date(raw.serviceDate),paymentDate:date(raw.paymentDate),documentDate:date(raw.documentDate),currency:text(raw.currency,12).toUpperCase(),totalAmount:amount(raw.totalAmount),netAmount:amount(raw.netAmount),taxAmount:amount(raw.taxAmount),taxRate:rate,seller:party(raw.seller),buyer:party(raw.buyer),payer:party(raw.payer),payee:party(raw.payee),summary:text(raw.summary),projectName:text(raw.projectName),confidence,warnings:[]};
  const amounts=[doc.totalAmount,doc.netAmount,doc.taxAmount].filter(n=>n!==null);
  doc.redInvoice=amounts.some(n=>n<0);
  if(doc.redInvoice&&amounts.some(n=>n>0)){doc.inconsistent=true;doc.warnings.push('票面金额正负号不一致，金额与税额未自动填入，请核对红字信息');}
  if(typeof raw.invoiceNumber==='number')doc.warnings.push('发票号码未按文本返回，已留空以避免长号码丢失精度');
  if(!['CNY','RMB','人民币'].includes(doc.currency))doc.warnings.push('币种未明确为人民币，金额需核对后手动采用');
  if(doc.totalAmount!==null&&doc.netAmount!==null&&doc.taxAmount!==null&&Math.abs(Math.round(doc.totalAmount*100)-Math.round(doc.netAmount*100)-Math.round(doc.taxAmount*100))>2){doc.warnings.push('价税合计与金额、税额不一致，金额和税额未自动填入');doc.inconsistent=true;}
  if(doc.taxAmount!==null&&doc.totalAmount!==null&&Math.abs(doc.taxAmount)>Math.abs(doc.totalAmount)){doc.inconsistent=true;doc.warnings.push('税额大于价税合计，请核对原件');}
  if(doc.kind==='other')doc.warnings.push('这份附件未识别为发票或付款凭证，未自动填入金额');
  if(!doc.invoiceNumber&&doc.totalAmount===null&&!doc.summary&&!doc.serviceDate&&!doc.paymentDate&&!doc.documentDate&&!doc.issueDate&&!doc.seller.name&&!doc.payee.name)continue;
  const same=documents.find(x=>doc.kind==='invoice'&&doc.invoiceNumber&&x.invoiceNumber===doc.invoiceNumber);
  if(same){if(JSON.stringify([same.totalAmount,same.taxAmount,same.buyer.taxId,same.seller.taxId])!==JSON.stringify([doc.totalAmount,doc.taxAmount,doc.buyer.taxId,doc.seller.taxId])){same.inconsistent=true;same.warnings.push('同一发票号的不同页面存在信息冲突，请核对');}continue;}
  documents.push(doc);
 }
 if(!documents.length)throw Error('没有识别到清晰的票据信息，附件已保留；请换清晰图片或重试');
 return {documents,warnings};
}

export function receiptSuggestions(doc,records,context={}){
 const fields={},warnings=[...doc.warnings],company=records.find(r=>r.kind==='settings')||{},category=typeInfo(context.entryType)?.[4];
 if(doc.kind==='other')return {fields,warnings,duplicateRecords:[]};
 const confident=name=>doc.confidence[name]>=.8;
 const numericOK=['CNY','RMB','人民币'].includes(doc.currency)&&!doc.inconsistent&&doc.kind!=='other';
 const negative=doc.redInvoice===true;
 if(negative&&context.entryType!=='discount')warnings.push('识别到红字/负数票据，请先选择相应业务场景，金额未自动填入');
 if(numericOK&&(!negative||context.entryType==='discount')){
  if(category==='tax'){if(doc.taxAmount!==null&&confident('taxAmount'))fields.amount=Math.abs(doc.taxAmount);warnings.push('当前为税额业务，仅填票面税额；实际抵扣条件及属期仍按原业务核实');}
  else if(doc.totalAmount!==null&&confident('totalAmount'))fields.amount=Math.abs(doc.totalAmount);
  if(doc.kind==='invoice'&&doc.taxAmount!==null&&confident('taxAmount')&&['sale','cost',undefined].includes(category))fields.vat=Math.abs(doc.taxAmount);
  if(doc.kind==='invoice'&&doc.taxRate!==null&&confident('taxRate')&&['sale','cost',undefined].includes(category))fields.rate=doc.taxRate;
 }
 if(doc.invoiceNumber&&confident('invoiceNumber'))fields.invoice=doc.invoiceNumber;
 if(confident('date')){const d=doc.kind==='receipt'?doc.paymentDate:doc.issueDate;if(d)fields.date=d;}
 if(doc.summary&&confident('summary'))fields.memo=doc.summary;
 if(doc.kind==='invoice'&&fields.date)warnings.push('业务日期采用开票日期，请按实际业务发生时间核对');
 if(doc.kind==='invoice'&&(doc.taxAmount===null||!confident('taxAmount')))warnings.push('票面税额未清晰识别，请核对税额后再保存；不要把未知税额当作0');
 if(doc.kind==='invoice'&&doc.taxRate===null)warnings.push('票面包含多税率或税率未明确，原税率未自动改动，请核对');
 if(doc.kind==='receipt')warnings.push('付款凭证不代表已取得发票或符合抵扣条件，凭证状态保持原设置');
 if(Object.entries(doc.confidence).some(([k,v])=>['totalAmount','date','invoiceNumber','taxAmount'].includes(k)&&v>0&&v<.8))warnings.push('部分信息识别不清，低置信度字段未自动填入');
 const isOwn=p=>company.taxId&&p.taxId?key(company.taxId)===key(p.taxId):!!(company.name&&p.name&&key(company.name)===key(p.name));
 let counterparty=null,side='';
 if(doc.kind==='invoice'){
  const buyerOwn=isOwn(doc.buyer),sellerOwn=isOwn(doc.seller);
  if(buyerOwn&&!sellerOwn){counterparty=doc.seller;side='seller';if(category==='sale')warnings.push('票面购买方为本公司，请核对当前收入业务场景');}
  else if(sellerOwn&&!buyerOwn){counterparty=doc.buyer;side='buyer';if(category==='cost')warnings.push('票面销售方为本公司，请核对当前支出业务场景');}
  else if(!buyerOwn&&!sellerOwn&&['sale','cost'].includes(category)){side=category==='sale'?'buyer':'seller';counterparty=doc[side];warnings.push('票面未匹配本公司，合作方按当前业务场景匹配，请核对');}
  else warnings.push('无法确定票据与本公司的收支关系，请确认业务场景和合作方');
 }else if(doc.kind==='receipt'){
  if(isOwn(doc.payer)&&!isOwn(doc.payee)){counterparty=doc.payee;side='payee';}
  else if(isOwn(doc.payee)&&!isOwn(doc.payer)){counterparty=doc.payer;side='payer';}
  else warnings.push('付款凭证未明确本公司收付款方向，合作方请手动选择');
 }
 let contactDraft;
 if(counterparty?.name&&confident(side)){
  const contacts=records.filter(r=>r.kind==='contact');
  const taxMatches=counterparty.taxId?contacts.filter(r=>r.taxId&&key(r.taxId)===key(counterparty.taxId)):[];
  const nameMatches=contacts.filter(r=>key(r.name)===key(counterparty.name));
  const matches=taxMatches.length?taxMatches:nameMatches;
  if(matches.length===1){const c=matches[0];if(c.taxId&&counterparty.taxId&&key(c.taxId)!==key(counterparty.taxId))warnings.push('合作方名称相同但税号不同，请手动核对');else fields.contactId=c.id;}
  else if(matches.length>1)warnings.push('有多条相同合作方资料，请手动选择');
  else contactDraft={...counterparty,role:['buyer','payer'].includes(side)?'客户':'供应商'};
 }
 if(doc.projectName&&confident('projectName')){const matches=records.filter(r=>r.kind==='project'&&key(r.name)===key(doc.projectName));if(matches.length===1)fields.projectId=matches[0].id;else warnings.push('项目名称未唯一匹配，请选择归属项目');}
 const duplicateRecords=doc.invoiceNumber?records.filter(r=>r.kind==='entry'&&r.id!==context.recordId&&r.invoice===doc.invoiceNumber).slice(0,12).map(r=>({id:r.id,doc:r.doc,date:r.date})):[];
 if(duplicateRecords.length)warnings.push('相同发票号码已存在 '+duplicateRecords.length+' 笔记录，请确认是否属于合理分摊，避免重复记账');
 return {fields,contactDraft,warnings:[...new Set(warnings)],duplicateRecords};
}

// Read the latest form at response time. Never overwrite edits made during recognition.
export function mergeReceiptFields(current,fields,{baseline={},edited=new Set(),existing=false}={}){
 const record={...current},applied=[],conflicts=[];
 for(const [name,value] of Object.entries(fields||{})){
  if(!(name in RECEIPT_LABELS)||empty(value))continue;
  if(String(current[name]??'')===String(value))continue;
  const replaceDefault=!existing&&['date','rate'].includes(name)&&!edited.has(name)&&String(current[name]??'')===String(baseline[name]??'');
  if(!edited.has(name)&&(empty(current[name])||replaceDefault)){record[name]=value;applied.push(name);}
  else conflicts.push({field:name,value,current:current[name]??''});
 }
 return {record,applied,conflicts};
}
