import { DataRecord, text } from './LedgerCore';

export const CONTRACT_STATUSES: string[] = ['草稿', '待签署', '已签署', '履约中', '已完结', '已终止'];
export class ContractTotals {
  amount: number = 0; paid: number = 0; invoiced: number = 0; remaining: number = 0;
}
export function contractTotals(contract: DataRecord, records: DataRecord[]): ContractTotals {
  const result = new ContractTotals(); result.amount = Math.round(Number(contract['amount'] || 0) * 100);
  for (const event of records) {
    if (text(event, 'kind') !== 'contractEvent' || text(event, 'contractId') !== text(contract, 'id')) continue;
    const amount = Math.round(Number(event['amount'] || 0) * 100); if (!Number.isFinite(amount)) continue;
    if (text(event, 'eventType') === 'invoice' && text(event, 'status') === '有效') result.invoiced += amount * (text(event, 'color') === '红字' ? -1 : 1);
    if (text(event, 'eventType') === 'payment') {
      const source = records.find((r: DataRecord) => text(r, 'kind') === 'entry' && text(r, 'id') === text(event, 'entryId'));
      if (source) result.paid += amount * (['refund_vendor', 'refund_client', 'refund_advance'].includes(text(source, 'type')) ? -1 : 1);
    }
  }
  result.remaining = result.amount - result.paid; return result;
}
