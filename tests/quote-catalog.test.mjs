import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {categories,categoryGroups,categoryById,categoryName,solutions,suggestCategory,isCategoryId} from '../lib/categories.mjs';
import {packages,packageItems,packageQuote,quoteAdvisory,unitEstimate} from '../lib/quote-model.mjs';
import {validateRecord} from '../lib/ledger.mjs';
import {clean} from '../network/protocol.mjs';
const source=JSON.parse(readFileSync(new URL('../lib/services.json',import.meta.url),'utf8'));
const services=source.map(({id,name,group,unit,scope,base})=>({id,name,group,unit,scope,priceCents:base*100}));

test('统一项目类别、客户端展示方向与历史项目兼容',()=>{
 assert.equal(new Set(categories.map(c=>c.id)).size,categories.length);
 assert.equal(new Set(categoryGroups).size,categoryGroups.length);
 assert.ok(categories.length>=90&&categoryGroups.length>=14);
 assert.ok(categories.every(c=>isCategoryId(c.id)&&categoryById(c.id)===c&&categoryName(c.id)===c.name));
 assert.ok(solutions.every(s=>s.categoryIds.length&&s.categoryIds.every(id=>isCategoryId(id))&&!('priceCents' in s)));
 assert.equal(categoryName(undefined),'未分类');assert.equal(isCategoryId('constructor'),false);
 const project={kind:'project',name:'示例年会',code:'P001',contract:1200,budget:1000,rate:6,status:'制作中',id:'project-only'};
 assert.deepEqual(validateRecord(project),[]);
 assert.deepEqual(validateRecord({...project,categoryId:'gala'}),[]);
 for(const id of ['not-valid','__proto__',{},['tvc'],42])assert.match(validateRecord({...project,categoryId:id}).join(' '),/类别/);
});
test('混合语言与重叠关键词优先交付类型，不认识的材料保留未分类',()=>{
 for(const [prompt,id] of [
  ['电视广告 TVC 30s','tvc'],['麻烦提供新品 TVC 投标报价','tvc'],['线下活动视频拍摄与交付','event_video'],['企业年会','gala'],['年会直播','event_live'],
  ['需要一支 AI 影片','ai_film'],['实拍 + AI 视效','ai_vfx'],['AI 调用 Blender / C++ 制作三维影片','ai_3d'],
  ['准备做产品三维动画','product_cg'],['准备做整合营销','integrated'],['KOL 询档','influencer'],
  ['STAFF MAIL',''],['只发了一个通讯录',''],['公司简介和一份旧文件','']
 ])assert.equal(suggestCategory(prompt),id,prompt);
});
test('全部服务可经网络报价协议保存，估价参数不会传给伙伴',()=>{
 const result=clean('profile',{version:1,name:'测试制作',available:true,services:services.map(s=>({...s,margin:20,internalCost:1000}))});
 assert.deepEqual(result.services,services);
 for(const s of source){
  assert.ok(Number.isSafeInteger(s.low)&&s.low>=0&&s.low<=s.base&&s.base<=s.high,s.id);
 }
 for(const p of packages)assert.ok(packageQuote(p.id,{},services).totalCents>0);
});
test('相同成片目标对比生成、三维与程序动效，资产复用及多版本按工作量重算',()=>{
 for(const [id,total] of [['ai_film',6600],['ai_3d',21500],['ai_code',29300],['ai_vfx',9600],['gala_screen',21400]])assert.equal(packageQuote(id,{},services).totalCents,total*100,id);
 const subtotal=packageQuote('ai_3d',{assets:0,seconds:30,shots:6,variants:2},services);
 assert.equal(subtotal.totalCents,(21500-3200+1000)*100);
 assert(!subtotal.rows.some(r=>r.id==='ai_asset'));
 assert.throws(()=>packageItems('ai_3d',{shots:1,seconds:6}),/至少需要/);
 for(const shots of [NaN,1.5,-1,0,1000])assert.throws(()=>packageItems('ai_film',{shots}));
 assert.throws(()=>packageItems('ai_film',{seconds:61}));
});
test('报价使用所选伙伴实际单价，缺项及面议不虚构金额',()=>{
 const own=[{...services.find(s=>s.id==='ai_vfx'),priceCents:12345}];
 assert.equal(packageQuote('ai_vfx',{shots:2},own).totalCents,24690);
 own[0].priceCents=0;
 assert.equal(packageQuote('ai_vfx',{shots:2},own).totalCents,null);
 assert.equal(packageQuote('ai_film',{},own).totalCents,null);
 assert.deepEqual(packageQuote('ai_film',{},own).missing,['ai_setup','ai_film_shot','ai_cut']);
 assert.equal(packageQuote('tvc',{pitch:'pitch_simple'},services).totalCents,1000000);
 assert.equal(packageQuote('tvc',{},services).totalCents,1500000);
 assert.equal(packageQuote('tvc',{pitch:'pitch_full'},services).totalCents,2000000);
 assert.throws(()=>packageItems('tvc',{pitch:'ai_film'}));
 assert(quoteAdvisory([{id:'pitch_simple'},{id:'pitch_full'}]).some(t=>t.includes('只选一档')));
});
test('试报价按照目标毛利率换算，验证非法输入与分位取整',()=>{
 const options={hours:3,hourly:150,compute:50,other:0,margin:20};
 assert.deepEqual(unitEstimate(options),{costCents:50000,priceCents:62500});
 assert.equal(unitEstimate({...options,margin:30}).priceCents,71429);
 for(const margin of [-1,91,100,NaN,Infinity])assert.throws(()=>unitEstimate({...options,margin}));
});
