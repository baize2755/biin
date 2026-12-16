import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tierTitle,serviceTitle} from '../lib/service-tiers.mjs';
import {clean} from '../network/protocol.mjs';

const root={id:'dop',name:'摄影指导',tier:'常规',group:'拍摄摄像',unit:'天',priceCents:300000,scope:'现场指导'};
const extra={...root,id:'tier-15',parentId:'dop',tier:'精拍',name:'摄影指导 · 精拍',priceCents:500000,scope:'含勘景及灯光测试'};
const publish=services=>clean('profile',{name:'北双',version:1,available:true,services}).services;
test('原报价与每个附加档位经两次白名单处理仍保持稳定，内部成本不外发',()=>{
 const services=publish([{...root,cost:5000},{...extra,margin:30}]);
 assert.deepEqual(services,[root,extra]);
 assert.deepEqual(publish(services),services);
 assert.equal(serviceTitle(root),'摄影指导 · 常规');
 assert.equal(serviceTitle(extra),extra.name);
 assert.equal(tierTitle(root.name,extra.tier),extra.name);
 assert.equal(tierTitle('文'.repeat(59),extra.tier).length,60);
 assert.deepEqual(publish([{...root,tier:undefined}]),[{id:'dop',name:'摄影指导',unit:'天',scope:'现场指导',group:'拍摄摄像',priceCents:300000}]);
});
test('无效分档、重复名称、跨单位和关联错误均拒绝',()=>{
 for(const row of [{unit:'项目'},{parentId:'tier-15'},{tier:''},{parentId:'other'},{tier:'常规',name:'摄影指导 · 常规'},{name:'调色师 · 精拍'},{priceCents:-1},{tier:'a'.repeat(17)},{id:'dop'}])assert.throws(()=>publish([root,{...extra,...row}]));
 assert.throws(()=>publish([root]));
 assert.throws(()=>publish([extra]));
 assert.throws(()=>publish([root,extra,{...extra,id:'third',parentId:extra.id}]));
 assert.throws(()=>publish([root,{...extra,priceCents:1.1}]));
});
test('制片与跟项目目录包含可独立报价的监制',()=>{
 const list=JSON.parse(readFileSync(new URL('../lib/services.json',import.meta.url),'utf8'));
 assert.equal(new Set(list.map(r=>r.id)).size,list.length);
 const service=list.find(s=>s.name==='监制');
 assert.equal(service.group,'制片与跟项目');
 assert.ok(service.low<=service.base&&service.base<=service.high);
});