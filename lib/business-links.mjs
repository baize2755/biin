import {REIMBURSEMENT, reimbursedEntryIds} from './reimbursements.mjs';

import {addonFor} from './project-addons.mjs';

const families = {
  customer: ['sale_ar','sale_bank','receive_ar','receive_advance','advance_sale','early_invoice','advance_vat','early_revenue','defer_sale','defer_vat','discount','refund_client','refund_advance'],
  supplier: ['vendor_ap','vendor_bank','pay_vendor','prepay_vendor','settle_prepay','refund_vendor','mgmt_ap','mgmt_bank','commission','asset_buy','asset_ap'],
  employee: ['employee_expense','repay_employee'],
  float: ['producer_advance','producer_expense','producer_return']
};
const familyOf = new Map(Object.entries(families).flatMap(([family,types])=>types.map(type=>[type,family])));
export const businessFamily = type => familyOf.get(type) || '';
export const BUSINESS_LINK = 'businessLink';

// Only explicit links and the reimbursement service can assign an entry to a case.
export function validateBusinessLinks(records) {
  const links=records.filter(row=>row.kind===BUSINESS_LINK);
  if (!links.length) return [];
  const entries=new Map(records.filter(row=>row.kind==='entry').map(row=>[row.id,row]));
  const children=new Set(links.map(link=>link.entryId));
  const scope=new Map(records.filter(row=>row.kind==='contract').map(row=>[row.id,row]));
  const managed=reimbursedEntryIds(records);
  const contracts=new Map();
  if (children.size!==links.length) return ['一条流水只能归属一笔业务，请先解除原关联'];
  for (const {rootId,entryId} of links) {
    const root=entries.get(rootId), entry=entries.get(entryId);
    if (!root||!entry||rootId===entryId||children.has(rootId)) return ['业务关联的原流水不存在或已归入另一笔业务，请先解除关联'];
    if (managed.has(rootId)||managed.has(entryId)||entry.reimbursementId||root.reimbursementId)
      return ['项目报销单的垫付与还款由报销单统一关联'];
    const family=businessFamily(root.type);
    if (!family||family!==businessFamily(entry.type)||root.contactId!==entry.contactId||(root.projectId||'')!==(entry.projectId||''))
      return ['只可归集同一项目、同一往来方和同一业务方向的流水'];
    if(addonFor(root,scope)!==addonFor(entry,scope))return ['只可归集同一增项的流水，请先核对原始流水归属'];
    const contract=contracts.get(rootId)||root.contractId||entry.contractId||'';
    if ([root.contractId,entry.contractId].some(id=>id&&id!==contract)) return ['不同合同的流水不能归为同一笔业务'];
    contracts.set(rootId,contract);
  }
  return [];
}
export function ownerMap(records) {
  const owners=new Map();
  const roots=new Set(records.filter(row=>row.kind===BUSINESS_LINK).map(row=>row.rootId));
  for (const row of records) {
    if (row.kind===BUSINESS_LINK) owners.set(row.entryId,row.rootId);
    if (row.kind===REIMBURSEMENT) {
      for (const line of row.lines||[]) if (line.entryId) owners.set(line.entryId,row.id);
      if (row.payment?.entryId) owners.set(row.payment.entryId,row.id);
    }
  }
  for (const row of records.filter(row=>row.kind===REIMBURSEMENT)) {
    for (const id of row.advanceSettlement?.expenseIds || [])
      if (!owners.has(id) && !roots.has(id)) owners.set(id,row.id);
  }
  return owners;
}
