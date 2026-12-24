// Require the same complete snapshot in the renderer and before committing a replacement identity.
import {localShare,productionPhases} from './project-share.mjs';

export const httpsValid=(url)=>{try{const u=new URL(url);return (u.protocol==='https:'||localShare(url))&&!u.username&&!u.password}catch{return false}};

// A port change is only a candidate. The original HTTPS service must confirm it before recovery.
export function sameHubHost(previous,invitation){
 try{
  const a=new URL(previous),b=new URL(invitation);
  return a.protocol==='https:'&&b.protocol==='https:'&&a.origin===previous&&b.origin===invitation&&
    a.hostname===b.hostname&&a.port!==b.port;
 }catch{return false}
}

export function validOpcSnapshot(data){
 const list=(items,test)=>Array.isArray(items)&&items.every(i=>i&&typeof i==='object'&&test(i));
 const strings=(...values)=>values.every(v=>typeof v==='string');
 const service=(s)=>strings(s.id,s.name,s.group,s.unit,s.scope)&&Number.isSafeInteger(s.priceCents);
 const profile=(m)=>strings(m.code,m.name,m.city,m.headline,m.bio)&&list(m.portfolio,w=>strings(w.title,w.url)&&httpsValid(w.url))&&list(m.services,service);
 const shared=(v)=>strings(v.name,v.brief,v.updatedAt)&&(v.timeline===null||strings(v.timeline?.stage)&&v.timeline.milestones&&typeof v.timeline.milestones==='object'&&
   Object.values(v.timeline.milestones).every(d=>strings(d))&&list(v.timeline.tasks,(t)=>strings(t.phase,t.start,t.end)&&Object.hasOwn(productionPhases,t.phase)))&&
   list(v.files,f=>strings(f.name,f.url,f.expiresAt)&&httpsValid(f.url));
 const costs=(v)=>Number.isSafeInteger(v.totalCents)&&list(v.rows,r=>strings(r.name,r.vendor)&&Number.isSafeInteger(r.amountCents));
 const order=(o)=>(!o.pendingCost||costs(o.pendingCost))&&(!o.approvedCost||costs(o.approvedCost))&&(!o.projectView||shared(o.projectView))&&strings(o.from,o.to,o.id,o.title,o.fromName,o.toName,o.due,o.payDue,o.scope)&&Number.isSafeInteger(o.amountCents)&&Number.isSafeInteger(o.paidCents)&&
   list(o.lines,s=>service(s)&&Number.isSafeInteger(s.qty))&&list(o.events,v=>strings(v.at,v.by,v.note,v.action))&&
   list(o.deliveries,v=>strings(v.at,v.note,v.url)&&httpsValid(v.url))&&list(o.payments,v=>strings(v.at,v.ref)&&Number.isSafeInteger(v.amountCents))&&
   (!o.quote||strings(o.quote.note)&&Number.isSafeInteger(o.quote.amountCents))&&(!o.change||strings(o.change.by,o.change.note,o.change.due,o.change.payDue)&&Number.isSafeInteger(o.change.deltaCents));
 return typeof data?.connected==='boolean'&&list(data.members,profile)&&list(data.orders,order)&&
   (!data.connected||!!data.me&&profile(data.me));
}
