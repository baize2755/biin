const assert=require('node:assert/strict');
const {test}=require('node:test');
const path=require('node:path');
const dir=process.env.CORE_BUILD_DIR;
const {makeAddon,addonsForProject,addonForEntry}=require(path.join(dir,'ProjectAddons.js'));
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
 const child=makeAddon({id:'extra',projectId:'p',name:'增拍半天 ',status:'待确认',requestedOn:'2026-11-25',quotedAmount:'6000'});
 assert.equal(child.quotedAmount,'6000.00');
 const base={...newContract('main','p'),contactId:'customer'};
 const listed=[{id:'p',kind:'project'},{id:'customer',kind:'contact'},child,base];
 assert.equal(addonsForProject(listed,'p').length,1);
 assert.equal(addonsForProject(listed,'other').length,0);
 const draft=newContract('addon-contract','p');const values={...contractForm(draft),name:'补拍合同',contactId:'customer',addonId:'extra',baseContractId:'main',amount:'6000'};
 const supplement=buildContract(draft,values,{},[],listed);
 assert.equal(supplement.baseContractId,'main');
 assert.equal(addonForEntry({kind:'entry',contractId:supplement.id},[...listed,supplement]),'extra');
 assert.throws(()=>buildContract(draft,{...values,addonId:'wrong'}, {},[],listed),/归属/);
});
