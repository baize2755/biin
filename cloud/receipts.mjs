import {tagAnalysis} from './analysis-tags.mjs';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {readPortablePdf} from './portable-pdf.mjs';
import {OWNER} from '../desktop/store.mjs';
import {normalizeReceiptResult,receiptSuggestions} from '../lib/receipts.mjs';
import {reimbursementVoucher} from '../lib/reimbursement-vouchers.mjs';
import {parseReimbursementPdfText} from '../lib/reimbursement-pdf.mjs';
const MAX_BYTES=8*1024*1024;

export function validateReceiptBytes(bytes,mime){
 if(!bytes.length||bytes.length>MAX_BYTES)throw Error('票据文件须为1字节至8MB');
 const valid=mime==='application/pdf'?bytes.subarray(0,5).equals(Buffer.from('%PDF-')):mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/webp'?bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP':false;
 if(!valid)throw Error('附件内容与PDF/JPG/PNG/WebP格式不符，原附件保留');
}
export async function receiptImages(bytes,mime){
 validateReceiptBytes(bytes,mime);
 if(mime!=='application/pdf')return [{mime,bytes}];
 return (await readPortablePdf(bytes,{mode:'images'})).pages.map(p=>p.image);
}

function printedInvoice(text){
 // PDFium sometimes inserts line breaks between Chinese labels and values.
 // Only use single-page, explicit printed fields. Never infer tax or VAT.
 const original=text.normalize('NFKC');
 const source=original
  .replace(/电\s*子\s*发\s*票\s*\(\s*((?:增值税)?(?:专用|普通)发票|铁路电子客票)\s*\)/g,'\n电子发票($1)  ')
  .replace(/(发\s*票\s*号\s*码|开\s*票\s*日\s*期)\s*:\s*/g,(_,s)=>s.replace(/\s/g,'')+':')
  .replace(/价\s*税\s*合\s*计/g,'价税合计')
  .replace(/\(\s*小\s*写\s*\)\s*:?\s*/g,'(小写)');
 const printed=parseReimbursementPdfText(source);
 if(!printed||printed.amountConflict)return null;
 if(printed.voucherType==='invoice'){
  // Account for PDFium collapsing spaces between the two printed subtotals.
  const money=String.raw`(-?\d{1,11}(?:\.\d{1,2})?)`;
  const compact=source.replace(/[,，]/g,'');
  const pattern=new RegExp('^\\s*合\\s*计\\s*¥\\s*'+money+'\\s*¥\\s*'+money+'[ \\t]*$','gm');
  const sums=[...compact.matchAll(pattern)];
  if(sums.length===1){
   printed.netAmount??=Number(sums[0][1]);
   printed.taxAmount??=Number(sums[0][2]);
  }
  const totals=[...compact.matchAll(/\(小写\)\s*¥?\s*(-?\d{1,11}\.\d{2})(?![\d.])/g)];
  if(totals.length===1&&compact.includes('价税合计'))printed.totalAmount??=Number(totals[0][1]);
 }
 return printed;
}

async function receiptPdf(bytes,mode){
 const {pages}=await readPortablePdf(bytes,{mode});
 const printed=pages.length===1?printedInvoice(pages[0].text):null;
 const images=pages.map(p=>p.image).filter(Boolean);
 const text=images.length?'':pages.map((p,i)=>'第 '+(i+1)+' 页\n'+p.text).join('\n\n');
 return {printed,images,text};
}

const safeError=(e)=>e?.arkSafe===true||e?.receiptSafe===true;
const readable=(e,defaultMessage)=>safeError(e)?String(e.message).slice(0,230):defaultMessage;
const receiptFailure=(message,status=422)=>Object.assign(Error(message),{status,receiptSafe:true});
function normalized(result){
 try{return normalizeReceiptResult(result)}
 catch{throw receiptFailure('豆包没有返回可用的票据字段，请核对原件是否清晰，或改上传票面截图。')}
}
function printedEntry(printed){
 if(!printed?.invoiceNumber||!printed.issueDate||printed.totalAmount==null||printed.amountConflict)return null;
 const parsed=normalized({documents:[{...printed,invoiceType:printed.documentTitle,confidence:{...printed.confidence,date:1}}]});
 const doc=parsed.documents[0];
 return doc.inconsistent||!doc.issueDate?null:doc;
}
function comparePrinted(parsed,printed){
 if(!printed||parsed.documents.length!==1)return;
 const doc=parsed.documents[0];
 if(doc.kind!=='invoice')return;
 const conflicts=[];
 for(const k of ['invoiceNumber','issueDate','totalAmount','taxAmount','netAmount']){
  if(printed[k]==null||printed[k]==='')continue;
  if(doc[k]==null||doc[k]===''||doc[k]===printed[k]){
   doc[k]=printed[k];doc.confidence[k]=1;
   if(k==='issueDate')doc.confidence.date=1;
   if(k==='invoiceNumber')doc.warnings=doc.warnings.map(s=>s.startsWith('发票号码未按文本返回')?'已按 PDF 票面补全发票号码，请核对。':s);
  }else conflicts.push(k);
 }
 // Recheck the merged fields in case the model dropped a sign/decimal.
 const cents=x=>Math.round(x*100);
 if(doc.taxAmount!=null&&(Math.abs(doc.taxAmount)>Math.abs(doc.totalAmount)||
    (doc.netAmount!=null&&Math.abs(cents(doc.netAmount)+cents(doc.taxAmount)-cents(doc.totalAmount))>2)))
  conflicts.push('totalAmount');
 const amounts=[doc.totalAmount,doc.netAmount,doc.taxAmount].filter(n=>n!=null);
 doc.redInvoice=amounts.some(n=>n<0);
 if(doc.redInvoice&&amounts.some(n=>n>0))conflicts.push('sign');
 if(conflicts.length){
  doc.inconsistent=true;
  if(conflicts.includes('invoiceNumber'))doc.confidence.invoiceNumber=0;
  if(conflicts.includes('issueDate'))doc.confidence.date=0;
  doc.warnings.push('PDF 票面与模型结果不一致，金额和冲突字段已暂停自动填写。请核对原件。');
 }
}

async function entryResult(raw,mime,bridge,render,modelRequest,context,allowText){
 const pdf=mime==='application/pdf'&&allowText?await receiptPdf(raw,'receipt'):null;
 const local=printedEntry(pdf?.printed);
 try{
  const response=pdf?.text?await bridge.recognizeText(pdf.text,context):
   await modelRequest(pdf?.images||await render(raw,mime),context);
  const parsed=normalized(response.result);
  comparePrinted(parsed,local);
  return {...parsed,source:pdf?.text?'pdf-and-ai':'vision',connection_id:response.connection_id,model:response.model,usage:response.usage};
 }catch(e){
  if(!local||e.status===403)throw e;
  const why=readable(e,'豆包本次未能完成识别。');
  return {source:'pdf-text',model:'pdf-text',usage:{},documents:[local],warnings:[why+' 已改用本机读取的票面字段，请核对原件。']};
 }
}


export async function recognizeReimbursementVoucher(bytes,mime,today,bridge,render=receiptImages) {
 const fail=receiptFailure;
 try { validateReceiptBytes(bytes,mime); }
 catch (error) { throw fail(error.message+'。可继续手填。',422); }
 const canReadText=typeof bridge.recognizeText==='function'&&render===receiptImages;
 const pdf=mime==='application/pdf'?await receiptPdf(bytes,bridge.localOnly||!canReadText?'text':'receipt'):null;
 const printed=pdf?.printed;
 const local=printed?{...reimbursementVoucher({documents:[printed]},today),source:'pdf-text'}:null;
 const complete=local&&['date','category','purpose','merchant','amount','invoiceNumber','invoiceDate'].every(key=>local.fields[key])&&
  (printed.voucherType==='rail_invoice'||local.fields.invoiceTax!==undefined);
 if(complete&&!canReadText)return local;
 if(bridge.localOnly){if(local)return local;throw fail('外部报销页只在本地读取文字，请手填或交由工作室内部识别。',422)}

 let images, response, vision;
 try { if(!canReadText||!pdf?.text)images=pdf?.images?.length?pdf.images:await render(bytes,mime); }
 catch (error) { if(local)return local; throw fail(error.message+'。可继续手填。',422); }
 try { response=images?await bridge.recognizeAsWorker(images):await bridge.recognizeText(pdf.text); }
 catch (e) { if(local&&e.status!==403)return local; if(safeError(e))throw e; throw fail('豆包暂未完成识别。可核对后手填，或稍后重试。',503); }
 try { vision=reimbursementVoucher(response.result,today); }
 catch { if(local)return local; throw fail('豆包返回的票据格式有误。附件仍在本页，可核对后手填，或稍后重试。',502); }

 if(!local)return {...vision,source:'vision'};
 if(vision.label==='同一附件有多张票据')return vision;
 if(vision.use!=='invoice'||vision.label!==local.label||
  (printed.invoiceNumber&&vision.fields.invoiceNumber&&printed.invoiceNumber!==vision.fields.invoiceNumber))return local;
 const fields={...vision.fields,...local.fields};
 if (printed.amountConflict || (printed.totalAmount!==null && local.fields.amount===undefined) ||
  printed.netAmount<0 || printed.taxAmount<0 || printed.paymentState==='refunded') {
  delete fields.amount;
  delete fields.invoiceTax;
 }
 return {...local,fields,source:'pdf-and-vision'};
}

export function createReceiptService({store,bridge,request,render=receiptImages,now=Date.now,analyzed}){
 const cache=new Map(),pending=new Map();let busy=false;
 const modelRequest=request||((images,context)=>bridge.recognize(images,context));
 async function status(headers){const s=await bridge.status(headers);return {configured:s.configured,model:s.model,mode:s.mode,budgeted:s.budgeted??true,source:s.source||'xiaobai',maxBytes:MAX_BYTES,maxPdfPages:6,automatic:true};}
 async function recognize(input,context={}){
  if(!input||!/^[a-f0-9-]{36}$/.test(input.fileId||'')||!['entry','reimbursement'].includes(input.kind))throw Object.assign(Error('请选择业务记录的凭证附件进行识别'),{status:400});
  const reimbursement=input.kind==='reimbursement';
  const file=store.sqlite.prepare('SELECT * FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,input.fileId);
  if(!file)throw Object.assign(Error('附件不存在，请先上传'),{status:404});
  if(file.size>MAX_BYTES||!['application/pdf','image/png','image/jpeg','image/webp'].includes(file.mime))throw Error('仅识别8MB以内的PDF/JPG/PNG/WebP票据');
  const config=reimbursement&&typeof bridge.recognizeText!=='function'?null:await bridge.status(context.headers);
  if(!reimbursement&&config&&!config.configured)throw Object.assign(Error('请在公司与设置连接豆包助手，附件已保留。'),{status:409});
  const raw=fs.readFileSync(store.filePath(file.object_key));validateReceiptBytes(raw,file.mime);
  const cacheKey=id=>crypto.createHash('sha256').update(raw).update(input.kind+':'+String(id)+':'+String(context.actor||'')).digest('hex');
  const hash=cacheKey(config?.connection_id||'voucher-v3');
  for(const [id,value] of cache)if(value.expires<now())cache.delete(id);
  let item=cache.get(hash),cached=!!item;
  if(item?.error)throw Object.assign(Error(item.error),{receiptSafe:true,arkSafe:item.arkSafe,status:item.status,retryAfter:Math.max(1,Math.ceil((item.expires-now())/1000))});
  if(!item){
   let task=pending.get(hash);
   if(!task){
    if(busy)throw Object.assign(Error('豆包正在识别另一份票据，请稍后重试；当前附件已保留'),{status:429});
    busy=true;
    task=(async()=>{
     try{
      let value, key=hash;
      if (reimbursement) {
       const today=new Date(now()).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
       value={voucher:await recognizeReimbursementVoucher(raw,file.mime,today,bridge,render)};
      } else {
       const result=await entryResult(raw,file.mime,bridge,render,modelRequest,context,
        !request&&render===receiptImages&&typeof bridge.recognizeText==='function');
       const {connection_id,...data}=result;
       value=data;
       if(connection_id)key=cacheKey(connection_id);
      }
      value.expires=now()+(value.source==='pdf-text'?60000:600000);
      if(cache.size>=32)cache.delete(cache.keys().next().value);cache.set(key,value);return value;
     }catch(e){
      // A timeout may already have consumed model quota. Never bill a blind retry.
      const status=e.status||502;
      const error=readable(e,e.message==='timeout'?'豆包识别超时。':'票据识别暂时失败，请检查豆包连接或上传清晰截图。');
      const arkSafe=e.arkSafe===true;
      if([400,401,403,409,413,422].includes(status))throw Object.assign(receiptFailure(error,status),{arkSafe});
      const message=error+' 附件已保留，60 秒后可重试。';
      if(cache.size>=32)cache.delete(cache.keys().next().value);
      cache.set(hash,{error:message,status,arkSafe,expires:now()+60000});
      throw Object.assign(receiptFailure(message,status),{arkSafe,retryAfter:60});
     }
    })();pending.set(hash,task);
   }
   try{item=await task;}finally{if(pending.get(hash)===task){pending.delete(hash);busy=false;}}
  }
  tagAnalysis(analyzed,context.actor,file.id,reimbursement?'reimbursement':'receipt',reimbursement?item.voucher:item);
  if(reimbursement)return {ok:true,fileId:file.id,...item.voucher};
  const records=store.snapshot().records;
  return {ok:true,fileId:file.id,model:item.model,source:item.source,cached,budgeted:config?.budgeted??true,usage:cached?{}:item.usage,warnings:item.warnings,documents:item.documents.map((doc,index)=>({...doc,key:String(index),extractionWarnings:doc.warnings,...receiptSuggestions(doc,records,{entryType:input.entryType,recordId:input.recordId})}))};
 }
 return {status,recognize};
}
