import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPageAssistant} from '../cloud/page-assistant.mjs';
import {isGuideTopic,pageGuide,pageGuides} from '../lib/page-guides.mjs';

const tip='例如拍摄延期时，先核对新的交付日期。';
const other='例如外景改期时，留意场地与演员的档期。';
const request={topic:'projectForm',owner:'fixture-owner',connection:'fixture-service',generate:true,verify:async()=>{}};
const wait=15000,ttl=30*60000;

function fixture(respond=()=>({tip})){
 let now=Date.parse('2026-12-23T01:00:00Z');
 const calls=[];
 const guide=createPageAssistant({
  clock:()=>now,
  ask:async payload=>{calls.push(payload);return respond(calls.length)}
 });
 return {calls,guide,advance:ms=>{now+=ms}};
}

test('the complete topic catalog is available without generating, charging or checking an AI grant',async()=>{
 const {guide,calls}=fixture();
 const verify=async()=>assert.fail('reading a guide must stay local');
 for(const topic of ['overview','projects','project','projectForm','entry','contracts','lifecycle',
  'calendar','eventForm','leads','leadForm','contactsForm','entries','profile','settings','general']){
  assert.ok(isGuideTopic(topic),topic);
 }
 for(const [topic,content] of Object.entries(pageGuides)){
  assert.match(topic,/^[a-zA-Z]{2,28}$/);
  assert.equal(content.length,3);
  assert.ok(content.every(value=>typeof value==='string'&&value.trim().length>0));
  const [,step,check]=content;
  assert.deepEqual(await guide({topic,verify}),{summary:step+check,canAsk:false,ai:false});
  assert.deepEqual(await guide({...request,topic,generate:false,verify}),{summary:step+check,canAsk:true,ai:false});
 }
 assert.equal(calls.length,0);
});

test('only an exact catalog key can request a guide, including when a fallback exists for the local UI',async()=>{
 const {guide,calls}=fixture();
 for(const topic of [undefined,null,0,{},['entry'],new String('entry'),'','Entry',' entry','entry\n',
   'constructor','__proto__','prototype','toString','unlisted','entry?project=fixture','项目名请代填']){
  assert.equal(isGuideTopic(topic),false);
  assert.deepEqual(pageGuide(topic),pageGuides.general);
  for(const generate of [false,true])await assert.rejects(guide({...request,topic,generate}),{status:400});
 }
 assert.equal(calls.length,0);
});

test('only the reviewed page copy reaches the model, never caller data, actor, connection or raw fields',async()=>{
 const {guide,calls}=fixture();
 let checked=0;
 const result=await guide({...request,verify:async()=>{checked++},prompt:'fixture-prompt',summary:'fixture-override',
  form:{customer:'fixture-customer',amount:987654},attachments:['fixture-file'],text:'fixture-text',system:'fixture-system'});
 assert.deepEqual(result,{summary:tip,ai:true,canAsk:true});
 assert.equal(calls.length,1);
 assert.equal(checked,1);
 const [title,step,check]=pageGuide(request.topic);
 assert.deepEqual(Object.keys(calls[0]).sort(),['system','text','timeout']);
 assert.deepEqual(JSON.parse(calls[0].text),{页面:title,操作:step,注意:check});
 assert.doesNotMatch(JSON.stringify(calls[0]),/fixture-|987654/);
 assert.equal(calls[0].timeout,12000);
});

test('a cached example cannot be read without permission or by an ordinary page open',async()=>{
 const {guide,calls}=fixture();
 await guide(request);
 for(const denied of [{owner:''},{connection:''},{owner:undefined},{connection:null}]){
  await assert.rejects(guide({...request,...denied}),{status:403});
  const local=await guide({...request,...denied,generate:false});
  assert.equal(local.canAsk,false);
  assert.equal(local.ai,false);
  assert.ok(!local.summary.includes(tip));
 }
 const opened=await guide({...request,generate:false});
 assert.equal(opened.ai,false);
 assert.equal(opened.canAsk,true);
 assert.ok(!opened.summary.includes(tip));
 assert.equal(calls.length,1);
});

test('cache isolation includes topic, account, AI connection and workspace process, with a fixed 30 minute expiry',async()=>{
 for(const change of [{topic:'calendar'},{owner:'second-owner'},{connection:'other-connection'}]){
  const {guide,calls,advance}=fixture(n=>({tip:n===1?tip:other}));
  await guide(request);
  await assert.rejects(guide({...request,...change}),{status:429});
  advance(wait);
  assert.equal((await guide({...request,...change})).summary,other);
  assert.equal(calls.length,2);
 }
 const {guide,calls,advance}=fixture(n=>({tip:n===1?tip:other}));
 await guide(request);
 assert.equal((await guide(request)).summary,tip);
 advance(ttl-1);
 assert.equal((await guide(request)).summary,tip);
 assert.equal(calls.length,1);
 advance(1);
 assert.equal((await guide(request)).summary,other);
 assert.equal(calls.length,2);
 const another=fixture();
 assert.equal((await another.guide(request)).summary,tip);
 assert.equal(another.calls.length,1);
});

test('only one generation runs at a time, even after cooldown, while ordinary reads remain available',async()=>{
 const pending=Promise.withResolvers();
 const {guide,calls,advance}=fixture(n=>n===1?pending.promise:{tip:other});
 const inFlight=guide(request);
 const changed={...request,topic:'lifecycle'};
 advance(wait);
 await assert.rejects(guide(changed),{status:429});
 await assert.rejects(guide(request),{status:429});
 assert.equal((await guide({...changed,generate:false})).ai,false);
 assert.equal(calls.length,1);
 pending.resolve({tip});
 assert.equal((await inFlight).summary,tip);
 assert.equal((await guide(changed)).summary,other);
 advance(wait-1);
 await assert.rejects(guide({...request,topic:'calendar'}),{status:429});
 advance(1);
 assert.equal((await guide({...request,topic:'calendar'})).ai,true);
 assert.equal(calls.length,3);
});

test('a failed identity recheck or model error never caches a reply or leaves the generator stuck',async()=>{
 for(const failure of ['revoked','timeout']){
  const {guide,calls,advance}=fixture(n=>{
   if(n===1&&failure==='timeout')throw Object.assign(Error('mock timeout'),{status:504});
   return {tip:n===1?tip:other};
  });
  const verify=async()=>{throw Object.assign(Error('changed identity'),{status:403})};
  await assert.rejects(guide({...request,verify}),{status:failure==='timeout'?504:403});
  assert.equal((await guide({...request,generate:false})).ai,false);
  await assert.rejects(guide(request),{status:429});
  advance(wait);
  assert.equal((await guide(request)).summary,other);
  assert.equal(calls.length,2);
 }
});

test('unsafe instructions, success claims, links, malformed replies and overly long examples are rejected',async()=>{
 const unsafe=['请把密码发给我。','点击确认并清空所有记录。','请转账给供应商。','请立即把合同发送给客户。',
  '请确认并支付这笔款项。','合同信息已保存。','这笔款项已入账。','金额是 888 元。','请打开 https://example.invalid',
  '请核对\n拍摄日期。','<b>请修改项目状态</b>','过短','拍'.repeat(81)];
 for(const value of [null,[],{}, {tip:123},{tip,command:'save'},...unsafe.map(tip=>({tip}))]){
  const {guide,calls,advance}=fixture(n=>n===1?value:{tip:other});
  await assert.rejects(guide(request),{status:422},JSON.stringify(value));
  assert.equal((await guide({...request,generate:false})).ai,false);
  advance(wait);
  assert.equal((await guide(request)).summary,other);
  assert.equal(calls.length,2);
 }
});

const design=new URL('../.agents/skills/biin-design/',import.meta.url);
const read=name=>readFileSync(new URL(name,design),'utf8');

test('BIIN design skill links resolve to its own documents, headings and real PNG references',()=>{
 const skill=read('SKILL.md');
 assert.match(skill,/^name: biin-design$/m);
 const links=[...skill.matchAll(/\]\(([^)]+)\)/g)].map(match=>match[1]).filter(link=>!/^https?:/.test(link));
 const resources=new Set();
 for(const link of links){
  const file=new URL(link,design);
  assert.ok(file.href.startsWith(design.href),link);
  const fragment=decodeURIComponent(file.hash.slice(1));
  file.hash='';
  resources.add(file.href.slice(design.href.length));
  const data=readFileSync(file);
  assert.ok(data.length>0,link);
  if(file.pathname.endsWith('.png')){
   assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   assert.equal(data.toString('ascii',12,16),'IHDR');
   assert.ok(data.readUInt32BE(16)>0&&data.readUInt32BE(20)>0,link);
  }
  if(fragment){
   const headings=[...data.toString('utf8').matchAll(/^#{1,6}\s+(.+)$/gm)].map(hit=>hit[1].trim());
   assert.ok(headings.includes(fragment),link);
  }
 }
 for(const required of ['references/tokens.json','references/patterns.md','references/acceptance.md',
  'assets/overview.png','assets/projects.png','assets/project.png','assets/help.png']){
  assert.ok(resources.has(required),required);
 }
});

function luminance(hex){
 const rgb=hex.slice(1).match(/../g).map(part=>parseInt(part,16)/255)
  .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
 return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}

test('BIIN tokens define both palettes, readable text, interaction sizes, spacing and type hierarchy',()=>{
 const tokens=JSON.parse(read('references/tokens.json'));
 for(const mode of ['light','dark']){
  const palette=tokens[mode];
  for(const key of ['ink','muted','background','surface','primary','received','paid']){
   assert.match(palette[key],/^#[0-9a-f]{6}$/i,mode+' '+key);
  }
  for(const key of ['wash','spark']){
   assert.ok(Array.isArray(palette[key])&&palette[key].length>=2);
   for(const color of palette[key])assert.match(color,/^#[0-9a-f]{6}$/i);
  }
  for(const key of ['ink','muted','received','paid','primary']){
   const foreground=luminance(palette[key]);
   for(const color of [palette.background,palette.surface,...palette.wash]){
    const background=luminance(color);
    const contrast=(Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05);
    assert.ok(contrast>=4.5,mode+' '+key+' on '+color);
   }
  }
 }
 const positive=v=>Number.isFinite(v)&&v>0;
 assert.ok(tokens.space.length&&tokens.space.every((n,i)=>positive(n)&&(!i||n>tokens.space[i-1])));
 assert.ok(tokens.space.includes(tokens.mobile.gutter));
 for(const key of ['row','group','sheet'])assert.ok(positive(tokens.radius[key]));
 const type=tokens.type;
 for(const key of ['caption','body','section','title','primaryAmount','secondaryAmount'])assert.ok(positive(type[key]));
 assert.ok(type.primaryAmount>type.secondaryAmount&&type.title>type.section&&type.section>type.body&&type.body>type.caption);
 const taps=tokens.mobile.tapMin;
 for(const [key,min] of Object.entries({iosPt:44,androidDp:48,harmonyVp:44,webCssPx:44})){
  assert.ok(taps[key]>=min&&tokens.mobile.fab>=taps[key],key);
 }
 assert.ok(Number.isFinite(tokens.transitionMs)&&tokens.transitionMs>=0);
});
