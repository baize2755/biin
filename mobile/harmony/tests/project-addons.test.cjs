const assert=require('node:assert/strict');
const {test}=require('node:test');
const path=require('node:path');
const dir=process.env.CORE_BUILD_DIR;
const {addonCandidates,addonContractAmounts,addonDate,addonMainContracts,addonQuoteCents,makeAddon,addonsForProject,addonForEntry,linkAddonContract}=require(path.join(dir,'ProjectAddons.js'));
const {newContract,contractForm,buildContract}=require(path.join(dir,'ContractForms.js'));
const {statusTone,businessTitle}=require(path.join(dir,'LedgerStatus.js'));

test('已结清、待回款、部分回款和票据分别可辨认',()=>{
 assert.equal(statusTone('已还清'),'success');
 assert.equal(statusTone('待回款'),'danger');
 assert.equal(statusTone('部分回款'),'warning');
 assert.equal(statusTone('票据齐备'),'success');
 assert.equal(businessTitle('*生产生活服务*影视制作'),'影视制作');
});
test('增项记录归到原项目，增补合同及相关流水沿用增项',()=>{
 const project={id:'p',kind:'project'};
 const child=makeAddon({id:'extra',projectId:'p',name:'增拍半天 ',status:'待确认',requestedOn:'2026-11-25',quotedAmount:'6000'},[project]);
 assert.equal(child.quotedAmount,'6000.00');
 const base={...newContract('main','p'),contactId:'customer'};
 const listed=[project,{id:'customer',kind:'contact'},child,base];
 assert.equal(addonsForProject(listed,'p').length,1);
 assert.equal(addonsForProject(listed,'other').length,0);
 const draft=newContract('addon-contract','p');const values={...contractForm(draft),name:'补拍合同',contactId:'customer',addonId:'extra',baseContractId:'main',amount:'6000'};
 const supplement=buildContract(draft,values,{},[],listed);
 assert.equal(supplement.baseContractId,'main');
 assert.equal(addonForEntry({kind:'entry',contractId:supplement.id},[...listed,supplement]),'extra');
 assert.throws(()=>buildContract(draft,{...values,addonId:'wrong'}, {},[],listed),/归属/);
});

test('增项报价、日期与服务端校验一致，存量未知字段和零值保留',async()=>{
 const {amountCents}=await import('../../../lib/reimbursements.mjs');
 const {validateAddonRecord}=await import('../../../lib/project-addons.mjs');
 const project={id:'p',kind:'project'};
 const draft={id:'extra',projectId:'p',name:' 增项 ',requestedOn:'2026-11-25',status:'待确认',note:' 补拍 ',serverField:{keep:true}};
 for(const quote of ['000000001.02','0','0.00','1.99','10000000000','10000000000.01','-1','abc','1.001']){
  assert.equal(addonQuoteCents(quote),amountCents(quote));
  const original={...draft,kind:'projectAddon',quotedAmount:quote};
  if(validateAddonRecord(original,[project]).length)assert.throws(()=>makeAddon(original,[project]),/有效金额/);
  else{
   const result=makeAddon(original,[project]);
   assert.deepEqual(validateAddonRecord(result,[project]),[]);
   assert.equal(addonQuoteCents(result.quotedAmount),amountCents(quote));
   assert.equal(result.name,'增项');
   assert.equal(result.note,'补拍');
   assert.deepEqual(result.serverField,{keep:true});
  }
 }
 assert.equal(makeAddon({...draft,quotedAmount:''},[project]).quotedAmount,'');
 assert.equal(makeAddon({...draft,quotedAmount:'0'},[project]).quotedAmount,'0.00');
 assert.equal(addonDate(new Date('2026-12-31T16:00:00Z')),'2027-01-01');
 assert.throws(()=>makeAddon(draft,[]),/主项目/);
 assert.throws(()=>makeAddon({...draft,requestedOn:'2026-02-30'},[project]),/需求日期/);
 assert.throws(()=>makeAddon({...draft,status:'已签署'},[project]),/增项状态/);
});

test('关联已有合同与 Web 候选规则一致，只更新增项归属和可选主合同',async()=>{
 const web=await import('../../../lib/project-addons.mjs');
 const addon={id:'extra',kind:'projectAddon',projectId:'p'};
 const contract={kind:'contract',projectId:'p',contactId:'customer',role:'乙方',status:'已签署',amount:'730.21'};
 const eligible={...contract,id:'ready',attachments:[{id:'file-1'}],keep:{contractCode:'X'}};
 const main={...contract,id:'main'};
 const others=[
  {...contract,id:'already-linked',addonId:'other'},
  {...contract,id:'child',addonId:'other',baseContractId:'main'},
  {...contract,id:'flow-conflict'},
  {...contract,id:'terminated',status:'已终止'},
  {...contract,id:'another-project',projectId:'q'},
  {...contract,id:'another-role',role:'甲方'},
  {...contract,id:'another-customer',contactId:'other'}
 ];
 const records=[addon,eligible,main,...others,
  {id:'entry-1',kind:'entry',contractId:'flow-conflict',addonId:'other'},
  {id:'entry-2',kind:'entry',contractId:'ready',addonId:'extra'}];
 const ids=rows=>rows.map(row=>row.id);
 assert.deepEqual(ids(addonCandidates(records,addon)),ids(web.addonCandidates(records,addon)));
 assert.deepEqual(ids(addonCandidates(records,addon)),['ready','another-role','another-customer']);
 assert.deepEqual(ids(addonMainContracts(records,eligible)),['main','flow-conflict']);
 const linked=linkAddonContract(records,'extra','ready','main');
 assert.deepEqual(linked,web.linkAddonContract(records,'extra','ready','main'));
 assert.deepEqual(eligible.attachments,[{id:'file-1'}]);
 assert.equal(eligible.addonId,undefined);
 assert.throws(()=>linkAddonContract(records,'extra','main'),/未关联增项/);
 assert.throws(()=>linkAddonContract(records,'extra','ready','ready'),/主合同/);
 assert.throws(()=>linkAddonContract(records,'extra','ready','another-customer'),/主合同/);
 assert.throws(()=>linkAddonContract(records,'extra','ready','another-role'),/主合同/);
 assert.throws(()=>linkAddonContract(records,'extra','ready','another-project'),/主合同/);
});

test('鸿蒙合同含税额的展示回退与 Web 的日期、零值和状态优先级保持一致',async()=>{
 const {projectContractAmounts}=await import('../../../lib/project-addons.mjs');
 const project={id:'p',kind:'project',contract:'1000.25'};
 const addon={kind:'projectAddon',projectId:'p',requestedOn:'2026-08-01',quotedAmount:'30.50',status:'进行中'};
 const supplement={kind:'contract',projectId:'p',role:'乙方',status:'已签署',signDate:'2026-08-10',amount:'42.01'};
 const records=[project,
  {...addon,id:'estimated'},
  {...addon,id:'pending',status:'待确认'},
  {...addon,id:'zero'},
  {...addon,id:'signed',status:'待确认'},
  {...addon,id:'terminated'},
  {...addon,id:'future-sign'},
  {...addon,id:'future-demand',requestedOn:'2026-10-01'},
  {...addon,id:'cancelled',status:'已取消'},
  {...addon,id:'supplier'},
  {...supplement,id:'zero-amendment',addonId:'zero',amount:'0'},
  {...supplement,id:'live-amendment',addonId:'signed'},
  {...supplement,id:'live-amendment',addonId:'signed'},
  {...supplement,id:'terminated-amendment',addonId:'terminated',status:'已终止'},
  {...supplement,id:'later-amendment',addonId:'future-sign',signDate:'2026-10-01'},
  {...supplement,id:'cancelled-amendment',addonId:'cancelled'},
  {...supplement,id:'supplier-amendment',addonId:'supplier',role:'甲方'},
  {...supplement,id:'other-project',addonId:'supplier',projectId:'other'}
 ];
 const date='2026-09-01';
 const web=projectContractAmounts(records,date).get('p');
 const native=addonContractAmounts(records,'p',date);
 assert.deepEqual(native,{...web,addons:[...web.addons].map(([id,row])=>({id,...row}))});
 assert.equal(native.totalCents,110326);
 assert.equal(native.pendingCents,3050);
 assert.deepEqual(native.addons.map(row=>[row.id,row.source]),[
  ['estimated','provisional'],['pending','pending'],['zero','signed'],['signed','signed'],['terminated','terminated'],
  ['future-sign','future'],['future-demand','future'],['cancelled','cancelled'],['supplier','provisional']
 ]);
 assert.equal(native.addons.find(row=>row.id==='zero').cents,0);
 assert.equal(addonContractAmounts([{id:'p',kind:'project'}],'p',date),undefined);
});
