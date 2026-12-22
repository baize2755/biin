const settled: string[] = ['已还清','已还款','已收齐','已收款','已付清','已核清','已核销','已用备用金核销','已开票','票据齐备','已取得发票','已附发票','已签署','已完成','预付款已到位'];
const actionRequired: string[] = ['待回款','待还款','待付款','未匹配到账','逾期','超预算'];
const attention: string[] = ['部分回款','部分支付','部分到位','部分开票','回款待匹配','付款待匹配','核销待匹配','待核销','待补票','有待补票','待确认','待签署','已收款，待匹配','退款待核对','开票金额待核对'];

export function statusTone(label: string): string {
  if (settled.includes(label)) return 'success';
  if (actionRequired.includes(label)) return 'danger';
  if (attention.includes(label)) return 'warning';
  return 'neutral';
}

export function businessTitle(value: string): string {
  const name=value.trim();
  return name.replace(/^\*[^*\r\n]{1,36}\*\s*/, '').trim() || name;
}
