// Management records never create accounting journals. Monetary totals use integer cents.
export const CONTRACT_KINDS=['contractTemplate','contract','contractEvent'];
export const COMPANY={name:'我的广告公司',taxId:'',address:'',bank:'',bankAccount:'',profileVerified:false};
export const PARTY_KEYS={name:'单位名称',taxId:'税号',address:'注册地址',phone:'开票电话',bank:'开户银行',bankAccount:'银行账号',representative:'签约代表',mailAddress:'邮寄地址',contactName:'收件人',contactPhone:'联系手机',email:'邮箱',postcode:'邮编'};
export const PAY_IN=['sale_bank','receive_ar','receive_advance'];
export const PAY_OUT=['vendor_bank','pay_vendor','prepay_vendor'];
export const REFUND_IN=['refund_vendor'];
export const REFUND_OUT=['refund_client','refund_advance'];
export function templateUsage(template,records){const ids=new Set(records.filter(r=>r.kind==='contract'&&r.templateId===template.id).map(r=>r.id));for(const r of records)if(r.kind==='contractEvent'&&r.eventType==='version'&&(r.templateId===template.id||!r.templateId&&r.templateHash&&r.templateHash===template.sha256))ids.add(r.contractId);return records.filter(r=>r.kind==='contract'&&ids.has(r.id));}
const cents=v=>Math.round(Number(v||0)*100);
const date=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&!isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function nextContractCode(records,day=new Date().toISOString().slice(0,10)) {const prefix='HT-'+day.replaceAll('-','')+'-';const used=records.filter(r=>r.kind==='contract'&&r.code?.startsWith(prefix)).map(r=>Number(r.code.slice(prefix.length))||0);return prefix+String(Math.max(0,...used)+1).padStart(4,'0');}
export function validateContracts(r,all){
 const e=[]; const has=(id,kind)=>all.some(x=>x.id===id&&x.kind===kind); const money=(v,zero=false)=>Number.isFinite(Number(v))&&Number(v)>=(zero?0:.01)&&Number(v)<=1e10;
 if(r.kind==='contractTemplate'){
  if(r.textEdits!==undefined)e.push('请通过条款编辑器保存修订版 Word');
  if(r.archived!==undefined&&typeof r.archived!=='boolean')e.push('模板归档状态无效');
  if(!r.name?.trim()||!['甲方','乙方','通用'].includes(r.role))e.push('填写模板名称并选择我方角色');
  if(!r.fileId||!r.sha256?.match(/^[a-f0-9]{64}$/))e.push('模板原件或校验值缺失');
  if(!Array.isArray(r.fields)||r.fields.length>200)e.push('模板最多200个替换字段');
  const ids=new Set();for(const f of r.fields||[]){if(!f.id||ids.has(f.id)||!f.label?.trim()||typeof f.original!=='string'||!f.original.length||!Number.isInteger(f.start)||f.start<0||!Number.isInteger(f.paragraph)||f.paragraph<0||!/^word\/(document|header\d+|footer\d+)\.xml$/.test(f.part))e.push('模板字段定位无效');ids.add(f.id);}
 }
 if(r.kind==='contract'){
  if(!r.name?.trim()||!r.code?.trim())e.push('填写合同名称及内部编号');
  if(all.some(x=>x.kind==='contract'&&x.id!==r.id&&x.code===r.code))e.push('合同内部编号已存在，请刷新后重试');
  if(!['甲方','乙方'].includes(r.role))e.push('选择我方角色');
  if(!has(r.projectId,'project')||!has(r.contactId,'contact'))e.push('请选择项目和合作方');
  if(r.templateId&&!has(r.templateId,'contractTemplate'))e.push('合同模板不存在');
  if(!['草稿','待签署','已签署','履约中','已完结','已终止'].includes(r.status))e.push('合同状态无效');
  if(!money(r.amount,true))e.push('合同含税总额无效');
  for(const key of ['rate','depositRate'])if(r[key]!==undefined&&(!Number.isFinite(Number(r[key]))||Number(r[key])<0||Number(r[key])>100))e.push('税率和首款比例须在0—100%之间');
  if(r.values&&(!Object.values(r.values).every(v=>typeof v==='string'&&v.length<=4000)))e.push('合同字段须为4000字以内的文字');
  if(r.templateId){const t=all.find(x=>x.id===r.templateId);if(t&&t.role!=='通用'&&t.role!==r.role)e.push('模板适用角色与我方角色不符');}
  if(r.signDate&&!date(r.signDate))e.push('签约日期无效');
  if((r.milestones||[]).length>30)e.push('最多30个履约节点');
  let sum=0;for(const m of r.milestones||[]){if(!m.name?.trim()||!money(m.amount,true)||m.dueDate&&!date(m.dueDate))e.push('填写有效的节点名称、金额、日期');sum+=cents(m.amount);}
  if(sum>cents(r.amount))e.push('履约节点金额合计不能超过合同含税额');
 }
 if(r.kind==='contractEvent'){
  const c=all.find(x=>x.kind==='contract'&&x.id===r.contractId);if(!c)e.push('关联的合同不存在');
  if(!['invoice','payment','version','signed','note'].includes(r.eventType)||!date(r.date))e.push('合同事件类型或日期无效');
  if(r.eventType==='invoice'){if(!r.number?.trim()||!money(r.amount)||!['蓝字','红字'].includes(r.color)||!['有效','作废'].includes(r.status))e.push('填写发票号码、正数金额及红蓝字状态');if(all.some(x=>x.id!==r.id&&x.kind==='contractEvent'&&x.eventType==='invoice'&&x.contractId===r.contractId&&x.number===r.number&&x.status==='有效'&&r.status==='有效'))e.push('本合同已登记同一发票号码');if(r.invoiceEntryId){const s=all.find(x=>x.kind==='entry'&&x.id===r.invoiceEntryId);if(!s||s.projectId!==c?.projectId||s.contactId!==c?.contactId||s.invoice!==r.number)e.push('所选开票账务须与合同项目、合作方和发票号码一致');else{const allocated=all.filter(x=>x.kind==='contractEvent'&&x.eventType==='invoice'&&x.invoiceEntryId===s.id&&x.status==='有效').reduce((n,x)=>n+cents(x.amount),0);if(allocated>cents(s.amount))e.push('同一开票账务的合同分摊超过原始金额');}}}
  if(r.eventType==='payment'){
   const source=all.find(x=>x.kind==='entry'&&x.id===r.entryId);if(!source||!money(r.amount))e.push('选择原收付款流水并填写正数分摊金额');
   if(source&&c){const types=c.role==='乙方'?[...PAY_IN,...REFUND_OUT]:[...PAY_OUT,...REFUND_IN];if(!types.includes(source.type))e.push('流水收付方向与我方合同角色不符');if(source.projectId!==c.projectId||source.contactId!==c.contactId)e.push('流水须与合同属于同一项目、同一合作方');const allocated=all.filter(x=>x.kind==='contractEvent'&&x.eventType==='payment'&&x.entryId===r.entryId).reduce((s,x)=>s+cents(x.amount),0);if(allocated>cents(source.amount))e.push('该流水已分摊金额超过实际收付额');}
  }
  if(['version','signed'].includes(r.eventType)&&!r.attachments?.length)e.push('缺少合同原件附件');
 }
 if(r.kind==='entry'&&r.contractId){const c=all.find(x=>x.id===r.contractId&&x.kind==='contract');if(!c||c.projectId!==r.projectId||c.contactId!==r.contactId)e.push('关联合同须与流水的项目和合作方一致');}
 // Validate all references after changes too, so removing an allocated ledger entry is blocked.
 if(r.kind==='contractEvent'&&r.eventType==='payment'&&!all.some(x=>x.kind==='entry'&&x.id===r.entryId))e.push('被关联的收付流水不可删除');
 return [...new Set(e)];
}
export function invoiceAvailableCents(source,records,eventId='') {
 const used=records.filter(row=>row.kind==='contractEvent'&&row.eventType==='invoice'&&
  row.id!==eventId&&row.status==='有效'&&row.invoiceEntryId===source.id).reduce((sum,row)=>sum+cents(row.amount),0);
 return Math.max(0,cents(source.amount)-used);
}
export function contractTotals(c,records){const ev=records.filter(x=>x.kind==='contractEvent'&&x.contractId===c.id);let paid=0,invoiced=0;for(const r of ev){if(r.eventType==='invoice'&&r.status==='有效')invoiced+=cents(r.amount)*(r.color==='红字'?-1:1);if(r.eventType==='payment'){const src=records.find(x=>x.id===r.entryId);if(src)paid+=cents(r.amount)*([...REFUND_IN,...REFUND_OUT].includes(src.type)?-1:1);}}return {paid,invoiced,remaining:cents(c.amount)-paid,unbilled:cents(c.amount)-invoiced,events:ev};}
export function upperMoney(amount){let n=cents(amount);if(!Number.isSafeInteger(n)||n<0||n>1e12)return '';const digits='零壹贰叁肆伍陆柒捌玖';const integer=Math.floor(n/100);let text='';const s=String(integer);for(let i=0;i<s.length;i++){const k=s.length-i-1,d=Number(s[i]);if(d)text+=digits[d]+['','拾','佰','仟'][k%4];else if(text&&!text.endsWith('零')&&k%4)text+='零';if(k%4===0){text=text.replace(/零$/,'');if(k===8)text+='亿';if(k===4&&Number(s.slice(Math.max(0,i-3),i+1)))text+='万';}}text=(text||'零')+'元';const j=Math.floor(n%100/10),f=n%10;if(j)text+=digits[j]+'角';else if(f)text+='零';if(f)text+=digits[f]+'分';else text+='整';return text;}
export function mappedValue(binding,{company,contact,role,project,contract}){const [scope,key]=String(binding||'').split('.');if(['partyA','partyB'].includes(scope)){const ours=(scope==='partyA'&&role==='甲方')||(scope==='partyB'&&role==='乙方');return (ours?company:contact)?.[key]||'';}if(scope==='project')return project?.[key]||'';if(scope==='contract')return ['name','amount','bodyNumber','signDate'].includes(key)?contract?.[key]||'':'';if(scope==='finance'){const gross=cents(contract.amount),rate=Number(contract.rate||0),pct=Number(contract.depositRate||0),net=Math.round(gross*100/(100+rate)),deposit=Math.round(gross*pct/100);return ({gross:(gross/100).toFixed(2),net:(net/100).toFixed(2),grossUpper:upperMoney(gross/100),netUpper:upperMoney(net/100),deposit:(deposit/100).toFixed(2),depositUpper:upperMoney(deposit/100),balance:((gross-deposit)/100).toFixed(2),balanceUpper:upperMoney((gross-deposit)/100),taxRate:rate+'%',depositRate:pct+'%',balanceRate:(100-pct)+'%'})[key]||'';}return '';}
