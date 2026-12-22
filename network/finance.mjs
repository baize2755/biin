// Signed server-to-server commands. Called inside the hub's BEGIN IMMEDIATE.
// Only the specifically attached supporting document is shared, never a local ledger.
import {randomUUID} from 'node:crypto';
import {digest, fail, list, memberCode, number, obj, str} from './protocol.mjs';
import {splitCents, splitExpense} from '../lib/partnership-money.mjs';

export const financeSchema = `
CREATE TABLE IF NOT EXISTS joint_finance (
 id TEXT PRIMARY KEY, body TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS joint_evidence (
 book TEXT NOT NULL, line TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(book,line));
CREATE TABLE IF NOT EXISTS joint_bank_refs (
 sender TEXT NOT NULL, fingerprint TEXT NOT NULL, PRIMARY KEY(sender,fingerprint));
`;
const must=(condition,message='状态已变化，请刷新后核对。',status=409)=>{if(!condition)fail(message,status)};
const permit=condition=>must(condition,'当前身份无权执行这项资金操作。',403);
const choice=(value,allowed)=>{must(allowed.includes(value),'请核对操作类型。',400);return value};
const short=(v,label,max=120)=>str(v,label,max).replace(/[\r\n\t]+/g,' ');
const reference=v=>short(v,'业务单号或银行回单号',80);
const norm=s=>s.normalize('NFKC').replace(/\s+/gu,'').toUpperCase();
function bank(value){
  if(value===null)return null;
  const b=obj(value);
  const account=short(b.account,'对公账号',48).replace(/ /g,'');
  must(/^\d{8,32}$/.test(account),'请核对收款对公账号。',400);
  return {name:short(b.name,'对公户名'),bank:short(b.bank,'开户银行'),account};
}
function attachment(raw){
  const f=obj(raw),name=short(f.name,'材料名称');
  must(!/[\\/\u202a-\u202e\u2066-\u2069]/.test(name),'请核对材料名称。',400);
  const content=str(f.content,'文件',5592408);
  const bytes=Buffer.from(content,'base64');
  const ok=/\.pdf$/i.test(name)&&bytes.subarray(0,5).toString()==='%PDF-'||
    /\.png$/i.test(name)&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'||
    /\.jpe?g$/i.test(name)&&bytes.subarray(0,3).toString('hex')==='ffd8ff';
  must(ok&&bytes.length<=4194304&&content===bytes.toString('base64'),'请选择 4 MB 以内的 PDF、JPG 或 PNG 材料。',400);
  return {name,content};
}
function bill(x){
  const invoice=choice(x.invoice??'pending',['received','pending','none']);
  return {invoice,invoiceTitle:str(x.invoiceTitle??'','发票抬头',120,invoice==='received'),
    taxCents:number(x.taxCents??0,'已含税额',0,invoice==='none'?0:100000000000)};
}
export function description(raw){
  const x=obj(raw),kind=choice(x.kind,['claim','call']);
  return {kind,title:short(x.title,'费用名称',100),reason:str(x.reason,'用途',500),
    stage:kind==='call'?choice(x.stage,['prepay','progress','full']):'expense',
    amountCents:number(x.amountCents,'支付金额',1)};
}
export function cleanFinance(raw){
  const x=obj(raw),action=str(x.action,'资金操作',16);
  if(action==='list')return {action};
  const id=short(x.id,'业务标识',160);
  if(action==='file')return {action,id,lineId:short(x.lineId,'材料标识',64)};
  const requestId=str(x.requestId,'操作编号',80);
  must(/^[A-Za-z0-9_-]{8,80}$/.test(requestId),'请重新生成操作编号。',400);
  const command={action,id,version:number(x.version,'版本',1),requestId};
  const line=()=>({...command,lineId:short(x.lineId,'支出标识',64)});
  switch(action){
    case 'settings':return {...command,bank:bank(x.bank??null),delegates:list(x.delegates??[],20).map(memberCode),
      categories:str(x.categories??'','报销范围',300,false),limitCents:number(x.limitCents??0,'报销上限')};
    case 'submit':return {...command,...description(x),...bill(x),supplier:short(x.supplier,'供应商',100),
      ref:reference(x.ref),evidence:str(x.evidence,'依据',1000),
      explanation:str(x.explanation??'','用途摘要',360,false),source:x.source==='豆包'?'豆包':'模板',
      ...(x.file?{file:attachment(x.file)}:{})};
    case 'review':return {...line(),decision:choice(x.decision,['approve','return','reject']),
      note:str(x.note??'','审批说明',300,x.decision!=='approve')};
    case 'invoice':return {...line(),...bill(x)};
    case 'recognize':return {...line(),evidence:str(x.evidence,'结算依据',1000)};
    case 'vendorPaid':return {...line(),ref:reference(x.ref)};
    case 'pay':return {...command,code:memberCode(x.code),amountCents:number(x.amountCents,'本次汇款',1),ref:reference(x.ref)};
    case 'verify':return {...command,transferId:short(x.transferId,'付款标识',64),accept:choice(x.accept,[true,false])};
    default:fail('没有这项资金操作。',404);
  }
}
const hasPartnerships=db=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='partnerships'").get();
function contexts(db,code,id=null){
  const out=[];
  if(hasPartnerships(db)){
    const rows=db.prepare(`SELECT p.data FROM partnerships p JOIN partnership_readers r ON r.id=p.id
      WHERE r.code=? AND p.status IN ('active','settled') AND (? IS NULL OR p.id=?) ORDER BY p.updated DESC`).all(code,id,id);
    for(const {data} of rows){
      const p=JSON.parse(data);
      if(!p.shares.some(s=>s.code===code))continue;
      out.push({kind:'partnership',id:p.id,owner:p.owner,title:p.title,status:p.status,shares:p.shares,
        budgetCents:p.budgetCents,revenueCents:p.revenueCents,projectId:p.projectId,p});
    }
  }
  for(const row of db.prepare('SELECT data FROM orders WHERE (client=? OR supplier=?) AND (? IS NULL OR id=?) ORDER BY updated DESC').all(code,code,id,id)){
    const o=JSON.parse(row.data);
    if(!['accepted','revision','delivered','approved','paid','settled'].includes(o.status))continue;
    out.push({kind:'order',id:o.id,owner:o.from,title:o.title,status:o.status==='settled'?'settled':'active',
      shares:[{code:o.from,bps:10000},{code:o.to,bps:0}],budgetCents:0,revenueCents:o.amountCents,projectId:'',order:o});
  }
  return out;
}
function load(db,ctx){
  const row=db.prepare('SELECT body FROM joint_finance WHERE id=?').get(ctx.id);
  const data=row?JSON.parse(row.body):{seq:0,bank:null,delegates:[],limitCents:0,categories:'',lines:[],transfers:[]};
  // Include parent revision for stale approvals after settlement or legacy cost changes.
  data.version=data.seq+(ctx.p?.version??ctx.order.version);
  return data;
}
const approved=f=>f.lines.filter(l=>l.state==='approved');
const sum=(rows,fn=r=>r.amountCents)=>rows.reduce((s,r)=>s+fn(r),0);
const legacy=ctx=>ctx.p?.expenses.filter(e=>!e.financeId)??[];
function totals(ctx,f){
  const lines=approved(f);
  const costCents=sum(legacy(ctx))+sum(lines.filter(l=>l.recognized));
  const prepaidCents=sum(lines.filter(l=>l.paid&&!l.recognized));
  const requestedCents=sum(lines.filter(l=>!l.paid));
  return {costCents,prepaidCents,requestedCents,reservedCents:costCents+prepaidCents+requestedCents};
}
function namesFor(db){
  const names=new Map(),query=db.prepare('SELECT profile FROM members WHERE code=?');
  return code=>{
    if(!names.has(code))names.set(code,JSON.parse(query.get(code)?.profile??'{}').name||code);
    return names.get(code);
  };
}
// Signed bilateral balances, not gross reimbursements. Every outside payment
// credits its actual payer once. Only confirmed owner/member transfers settle debt.
function balances(ctx,f,name){
  const shares=ctx.shares,lines=approved(f);
  const expected=splitCents(ctx.revenueCents,shares),caps=splitCents(ctx.budgetCents,shares);
  const payouts=splitCents(ctx.p?.actualRevenueCents??0,shares);
  const rows=shares.map(({code,bps},i)=>{
    const before=sum(legacy(ctx),l=>l.parts[i].amountCents);
    const assigned=sum(lines,l=>l.parts[i].amountCents);
    const advancedCents=sum(lines.filter(l=>l.paid&&(l.kind==='call'?ctx.owner:l.by)===code));
    const paid=sum(f.transfers.filter(t=>t.state==='verified'&&t.from===code));
    const received=sum(f.transfers.filter(t=>t.state==='verified'&&t.to===code));
    const pendingCents=sum(f.transfers.filter(t=>t.state==='pending'&&[t.from,t.to].includes(code)));
    const delta=assigned-advancedCents-paid+received;
    return {code,name:name(code),bps,advancedCents,shareCents:before+assigned,
      dueCents:Math.max(0,delta),receiveCents:Math.max(0,-delta),pendingCents,
      expectedProfitCents:ctx.p?expected[i]-caps[i]:0,
      profitCents:ctx.p?.status==='settled'?payouts[i]-before-assigned:0,payoutCents:payouts[i]};
  });
  const others=rows.slice(1);
  rows[0].dueCents=sum(others,r=>r.receiveCents);
  rows[0].receiveCents=sum(others,r=>r.dueCents);
  return rows;
}
function visible(line,owner,code){return line.state==='approved'||owner===code||line.by===code}
function view(ctx,f,code,name){
  const owner=ctx.owner===code;
  const all=balances(ctx,f,name),my=all.find(r=>r.code===code);
  const lines=f.lines.filter(l=>visible(l,ctx.owner,code)).map(line=>{
    const {fileHash,...l}=line;
    return owner?l:{...l,parts:l.parts.filter(r=>r.code===code)};
  });
  return {id:ctx.id,kind:ctx.kind,title:ctx.title,owner:ctx.owner,status:ctx.status,version:f.version,
    projectId:owner?ctx.projectId:'',budgetCents:ctx.p?ctx.budgetCents:f.limitCents,revenueCents:ctx.revenueCents,
    ...totals(ctx,f),my,balances:owner?all:[my],bank:f.bank,delegates:owner?f.delegates:f.delegates.filter(c=>c===code),
    limitCents:f.limitCents,categories:f.categories,lines,
    transfers:f.transfers.filter(t=>t.from===code||t.to===code)};
}
function snapshot(db,code){
  const name=namesFor(db);
  return {code,books:contexts(db,code).map(ctx=>view(ctx,load(db,ctx),code,name))};
}
function refTaken(ctx,f,ref){
  return [...f.lines.filter(l=>['pending','approved'].includes(l.state)),...legacy(ctx)]
    .some(l=>l.ref&&norm(l.ref)===norm(ref));
}
export function checkOrderBankRef(db,code,ref){
  must(!db.prepare('SELECT 1 FROM joint_bank_refs WHERE sender=? AND fingerprint=?').get(code,digest(norm(ref))),
    '该回单已用于项目资金，请勿重复登记。');
}
function reserveBankRef(db,code,ref){
  // Old orders predate the shared transfer index. Compare only this payer's
  // own historical payments, leaving the original records untouched.
  const records=db.prepare(`SELECT json_extract(p.value,'$.ref') AS ref FROM orders o,
    json_each(o.data,'$.payments') p WHERE o.client=?`).iterate(code);
  for(const row of records)must(norm(row.ref)!==norm(ref),'此银行回单已用于委托付款。');
  must(db.prepare('INSERT OR IGNORE INTO joint_bank_refs(sender,fingerprint) VALUES(?,?)').run(code,digest(norm(ref))).changes,
    '该付款方已登记此银行回单。');
}
function allocate(ctx,f,line){
  const rows=[...legacy(ctx),...approved(f)];
  const used=sum(rows);
  const cap=ctx.p?ctx.budgetCents:f.limitCents;
  must(used+line.amountCents<=cap,'超出本次约定的报销额度或合伙预算。');
  const split=splitExpense(line.amountCents,used,cap,ctx.shares,
    ctx.shares.map((_,i)=>sum(rows,l=>l.parts[i].amountCents)));
  line.parts=ctx.shares.map(({code},i)=>({code,amountCents:split[i]}));
  line.state='approved';
  line.paid=line.kind==='claim';
  line.paidAt=line.paid?line.createdAt:'';
  line.recognized=line.paid;
}
function update(db,ctx,f,code,x,at){
  const owner=ctx.owner===code,partnership=!!ctx.p;
  const modifying=x.action==='settings'||x.action==='submit';
  must(ctx.status==='active'||(!partnership&&!modifying),'结算后不允许新申请或变更约定。');
  switch(x.action){
    case 'settings':{
      permit(owner);
      if(partnership){
        permit(x.delegates.every(c=>c!==code&&ctx.shares.some(s=>s.code===c)));
        if(f.bank&&JSON.stringify(x.bank)!==JSON.stringify(f.bank)){
          must(!f.transfers.some(t=>t.state==='pending')&&!balances(ctx,f,c=>c).slice(1).some(r=>r.dueCents),
            '仍有待汇入或待核实的款项，请先对账再更换公户。');
        }
        // A bank can be added after an initial claim has been approved.
        f.bank=x.bank;
        f.delegates=[...new Set(x.delegates)];
      }else{
        must(sum(f.lines.filter(l=>['pending','approved'].includes(l.state)))<=x.limitCents,'新上限不能低于已提交的报销金额。');
        must(!x.limitCents||x.categories,'请填写可报销范围。',400);
        f.limitCents=x.limitCents;f.categories=x.categories;
      }
      break;
    }
    case 'submit':{
      if(x.kind==='call'){
        permit(partnership&&(owner||f.delegates.includes(code)));
        must(f.bank,'请由发起方先设置收款公户。');
      }else permit(partnership||(!owner&&f.limitCents>0));
      must(!refTaken(ctx,f,x.ref),'该业务依据已申报，请核实原记录。');
      must(x.taxCents<=x.amountCents,'税额不能高于含税金额。',400);
      must(f.lines.length<1500,'单项目资金记录已达上限。');
      const {kind,stage,title,supplier,reason,amountCents,ref,invoice,invoiceTitle,taxCents,evidence,explanation,source}=x;
      const line={id:randomUUID(),by:code,createdAt:at,kind,stage,title,supplier,reason,amountCents,ref,invoice,
        invoiceTitle,taxCents,evidence,explanation,source,state:'pending',note:'',parts:[],paid:false,recognized:false,
        fileName:x.file?.name??'',vendorRef:'',paidAt:''};
      if(x.file){
        const bytes=Buffer.from(x.file.content,'base64');
        line.fileHash=digest(bytes);
        db.prepare('INSERT INTO joint_evidence(book,line,bytes) VALUES(?,?,?)').run(ctx.id,line.id,bytes);
      }
      if(owner)allocate(ctx,f,line);
      else {
        const cap=partnership?ctx.budgetCents:f.limitCents;
        must(totals(ctx,f).reservedCents+amountCents<=cap,'申请超过可用额度。');
        if(!partnership)must(sum(f.lines.filter(l=>['approved','pending'].includes(l.state)))+amountCents<=cap,'申请超过委托报销额度。');
      }
      f.lines.push(line);
      break;
    }
    case 'pay':{
      const other=owner?x.code:code;
      permit(other!==ctx.owner&&(owner||x.code===ctx.owner));
      const row=balances(ctx,f,c=>c).find(r=>r.code===other);
      permit(!!row);
      must(!row.pendingCents,'请先等待上一笔汇款核实。');
      if(!owner)must(f.bank,'请先联系发起方设置对公账户。');
      must((owner?row.receiveCents:row.dueCents)>=x.amountCents,'应付差额已变化，请核对后登记实际汇款。');
      reserveBankRef(db,code,x.ref);
      f.transfers.push({id:randomUUID(),createdAt:at,from:code,to:x.code,amountCents:x.amountCents,
        ref:x.ref,state:'pending'});
      break;
    }
    case 'verify':{
      const t=f.transfers.find(r=>r.id===x.transferId);
      permit(t?.to===code);
      must(t.state==='pending');
      t.state=x.accept?'verified':'returned';
      t.reviewedAt=at;
      if(!x.accept)db.prepare('DELETE FROM joint_bank_refs WHERE sender=? AND fingerprint=?').run(t.from,digest(norm(t.ref)));
      break;
    }
    default:{
      permit(owner);
      const l=f.lines.find(r=>r.id===x.lineId);
      must(l);
      if(x.action==='review'){
        must(l.state==='pending'&&l.by!==code);
        if(x.decision==='approve'){
          if(l.kind==='call')must(f.bank,'请先核对发起方收款公户。');
          allocate(ctx,f,l);
        }else l.state=x.decision==='return'?'returned':'rejected';
        l.note=x.note;
        l.reviewedAt=at;
      }else{
        must(l.state==='approved');
        if(x.action==='invoice'){
          must(x.taxCents<=l.amountCents,'已含税额不能高于总额。',400);
          Object.assign(l,bill(x));
        }else if(x.action==='vendorPaid'){
          must(l.kind==='call'&&!l.paid);
          reserveBankRef(db,code,x.ref);
          l.vendorRef=x.ref;l.paid=true;l.paidAt=at;
          l.recognized=l.stage!=='prepay';
        }else{
          must(x.action==='recognize'&&l.stage==='prepay'&&l.paid&&!l.recognized);
          l.recognized=true;l.acceptance=x.evidence;l.recognizedAt=at;
        }
      }
    }
  }
}
// Mirror costs only at recognition. The legacy tax/settlement view consumes
// these immutable summaries. It must never ask someone to pay a second time.
function syncPartnership(db,ctx,f,at){
  const p=ctx.p;
  const rows=balances(ctx,f,c=>c);
  const settled=new Set(rows.filter(r=>!r.dueCents&&!r.receiveCents&&!r.pendingCents).map(r=>r.code));
  const clear=settled.size===rows.length;
  const previous=new Map(p.expenses.filter(l=>l.financeId).map(l=>[l.financeId,l.parts]));
  const open=f.lines.some(l=>l.state==='pending'||l.state==='approved'&&(!l.recognized||l.invoice==='pending'));
  p.financeOpen=open||!clear;
  const {prepaidCents,requestedCents}=totals(ctx,f);
  p.financeReservedCents=prepaidCents+requestedCents;
  const costs=approved(f).filter(l=>l.recognized);
  p.expenses=[...legacy(ctx),...costs.map(l=>({
    id:'fund-'+l.id,financeId:l.id,title:l.title,amountCents:l.amountCents,taxCents:l.taxCents,
    invoice:l.invoice,ref:'',createdAt:l.createdAt,
    parts:l.parts.map((part,i)=>({...part,state:!part.amountCents||settled.has(part.code)||
      previous.get(l.id)?.[i]?.state==='verified'?'verified':'paid'}))
  }))];
  p.expenseCents=sum(p.expenses);
  p.version++;
  must(db.prepare('UPDATE partnerships SET data=?,version=?,updated=? WHERE id=? AND version=?')
    .run(JSON.stringify(p),p.version,at,p.id,p.version-1).changes);
}
export function finance(db,code,x){
  if(x.action==='list')return snapshot(db,code);
  const ctx=contexts(db,code,x.id)[0];
  if(!ctx)fail('未找到可操作的协作项目。',404);
  const f=load(db,ctx);
  if(x.action==='file'){
    const l=f.lines.find(r=>r.id===x.lineId);
    permit(l&&l.fileName&&visible(l,ctx.owner,code));
    const bytes=db.prepare('SELECT bytes FROM joint_evidence WHERE book=? AND line=?').get(x.id,x.lineId)?.bytes;
    must(bytes&&digest(bytes)===l.fileHash,'材料不可用，请重新核对。');
    return {name:l.fileName,content:Buffer.from(bytes).toString('base64')};
  }
  const fingerprint=digest(JSON.stringify(['finance',x]));
  const prior=db.prepare('SELECT fingerprint FROM receipts WHERE code=? AND id=?').get(code,x.requestId);
  if(prior){
    must(prior.fingerprint===fingerprint,'同一操作编号的内容发生变化，请刷新。');
    return snapshot(db,code);
  }
  must(f.version===x.version,'资金记录已变化，请刷新后再继续。');
  const at=new Date().toISOString();
  update(db,ctx,f,code,x,at);
  if(ctx.p)syncPartnership(db,ctx,f,at);
  f.seq++;
  delete f.version;
  db.prepare('INSERT INTO joint_finance(id,body,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,updated=excluded.updated')
    .run(x.id,JSON.stringify(f),at);
  db.prepare('INSERT INTO receipts(code,id,fingerprint) VALUES(?,?,?)').run(code,x.requestId,fingerprint);
  db.prepare('INSERT INTO events(member,name,at,details) VALUES(?,?,?,?)')
    .run(code,'finance-'+x.action,at,JSON.stringify({id:x.id,version:x.version,record:x.lineId||x.transferId||''}));
  return snapshot(db,code);
}
export function financeTasks(db,code){
  const tasks=[];
  if(!db.prepare('SELECT 1 FROM joint_finance LIMIT 1').get())return tasks;
  for(const ctx of contexts(db,code)){
    const f=load(db,ctx);
    if(!f.lines.length)continue;
    const labels=[];
    if(ctx.owner===code){
      if(f.lines.some(l=>l.state==='pending'))labels.push('待审批');
      if(approved(f).some(l=>!l.paid))labels.push('待付供应商');
      if(approved(f).some(l=>l.paid&&!l.recognized))labels.push('预付款待结算');
      if(approved(f).some(l=>l.invoice==='pending'))labels.push('待补票');
    }
    if(f.transfers.some(t=>t.to===code&&t.state==='pending'))labels.push('核对到账');
    const my=balances(ctx,f,c=>c).find(r=>r.code===code);
    if(my.dueCents&&!my.pendingCents)labels.push('待汇款 ¥'+(my.dueCents/100).toFixed(2));
    if(f.lines.some(l=>l.by===code&&l.state==='returned'&&!f.lines.some(r=>r!==l&&norm(r.ref)===norm(l.ref)&&r.createdAt>=l.createdAt)))labels.push('报销或付款申请退回');
    if(labels.length)tasks.push({id:ctx.id,title:ctx.title,label:labels.join(' · '),kind:ctx.kind});
  }
  return tasks;
}
