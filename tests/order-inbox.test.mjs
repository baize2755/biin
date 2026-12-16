import assert from 'node:assert/strict';
import {test} from 'node:test';
import {availableActions,pendingLabel,pendingOrders,compareInbox} from '../lib/order-inbox.mjs';

const from='100001',to='100002';
const order=(status,extra={})=>({id:'test',version:1,from,to,status,...extra});
const data=(code,orders)=>({connected:true,me:{code},orders});
test('收发双方只有轮到自己时才增加协作待办',()=>{
 for(const [o,buyer,supplier] of [
   [order('invited'),'','处理委托'],
   [order('invited',{quote:{amountCents:3000}}),'确认报价',''],
   [order('accepted'),'','提交成果'],
   [order('revision'),'','修改交付'],
   [order('delivered'),'验收成果',''],
   [order('delivered',{change:{by:from}}),'','确认变更'],
   [order('revision',{change:{by:to}}),'确认变更',''],
   [order('approved',{paidCents:3000}),'登记付款',''],
   [order('paid'),'','核实到账']
 ]){
  assert.equal(pendingLabel(o,from),buyer);
  assert.equal(pendingLabel(o,to),supplier);
  assert.equal(pendingLabel(o,'unrelated'),'');
  assert.equal(pendingOrders(data(from,[o])).length,buyer?1:0);
  assert.equal(pendingOrders(data(to,[o])).length,supplier?1:0);
 }
});
test('多版本按单号只留一份最新状态，离线和结束的委托不提醒',()=>{
 const v1=order('invited');
 const closed=order('cancelled',{version:2});
 for(const items of [[closed,v1],[v1,closed]])assert.deepEqual(pendingOrders(data(to,items)),[]);
 for(const status of ['settled','cancelled','declined']){
  const o=order(status,{quote:{},change:{by:from}});
  assert.equal(pendingLabel(o,to),'');assert.equal(pendingLabel(o,from),'');
 }
 const snapshot=data(to,[v1,v1]);
 assert.equal(pendingOrders(snapshot).length,1);
 for(const d of [null,undefined,{}, {...snapshot,connected:false}, {...snapshot,revoked:true}, {...snapshot,stale:true}]){
  assert.deepEqual(pendingOrders(d),[]);
 }
});
test('制作成本确认优先于验收，一单即使有多个操作也只有一条提醒',()=>{
 const o=order('delivered',{projectView:{allowCost:true},pendingCost:{revision:1}});
 assert.equal(pendingLabel(o,from),'核对制作成本');
 assert.equal(pendingLabel(o,to),'');
 assert.equal(pendingOrders(data(from,[o])).length,1);
 assert(!availableActions(o,from).includes('approve'));
 assert.equal(pendingLabel({...o,change:{by:to}},from),'确认变更');
 assert.equal(pendingLabel({...o,pendingCost:undefined},from),'验收成果');
});
test('全部待办优先展示协作，组内按日期排列，未排期的同组记录靠后',()=>{
 const rows=[{id:1,type:'项目',day:'2026-01-01'},{id:2,type:'协作',day:''},{id:3,type:'协作',day:'2026-12-01'},{id:4,type:'财务',day:''},{id:5,type:'协作',day:'2026-02-01'}];
 assert.deepEqual(rows.sort(compareInbox).map(i=>i.id),[5,3,2,1,4]);
});
