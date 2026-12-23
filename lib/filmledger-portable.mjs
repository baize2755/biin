// Keep this small enough to embed in the offline checker. This validates the
// carrier format only. No key or plaintext is present in a ledger export.
export function legacyEmptyDelete(a){
 return a?.action==='manualDelete'&&a.before==='{}'&&a.after===''&&
  typeof a.record_id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(a.record_id);
}

export function receiptCheck(){
 const bills=new Map(),receipts=new Map();
 function accept(row,id){
  if(!row||!Object.hasOwn(row,'externalBankEnvelope'))return true;
  const {externalBankEnvelope:sealed,externalReceipt:receipt}=row;
  if(row.kind!=='projectReimbursement'||row.id!==id||typeof id!=='string'||
     !/^external-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)||
     typeof receipt!=='string'||!/^BXW-[A-F0-9]{16}$/.test(receipt)||
     typeof sealed!=='string'||sealed.length<160||sealed.length>4096||!/^[A-Za-z0-9_-]+$/.test(sealed))return false;
  // A base64url value must not have padding, extra unused bits or missing bytes.
  const raw=sealed.replaceAll('-','+').replaceAll('_','/');
  if(raw.length%4===1||btoa(atob(raw)).replace(/=+$/,'')!==raw)return false;
  const current=bills.get(id);
  if(current)return current.receipt===receipt&&current.sealed===sealed;
  if(receipts.has(receipt))return false;
  bills.set(id,{receipt,sealed});
  receipts.set(receipt,id);
  return true;
 }
 return {accept,get size(){return bills.size}};
}
