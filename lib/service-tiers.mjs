// Each extra tier owns a persistent service ID. Old orders store immutable lines.
export const tierTitle=(base,tier)=>base.trim().slice(0,60-3-tier.trim().length)+' · '+tier.trim();
export const serviceTitle=service=>service.tier&&!service.parentId?tierTitle(service.name,service.tier):service.name;
export function tierError(services){
 const rows=new Map(services.map(s=>[s.id,s]));
 const labels=new Set(),parents=new Set();
 for(const s of services){
  if(s.parentId===undefined&&s.tier===undefined)continue;
  if(!s.tier?.trim()||s.tier.length>16)return '请填写每个档位的名称，最多 16 个字。';
  const key=JSON.stringify([s.parentId||s.id,s.tier.trim().normalize('NFKC').toLowerCase()]);
  if(labels.has(key))return '同一服务的档位名称不能重复。';
  labels.add(key);
  if(s.parentId!==undefined){
   const root=rows.get(s.parentId);
   if(!root?.tier||root.parentId||s.id===root.id||s.unit!==root.unit||s.group!==root.group||s.name!==tierTitle(root.name,s.tier))
     return '档位需要关联到同一服务，且名称、分类和单位须一致。';
   parents.add(root.id);
  }
 }
 if(services.some(s=>s.tier&&!s.parentId&&!parents.has(s.id)))return '已移除所有附加档，请恢复为单一报价。';
 return '';
}