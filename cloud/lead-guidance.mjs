// Only the submitted material is read by the model. Matching is deterministic,
// after recognition, inside the studio, against the caller's visible CRM view.
const plain = (s, limit=160) => typeof s==='string' ? s.normalize('NFKC').replace(/[\u0000-\u0008\u000b-\u001f]/g,' ').trim().slice(0,limit) : '';
const folded = s => plain(s).toLowerCase().replace(/[\s·，,。:：、()「」【】_-]+/gu,'');
const phone = s => typeof s==='string' && /^\+?[\d ()-]+$/.test(s||'') ? s.replace(/\D/g,'').replace(/^86(?=1\d{10}$)/,'') : '';
const contact = s => phone(s) || plain(s,140).toLowerCase().replace(/^微信号?\s*[:：]?\s*/,'');
const company = s => folded(s).replace(/(?:股份)?(?:有限责任公司|有限公司)$/,'');
function similar(a,b) {
 if(!a||!b||Math.min(a.length,b.length)<5)return false;
 if(a===b)return true;
 const grams=s=>new Set(Array.from({length:s.length-1},(_,i)=>s.slice(i,i+2)));
 const x=grams(a),y=grams(b);
 return 2*[...x].filter(g=>y.has(g)).length/(x.size+y.size)>=.68;
}
export function leadMatches(draft,view) {
 if(!view)return [];
 const key=contact(draft.contact),name=folded(draft.person),client=company(draft.company),title=folded(draft.title);
 const rows=[];
 const add=(type,row,org,people)=>{
  const orgMatch=client.length>=2&&client===company(org);
  const exact=key.length>=4&&people.some(p=>[p.contact,p.phone,p.email].some(x=>contact(x)===key));
  const byName=name.length>=2&&people.some(p=>folded(p.person||p.name)===name);
  const byTitle=type==='lead'&&similar(title,folded(row.title));
  if(!exact&&!orgMatch&&!byTitle)return;
  const reason=[exact&&'联系方式相同',orgMatch&&'客户名称相同',byName&&'联系人同名',byTitle&&'需求相似'].filter(Boolean).join(' · ');
  const weight=(exact?100:0)+(orgMatch?50:0)+(byTitle?35:0)+(byName?15:0)+(type==='lead'?10:0);
  const context=type==='lead'?{phase:row.phase||'brief',next:row.next||'',followUpDate:row.followUpDate||''}:{};
  const person=type==='lead'?row.person||'':byName?people.find(p=>folded(p.name)===name)?.name||'':'';
  rows.push({id:row.id,type,company:org||'',person,title:type==='lead'?row.title:org,reason,...context,weight});
 };
 for(const l of view.leads||[])if(l.status==='open'&&!['won','lost'].includes(l.phase))add('lead',l,l.company,[l,...(l.history||[]).filter(x=>x.contact||x.person)]);
 const groups=new Map();
 for(const p of view.people||[]) {
  if(!groups.has(p.clientId))groups.set(p.clientId,[]);
  groups.get(p.clientId).push(p);
 }
 for(const c of view.clients||[])if(!c.ledgerMissing)add('client',c,c.name,groups.get(c.id)||[]);
 return rows.sort((a,b)=>b.weight-a.weight).slice(0,5).map(({weight,...row})=>row);
}
const phases=['brief','proposal','submitted','waiting','paused'];
const normalizeDate=value=>{
 const m=value.match(/^(20\d\d)[-年./](\d{1,2})[-月./](\d{1,2})(?:日|号)?(?!\d)/);
 const iso=m&&m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
 const d=iso&&new Date(iso+'T00:00:00Z');
 return d&&Number.isFinite(+d)&&d.toISOString().slice(0,10)===iso?iso:'';
};
export function hasDateInText(text,day){
 return [...text.normalize('NFKC').matchAll(/(?<!\d)20\d\d[-年./]\d{1,2}[-月./]\d{1,2}(?!\d)/g)].some(m=>normalizeDate(m[0])===day);
}
export function followSuggestion(draft, model, original='') {
 const raw=plain(original,48000);
 const note=plain(model?.note,2200)||plain(draft.notes||draft.title,2200);
 const labeled=(label,len)=>plain(raw.match(new RegExp('(?:^|[\\n。；;])\\s*(?:'+label+')\\s*[:：]\\s*([^\\n。；;]+)'))?.[1],len);
 const next=plain(model?.next,120)||labeled('下一步|后续安排|待办|下次沟通',120);
 const labeledDate=labeled('下次联系日期|下次联系|下次跟进日期|下次跟进|跟进日期|回访时间',40);
 const dates=[...new Set([...raw.matchAll(/(?<!\d)(20\d\d[-年./]\d{1,2}[-月./]\d{1,2})(?:日|号)?\s*(?:我们|请|你|再|一起|来|跟我|跟您|跟你|再来|再跟我|再跟您){0,3}(?:联系|沟通|跟进|回访|碰一下|对一下|开会)/g)].map(m=>normalizeDate(m[1])).filter(Boolean))];
 const modelDate=plain(model?.followUpDate,20);
 const followUpDate=/^20\d\d-\d\d-\d\d$/.test(modelDate)?normalizeDate(modelDate):
   labeledDate?normalizeDate(labeledDate):dates.length===1?dates[0]:'';
 const stage=labeled('当前阶段|阶段|进度',25);
 const phase=phases.includes(model?.phase)?model.phase:
   ({'准备方案':'proposal','已提交':'submitted','待反馈':'waiting','等待反馈':'waiting','暂停':'paused','需求沟通':'brief'})[stage]||'';
 return {note,next,followUpDate,phase:phases.includes(phase)?phase:''};
}
