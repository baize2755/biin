// Quantity-first estimates: an accepted order still snapshots only the seller's unit rate and qty.
export const packages = [
 {id:'ai_film',name:'AI 生成影片',work:'shoot',items:['ai_setup','ai_film_shot','ai_cut'],note:'先定风格，再生成逐镜画面及剪辑。适合氛围与概念表达。'},
 {id:'ai_vfx',name:'AI 实拍视效',work:'shots',items:['ai_vfx'],note:'沿用已拍素材，只计需要加工的镜头。跟踪与基础合成已含。'},
 {id:'ai_3d',name:'Blender 可控三维',work:'controlled',items:['ai_asset','ai_blender','ai_render','ai_cut'],note:'控制产品结构、灯光与相机路径。可复用模型，终版渲染按三维画面秒数。'},
 {id:'ai_code',name:'C++ 程序动效',work:'controlled',items:['ai_asset','ai_cpp','ai_render','ai_cut'],note:'控制粒子、轨迹或节奏参数，适合多次复现。代码买断与交互软件需另议。'},
 {id:'gala',name:'晚会创意与导演',work:'gala',items:['gala_director','gala_show','gala_text','gala_cue'],note:'一场晚会的创意策划、台本与导演。舞台搭建、设备、演员及商业授权另议。'},
 {id:'gala_screen',name:'舞台视觉与播放',work:'program',items:['gala_visual','gala_screen','gala_vj'],note:'主视觉、逐节目背景及一场播放，按一个舞台主屏估算。'},
 {id:'tvc',name:'TVC 创意比稿',work:'pitch',items:['pitch_tvc'],note:'仅限创意投标。正式拍摄、制作、买断及商业使用授权另计。'},
 {id:'imc',name:'整合营销比稿',work:'imc',items:['pitch_imc'],note:'一次战役的策略、创意、媒介规划与提案，不含媒体采购和制作。'}
];
export const pitchIds=['pitch_simple','pitch_tvc','pitch_full'];
export const defaultWork={seconds:30,shots:6,assets:1,programs:6,variants:0,pitch:'pitch_tvc'};
const integer=(n,lo,hi,title)=>{
 if(!Number.isSafeInteger(n)||n<lo||n>hi)throw Error(title+'应为 '+lo+' 到 '+hi+' 的整数');
 return n;
};
const clipIds=['ai_film_shot','ai_vfx','ai_blender','ai_cpp'];
export function packageItems(plan,options={}){
 const def=packages.find(p=>p.id===plan);
 if(!def)throw Error('请选择报价组合');
 const cfg={...defaultWork,...options};
 const q={};
 if(['shoot','shots','controlled'].includes(def.work)){
  const shots=integer(cfg.shots,1,999,'镜数');
  for(const key of clipIds)q[key]=shots;
  if(def.work!=='shots'){
   const seconds=integer(cfg.seconds,1,60,'交付秒数');
   if(shots*5<seconds)throw Error('单镜最多 5 秒，至少需要 '+Math.ceil(seconds/5)+' 镜。请增加镜数或另行核价。');
   q.ai_render=seconds;
   q.ai_version=integer(cfg.variants,0,20,'追加版本数');
   if(def.work==='controlled')q.ai_asset=integer(cfg.assets,0,100,'新建资产数');
  }
 }
 if(def.work==='program')q.gala_screen=integer(cfg.programs,1,100,'节目数');
 if(def.work==='pitch'&&!pitchIds.includes(cfg.pitch))throw Error('请选择提案深度');
 const ids=def.work==='pitch'?[cfg.pitch]:[...def.items];
 if(q.ai_version)ids.push('ai_version');
 return ids.filter(id=>q[id]!==0).map(id=>({id,qty:q[id]??1}));
}
/** Uses only supplied services, including negotiated amounts (zero means inquiry). */
export function packageQuote(plan,options,services){
 const wanted=packageItems(plan,options);
 const map=new Map(services.map(s=>[s.id,s]));
 const rows=[],missing=[];
 let total=0,unknown=false;
 for(const {id,qty} of wanted){
  const s=map.get(id);
  if(!s){missing.push(id);continue}
  const priceCents=integer(s.priceCents,0,100_000_000_000,'单价（分）');
  total+=priceCents*qty;if(!Number.isSafeInteger(total))throw Error('总价过高，请减少数量');
  if(!priceCents)unknown=true;
  rows.push({...s,qty});
 }
 return {rows,missing,totalCents:unknown||missing.length?null:total,subtotalCents:total};
}
export function unitEstimate({hours,hourly,compute,other,margin}){
 const cost=[hours,hourly,compute,other,margin].map(x=>{if(typeof x!=='number'||!Number.isFinite(x)||x<0||x>99999999)throw Error('请填入有效的非负数');return x});
 if(cost[4]>90)throw Error('目标毛利率不能高于 90%');
 if(cost[0]>10000)throw Error('工时超出范围');
 const cents=[Math.round(hours*hourly*100),Math.round(compute*100),Math.round(other*100)].reduce((a,b)=>a+b,0);
 if(!Number.isSafeInteger(cents)||!cents)throw Error('请先填写预计工时或外部成本');
 const priceCents=Math.ceil(cents*100/(100-margin)-1e-7);
 if(!Number.isSafeInteger(priceCents)||priceCents>9999999900)throw Error('单价超出范围，请拆分核价');
 return {costCents:cents,priceCents};
}
export function quoteAdvisory(rows){
 const ids=new Set(rows.map(x=>x.id));
 const notes=[];
 const has=(...keys)=>keys.some(id=>ids.has(id));
 if(has('ai_video')&&has('ai_cut','ai_setup','ai_film_shot','ai_shot'))notes.push('轻量短片与分镜制作可能重叠，请确认是否为独立成片。');
 if(has('ai_vfx')&&has('ai_match'))notes.push('AI 视效已含基础跟踪，请确认单列的跟踪服务只用于其他镜头。');
 if(has('ai_cpp','ai_blender','ai_sim')&&!has('ai_render'))notes.push('请确认谁负责终版渲染，是否已有模型。');
 if(has('ai_blender')&&has('ai_cpp'))notes.push('请注明各镜头使用的制作方式，避免同一镜头重复计价。');
 if(has('gala_production')&&rows.some(r=>r.id!=='gala_production'&&r.id.startsWith('gala_')))notes.push('全案执行可能已含分项，确认后再合计。');
 if(has('gala_director','gala_vj','gala_visual'))notes.push('请注明节目数量、彩排时间、设备清单和超时计价。');
 if(pitchIds.filter(id=>has(id)).length>1)notes.push('同一支 TVC 的三档提案通常只选一档。');
 if(has(...pitchIds,'pitch_imc','pitch_stage'))notes.push('请写明提案费、未中标处理、使用授权及后续制作费如何约定。');
 if(rows.some(x=>x.id.startsWith('ai_')))notes.push('请约定交付时长、参考样片、重制次数、素材授权和源工程范围。');
 return notes;
}
