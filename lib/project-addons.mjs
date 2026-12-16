import {PAY_IN,REFUND_OUT} from './contracts.mjs';
import {REIMBURSEMENT,amountCents,validEvidenceDate} from './reimbursements.mjs';

export const PROJECT_ADDON='projectAddon';
export const ADDON_STATES=['待确认','进行中','已完成','已取消'];
const signed=new Set(['已签署','履约中','已完结']);
const zeroSafe=value=>amountCents(value)||0;


// Project records retain their original contract amount. Supplemental contracts
// and quotes are management data, never postings or edits to the project.
export function projectContractAmounts(records,asOf=new Date(Date.now()+8*3600000).toISOString().slice(0,10)){
    const totals=new Map(), linked=new Map();
    for(const row of records){
        if(row.kind==='project'){
            const baseCents=Math.round((Number(row.contract)||0)*100);
            totals.set(row.id,{baseCents,signedCents:0,provisionalCents:0,pendingCents:0,totalCents:baseCents,addons:new Map()});
        }
        if(row.kind!=='contract'||row.role!=='乙方'||!row.addonId)continue;
        if(!linked.has(row.addonId))linked.set(row.addonId,new Map());
        linked.get(row.addonId).set(row.id,row);
    }
    for(const addon of records){
        if(addon.kind!==PROJECT_ADDON)continue;
        const total=totals.get(addon.projectId);
        if(!total||total.addons.has(addon.id))continue;
        const customers=[...(linked.get(addon.id)?.values()||[])].filter(c=>c.projectId===addon.projectId);
        const effective=customers.filter(c=>signed.has(c.status)&&(!c.signDate||c.signDate<=asOf));
        const quote=zeroSafe(addon.quotedAmount);
        let source='pending', cents=0;
        if(addon.status==='已取消')source='cancelled';
        else if(effective.length){
            // A zero-value signed amendment also supersedes the original quote.
            source='signed';
            cents=effective.reduce((sum,c)=>sum+Math.round(Number(c.amount)*100),0);
            total.signedCents+=cents;
        }else if(customers.some(c=>c.status==='已终止'))source='terminated';
        else if(customers.some(c=>signed.has(c.status)))source='future';
        else if(addon.requestedOn>asOf)source='future';
        else if(['进行中','已完成'].includes(addon.status)){
            source='provisional';
            cents=quote;
            total.provisionalCents+=cents;
        }else total.pendingCents+=quote;
        total.addons.set(addon.id,{source,cents});
        total.totalCents+=cents;
    }
    return totals;
}

export function addonFor(record,contracts) {
    return record?.addonId||contracts.get(record?.contractId)?.addonId||'';
}

export function validateAddonRecord(row,records) {
    if(row.kind===PROJECT_ADDON){
        if(!records.some(item=>item.kind==='project'&&item.id===row.projectId))return ['请选择增项所属的主项目'];
        if(typeof row.name!=='string'||!row.name.trim()||row.name.length>120)return ['请填写 120 字以内的增项名称'];
        if(!ADDON_STATES.includes(row.status)||!validEvidenceDate(row.requestedOn))return ['请选择有效的需求日期和增项状态'];
        if(row.quotedAmount!=null&&row.quotedAmount!==''&&!Number.isFinite(amountCents(row.quotedAmount)))return ['增项报价须为有效金额，最多两位小数'];
        if(row.note!=null&&(typeof row.note!=='string'||row.note.length>4000))return ['增项范围和备注最多 4000 字'];
        return [];
    }
    if(!['entry','contract',REIMBURSEMENT].includes(row.kind))return [];
    if(row.addonId!=null&&typeof row.addonId!=='string')return ['项目增项无效'];
    if(row.addonId){
        const addon=records.find(item=>item.kind===PROJECT_ADDON&&item.id===row.addonId);
        if(!addon||addon.projectId!==row.projectId)return ['增项须归属所选项目'];
    }
    if(row.kind==='entry'&&row.addonId&&row.contractId){
        const contract=records.find(item=>item.kind==='contract'&&item.id===row.contractId);
        if(contract?.addonId&&contract.addonId!==row.addonId)return ['流水和增补合同须归属同一增项'];
    }
    if(row.kind==='contract'&&row.baseContractId){
        const base=records.find(item=>item.kind==='contract'&&item.id===row.baseContractId);
        if(!row.addonId||!base||base.id===row.id||base.addonId||base.projectId!==row.projectId||
            base.contactId!==row.contactId||base.role!==row.role)return ['请选择同项目、同合作方和同我方角色的主合同'];
    }
    return [];
}

// Reuse the original journal and payment allocations. A receipt may cover both
// a main contract and a supplement, so attribute its allocated parts first.
export function addonSummaries(records,projectId,asOf,projectEntries,journals,paymentEvents) {
    const addons=records.filter(row=>row.kind===PROJECT_ADDON&&row.projectId===projectId);
    if(!addons.length)return [];
    const contracts=new Map(records.filter(row=>row.kind==='contract'&&row.projectId===projectId).map(row=>[row.id,row]));
    const entries=new Map(projectEntries.map(row=>[row.id,row]));
    const correctionAddons=new Map(records.filter(row=>row.kind===REIMBURSEMENT&&row.advanceSettlement?.correctionId)
        .map(row=>[row.advanceSettlement.correctionId,row.addonId]));
    for(const row of records)if(row.kind==='adjustment'&&row.vatSourceId&&row.projectId===projectId)
        correctionAddons.set(row.id,addonFor(entries.get(row.vatSourceId),contracts));
    const byId=new Map(addons.map(addon=>[addon.id,{
        id:addon.id,quotedCents:zeroSafe(addon.quotedAmount),hasQuote:addon.quotedAmount!=null&&addon.quotedAmount!=='',
        signedCents:0,receivedCents:0,costCents:0,contractCount:0,signedCount:0
    }]));
    for(const contract of contracts.values()){
        const item=byId.get(contract.addonId);
        if(!item)continue;
        item.contractCount++;
        if(signed.has(contract.status)&&(!contract.signDate||contract.signDate<=asOf)){
            item.signedCount++;
            if(contract.role==='乙方')item.signedCents+=zeroSafe(contract.amount);
        }
    }
    for(const journal of journals){
        const item=byId.get(correctionAddons.get(journal.source)||addonFor(entries.get(journal.source),contracts));
        if(item)item.costCents+=journal.lines.filter(line=>line.account==='1405'||line.account==='6401').reduce((sum,line)=>sum+line.amount,0);
    }
    const allocations=new Map();
    for(const event of paymentEvents){
        if(event.kind!=='contractEvent'||event.eventType!=='payment'||!entries.has(event.entryId))continue;
        if(!allocations.has(event.entryId))allocations.set(event.entryId,[]);
        allocations.get(event.entryId).push(event);
    }
    for(const entry of entries.values()){
        const refund=REFUND_OUT.includes(entry.type);
        if(!refund&&!PAY_IN.includes(entry.type))continue;
        const sign=refund?-1:1;
        let remaining=zeroSafe(entry.amount);
        for(const allocation of allocations.get(entry.id)||[]){
            const allocated=zeroSafe(allocation.amount);
            remaining-=allocated;
            const item=byId.get(contracts.get(allocation.contractId)?.addonId);
            if(item)item.receivedCents+=sign*allocated;
        }
        const item=byId.get(addonFor(entry,contracts));
        if(item)item.receivedCents+=sign*Math.max(0,remaining);
    }
    return [...byId.values()];
}

// A base contract must never be converted into its own supplement. The amount,
// events, files and counterparties stay on the original contract row.
export function addonCandidates(people,addon){
    if(!addon?.id||!addon.projectId)return [];
    const parents=new Set(),conflicts=new Set();
    for(const r of people){
        if(r.kind==='contract'&&r.baseContractId)parents.add(r.baseContractId);
        if(r.kind==='entry'&&r.contractId&&r.addonId&&r.addonId!==addon.id)conflicts.add(r.contractId);
    }
    return people.filter(r=>r.kind==='contract'&&r.projectId===addon.projectId&&!r.addonId&&
        !r.baseContractId&&!parents.has(r.id)&&!conflicts.has(r.id)&&r.status!=='已终止');
}
export function linkAddonContract(records,addonId,contractId,baseId=''){
    const a=records.find(r=>r.kind===PROJECT_ADDON&&r.id===addonId);
    const c=addonCandidates(records,a).find(r=>r.id===contractId);
    if(!c||!a)throw Error('请重新选择同项目、未关联增项的合同。');
    const updated={...c,addonId,baseContractId:baseId};
    const errors=validateAddonRecord(updated,records);
    if(errors.length)throw Error(errors[0]);
    return updated;
}
