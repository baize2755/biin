type Row=Record<string,any>;

export function restoreReceiptDraft(initial:Row, draft:Row|undefined, records:Row[]):Row {
 if(!draft?.record || draft.record.id!==initial.id)return initial;
 const entry=draft.record;
 // A second entry could have been posted while the first was in the queue.
 // Only replace an untouched auto-number. User-entered IDs go through normal validation.
 if(draft.existing || draft.edited?.includes('doc') || !/^YW-\d{6}-\d{4,8}$/.test(entry.doc))return entry;
 const used=new Set(records.filter(item=>item.id!==entry.id && ['entry','labor','adjustment'].includes(item.kind)).map(item=>item.doc));
 if(!used.has(entry.doc))return entry;
 let suffix=Number(entry.doc.slice(10));
 let doc=entry.doc;
 while(used.has(doc))doc=entry.doc.slice(0,10)+String(++suffix).padStart(4,'0');
 return {...entry,doc};
}

export function receiptIssue(error:unknown):string {
 const text=(error instanceof Error?error.message:String(error||'')).trim();
 if(!text || /暂未完成此操作|云端操作未完成|内部服务器错误|Internal Server Error|Unexpected token|SyntaxError/i.test(text))
  return '工作台未收到可用的识别结果。可直接重试这份附件。若只有 PDF 失败，可改用清晰的票面图片，或继续手动填写。';
 if(/failed to fetch|networkerror|load failed|ERR_CONNECTION|^offline$/i.test(text))
  return '浏览器未能连接到工作台。请确认工作台程序仍在运行，网络恢复后再重试。';
 if(/^(?:timeout|timed out|(?:the )?(?:request|operation|signal) .*abort.*|AbortError)/i.test(text))
  return '等待识别结果超时。可直接重试当前附件，无需再次上传。';
 if(/ark-[a-z\d-]{15,}|authorization:|bearer\s|<\/?html|^\s*\{/.test(text.toLowerCase()))
  return '票据识别服务返回异常。可重试当前附件，或先手动填写。';
 return text.slice(0,360);
}
