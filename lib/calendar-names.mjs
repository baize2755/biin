// Local-only display names. The project record and the partner-facing name stay untouched.
const characters=/[\p{Script=Han}A-Za-z0-9]/gu;
export const aliasOK=value=>typeof value==='string'&&/^[\p{Script=Han}A-Za-z0-9]{2,3}$/u.test(value);
const clean=s=>(String(s||'').normalize('NFKC').match(characters)||[]).join('');
export function calendarName(title){
 const original=String(title||'').normalize('NFKC');
 const head=original
  .replace(/^(?:(?:[Pp]\d{3,}|[0-9]{4}[年./-]?(?:\d{1,2}[月./-]?(?:\d{1,2}日?)?)?|项目|委托|拍摄|视频|制作|广告片|品牌片|TVC|[\s【】\[\]·:：_./-])+)/i,'')
  .replace(/(?:春季|夏季|秋季|冬季|年度|公益|新品|品牌|产品|全新|宣传|广告|形象|短片|项目|直播|视频|整合|全国|上市|拍摄|发布会|春晚|年会|招商会|周年|赞助|营销|春节|元旦|圣诞|七夕|开业|开幕|[Tt][Vv][Cc]|20\d{2}年?).*$/u,'');
 const core=clean(head).length>=2?clean(head):clean(original);
 const latin=core.match(/^[a-zA-Z0-9]{2,3}/)?.[0];
 if(latin)return latin.toUpperCase();
 const front=core.match(/^\p{Script=Han}{2,}/u)?.[0];
 if(front){const words=Array.from(front);return words.slice(0,words.length===4?2:3).join('')}
 const letters=Array.from(core);
 return letters.length>1?letters.slice(0,3).join(''):letters.length===1?letters[0]+'片':'项目';
}
export const scheduleKey=e=>e.projectId?'p:'+e.projectId:e.orderId?'o:'+e.orderId:'';
export function projectNames(records,orders,meCode){
 const projects=new Map();
 for(const p of records){
  if(p.kind!=='project'||p.status==='已归档'||!p.name)continue;
  projects.set('p:'+p.id,{id:'p:'+p.id,name:p.name,code:p.code||'项目'});
 }
 for(const o of orders){
  if(!meCode||!o?.id||o.to!==meCode&&o.from!==meCode||['declined','cancelled','settled','paid','approved'].includes(o.status))continue;
  const id=o.projectId?'p:'+o.projectId:'o:'+o.id;
  if(!projects.has(id))projects.set(id,{id,name:o.projectView?.name||o.sharedName||o.title,code:'委托'});
 }
 return [...projects.values()].sort((a,b)=>a.id.localeCompare(b.id));
}
// Reserve explicit choices first, then disambiguate repeated automatic names.
export function buildAliases(entries,custom=new Map()){
 const reserved=new Set([...custom.values()].map(x=>x.toUpperCase()));
 const counts=new Map();
 return entries.map(row=>{
  const fixed=custom.get(row.id),base=calendarName(row.name);
  let shortName=fixed||base;
  if(!fixed){
   const alphabet='123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ0';
   let i=counts.get(base)||0;
   while(reserved.has(shortName.toUpperCase())&&i<46656){
    const suffix=i<36?alphabet[i]:i.toString(36).toUpperCase();
    shortName=Array.from(base).slice(0,3-suffix.length).join('')+suffix;
    ++i;
   }
   counts.set(base,i);
   reserved.add(shortName.toUpperCase());
  }
  return {...row,shortName,custom:!!fixed};
 });
}
export function labelCalendarRows(rows,aliases){
 const map=new Map(aliases.map(e=>[e.id,e.shortName]));
 return rows.map(e=>{
   const id=scheduleKey(e);
   return id?{...e,shortName:map.get(id)||calendarName(e.projectName||e.title)}:e;
 });
}
