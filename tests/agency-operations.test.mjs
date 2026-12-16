import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {createAgencyOperations} from '../cloud/agency-operations.mjs';

const owner = {id:'owner-app',role:'admin'};
const teammate = {id:'producer-app',role:'companion'};
const clientActor = {id:'customer-app',role:'client'};
const projectId = 'legacy-production';
const supplierId = 'legacy-vendor';
const secondSupplierId = 'legacy-vendor-two';
const clientId = 'legacy-client';
const source = [
  {id:projectId,kind:'project',name:'品牌月度内容制作',code:'P011',contactId:clientId},
  {id:supplierId,kind:'contact',name:'场地供应商甲',role:'供应商'},
  {id:secondSupplierId,kind:'contact',name:'场地供应商乙',role:'供应商'},
  {id:clientId,kind:'contact',name:'签约品牌方',role:'客户'},
];

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'baice-ops-'));
  let db = new LocalStore(directory);
  t.after(()=>{
    db.close();
    fs.rmSync(directory,{recursive:true,force:true});
  });
  const insert = db.sqlite.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)');
  for(const record of source) insert.run(OWNER,record.id,record.kind,JSON.stringify(record),'2026-12-10T12:00:00Z');
  let clock = Date.parse('2026-12-10T12:00:00Z');
  const next = () => createAgencyOperations({store:db,now:()=>clock++});
  return {
    get db(){return db;},
    service:next(),
    advanceTime(ms){clock+=ms;},
    restart(){db.close();db=new LocalStore(directory);return next();}
  };
}

function command(service, actor, action, fields) {
  return service.command(actor,{action,...fields});
}

test('供应商比价采用真实账套编号，选择报价生成唯一采购并按顺序记录签订、收货',t=>{
  const f=fixture(t),service=f.service;
  const before=f.db.snapshot();
  const create = (id,amount) => command(service,teammate,'save_bid',{projectId,supplierId:id,title:'两日场租报价',amount});
  assert.throws(()=>create(clientId,2100),{status:400});
  assert.throws(()=>create(secondSupplierId,'21.001'),{status:400});
  assert.throws(()=>command(service,teammate,'save_bid',{projectId:'invented',supplierId,title:'错误项目',amount:100}),{status:404});
  const first = create(supplierId,'2000.25').id;
  const second = create(secondSupplierId,2200).id;
  const order=command(service,teammate,'create_order',{bidId:first,due:'2026-12-24'}).id;
  assert.equal(command(service,teammate,'create_order',{bidId:first,due:'2026-12-25'}).id,order);
  assert.throws(()=>command(service,teammate,'save_bid',{id:first,projectId,supplierId,title:'修改已选报价',amount:1800}),{status:409});
  assert.throws(()=>command(service,teammate,'advance_order',{id:order,status:'signed'}),{status:403});
  assert.throws(()=>command(service,owner,'advance_order',{id:order,status:'received'}),{status:409});
  command(service,owner,'advance_order',{id:order,status:'signed',notes:'已核对供应商确认单'});
  command(service,owner,'advance_order',{id:order,status:'received'});
  command(service,owner,'advance_order',{id:order,status:'received'});

  const restarted=f.restart();
  const read=restarted.read(owner);
  assert.deepEqual(read.bids.map(b=>[b.id,b.status]).sort(),[[first,'selected'],[second,'open']].sort());
  assert.deepEqual(read.purchaseOrders.map(b=>[b.id,b.bidId,b.amount,b.status,b.due]),[[order,first,2000.25,'received','2026-12-24']]);
  assert.deepEqual(read.audit.filter(a=>a.action==='advance').map(a=>[a.actorId,a.details.to]),[[owner.id,'received'],[owner.id,'signed']]);
  assert.deepEqual(restarted.read(teammate).audit,[]);
  assert.deepEqual(f.db.snapshot(),before);
  assert.equal(f.db.revision(),0);
});

test('交付留存每版原链接和反馈，正式验收仅管理员操作，不写会计分录',t=>{
  const f=fixture(t),s=f.service,before=f.db.snapshot();
  const publish=(packageId,link)=>command(s,teammate,'publish_delivery',{projectId,packageId,title:'短片成片',link});
  assert.throws(()=>publish(undefined,'javascript:alert(1)'),{status:400});
  const v1=publish(undefined,'https://example.test/review/v1');
  assert.equal(v1.version,1);
  assert.throws(()=>publish(v1.packageId,'https://example.test/review/v2'),{status:409});
  assert.throws(()=>command(s,teammate,'review_delivery',{id:v1.id,status:'accepted'}),{status:403});
  assert.throws(()=>command(s,owner,'review_delivery',{id:v1.id,status:'needsChanges'}),{status:400});
  command(s,owner,'review_delivery',{id:v1.id,status:'needsChanges',feedback:'调整片尾品牌字幕'});
  const v2=publish(v1.packageId,'https://example.test/review/v2');
  assert.equal(v2.version,2);
  assert.throws(()=>command(s,owner,'review_delivery',{id:v1.id,status:'accepted'}),{status:409});
  command(s,owner,'review_delivery',{id:v2.id,status:'accepted'});
  const deliveries=s.read(owner).deliveries.sort((a,b)=>a.version-b.version);
  assert.deepEqual(deliveries.map(o=>[o.version,o.link,o.status,o.feedback]),[
    [1,'https://example.test/review/v1','needsChanges','调整片尾品牌字幕'],
    [2,'https://example.test/review/v2','accepted',''],
  ]);
  assert.deepEqual(f.db.snapshot(),before);
  assert.throws(()=>s.read(clientActor),{status:403});
  assert.throws(()=>command(s,clientActor,'publish_delivery',{}),{status:403});
});

test('采购协作链接只展示对应单据，签收与采购签订分离，撤回或过期立即失效',t=>{
  const f=fixture(t),s=f.service,before=f.db.snapshot();
  const bid = command(s,teammate,'save_bid',{projectId,supplierId,title:'内部议价标题',notes:'不得给供应商看',amount:'2000.25'}).id;
  const order = command(s,teammate,'create_order',{bidId:bid,title:'器材租赁采购单',due:'2026-12-24',notes:'仅内部成本标记'}).id;
  const otherBid = command(s,teammate,'save_bid',{projectId,supplierId:secondSupplierId,title:'竞争供应商报价',amount:1788}).id;
  const otherOrder = command(s,teammate,'create_order',{bidId:otherBid}).id;
  assert.throws(()=>command(s,teammate,'share_document',{resource:'order',id:order}),{status:403});
  assert.throws(()=>command(s,owner,'share_document',{resource:'order',id:order,days:31}),{status:400});
  const share = command(s,owner,'share_document',{resource:'order',id:order,days:3});
  const shortShare = command(s,owner,'share_document',{resource:'order',id:otherOrder,days:1});
  const unused = randomBytes(32).toString('base64url');
  assert.throws(()=>s.external({token:unused,action:'read'}),{status:404});
  const sql = f.db.sqlite.prepare('SELECT * FROM bwork_ops_shares WHERE id=?').get(share.id);
  assert.equal(sql.token_hash,createHash('sha256').update(share.token).digest('hex'));
  assert.equal(JSON.stringify(sql).includes(share.token),false);
  assert.deepEqual(s.read(teammate).shares,[]);
  assert.equal(JSON.stringify(s.read(owner).shares).includes(sql.token_hash),false);
  assert.deepEqual(s.external({token:share.token,action:'read',id:otherOrder}),{
    ok:true,resource:'order',expiresAt:share.expiresAt,document:{title:'器材租赁采购单',amount:2000.25,due:'2026-12-24',acknowledgedAt:null}
  });
  assert.throws(()=>s.external({token:share.token,action:'request_changes',feedback:'无权'}),{status:400});
  const acknowledged=s.external({token:share.token,action:'accept'});
  assert.ok(acknowledged.document.acknowledgedAt);
  assert.deepEqual(s.external({token:share.token,action:'accept'}),acknowledged);
  const after = s.read(owner), ordered = after.purchaseOrders.find(o=>o.id===order);
  assert.equal(ordered.status,'planned');
  assert.equal(ordered.supplierAcknowledgedAt,acknowledged.document.acknowledgedAt);
  assert.deepEqual(after.audit.filter(a=>a.action==='external_acknowledge').map(a=>a.actorId),['external-share:'+share.id]);
  assert.equal(JSON.stringify(after.audit).includes(share.token),false);
  assert.throws(()=>command(s,teammate,'revoke_share',{id:share.id}),{status:403});
  command(s,owner,'revoke_share',{id:share.id});
  assert.throws(()=>s.external({token:share.token,action:'read'}),{status:404});
  assert.ok(s.read(owner).purchaseOrders.find(o=>o.id===order).supplierAcknowledgedAt);
  f.advanceTime(86_400_000);
  assert.throws(()=>s.external({token:shortShare.token,action:'read'}),{status:404});
  assert.deepEqual(f.db.snapshot(),before);
});

test('客户只能审阅被分享的当前版本，保留反馈且重复请求不会覆盖审阅结果',t=>{
  const {service:s,db}=fixture(t),before=db.snapshot();
  const version = (number,packageId) => command(s,teammate,'publish_delivery',{projectId,packageId,title:'客户短片',
    link:'https://example.test/v'+number,notes:'内部剪辑说明'});
  const first = version(1);
  const link1 = command(s,owner,'share_document',{resource:'delivery',id:first.id});
  assert.deepEqual(s.external({token:link1.token,action:'read'}).document,{title:'客户短片',version:1,
    link:'https://example.test/v1',status:'toReview'});
  assert.throws(()=>s.external({token:link1.token,action:'request_changes',feedback:'  '}),{status:400});
  const feedback = '尾版改用新品牌标识';
  const response = s.external({token:link1.token,action:'request_changes',feedback});
  assert.equal(response.document.feedback,feedback);
  assert.equal(response.document.status,'needsChanges');
  assert.deepEqual(s.external({token:link1.token,action:'request_changes',feedback}),response);
  assert.throws(()=>s.external({token:link1.token,action:'accept'}),{status:409});
  assert.throws(()=>command(s,owner,'share_document',{resource:'delivery',id:first.id}),{status:409});
  const second = version(2,first.packageId);
  assert.throws(()=>s.external({token:link1.token,action:'read'}),{status:409});
  assert.throws(()=>s.external({token:link1.token,action:'accept'}),{status:409});
  const link2 = command(s,owner,'share_document',{resource:'delivery',id:second.id,days:30});
  assert.equal(s.external({token:link2.token,action:'accept'}).document.status,'accepted');
  const read=s.read(owner);
  assert.deepEqual(read.deliveries.map(d=>[d.version,d.status]).sort(),[[1,'needsChanges'],[2,'accepted']]);
  assert.deepEqual(read.audit.filter(a=>a.action==='external_review').map(a=>a.actorId),['external-share:'+link2.id,'external-share:'+link1.id]);
  assert.deepEqual(db.snapshot(),before);
});
