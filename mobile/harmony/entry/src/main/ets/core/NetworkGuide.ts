import { DataRecord, text } from './LedgerCore';
import { OpcState, readOpcState, orderActions, pendingOrder, closedOrder, orderStatus } from './Collaboration';
import { collaborationReminder } from './WorkspaceHome';

// Only preview the authority, never the single-use ticket. Actual verification and
// joining still happen at the authenticated workspace, not at a user-provided URL.
export function inviteSite(raw: string): string {
  const link = raw.trim();
  if (link.length > 600) return '';
  const match = /^(https?:\/\/(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?)\/#join=[A-Za-z0-9_-]{43}$/.exec(link);
  if (!match || (!match[1].startsWith('https://') && !/^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(match[1]))) return '';
  const port = /:(\d+)$/.exec(match[1]);
  return port && Number(port[1]) > 65535 ? '' : match[1];
}

export function localInvite(site: string): boolean {
  return /^https?:\/\/(?:127\.0\.0\.1|\[::1\]|localhost)(?::\d+)?$/.test(site);
}

// Match the home inbox: count an order once and keep only its newest version.
export function readNetworkDesk(response: DataRecord): OpcState {
  const state = readOpcState(response);
  const code = text(state.me, 'code');
  const latest = new Map<string, DataRecord>();
  if (state.connected && !state.revoked && code) {
    for (const order of state.orders) {
      const id = text(order, 'id');
      const from = text(order, 'from');
      const to = text(order, 'to');
      if (!id || !from || !to || from === to || (from !== code && to !== code)) continue;
      const previous = latest.get(id);
      if (!previous || Number(text(order, 'version') || '0') >= Number(text(previous, 'version') || '0')) {
        latest.set(id, order);
      }
    }
  }
  state.orders = Array.from(latest.values());
  return state;
}

export function orderDue(row: DataRecord): string {
  return text(row, ['approved', 'paid'].includes(text(row, 'status')) ? 'payDue' : 'due');
}

export function nextOrder(rows: DataRecord[], code: string, project: string): DataRecord | undefined {
  let next: DataRecord | undefined = undefined;
  for (const row of rows) {
    if (!pendingOrder(row, code) || (project && text(row, 'projectId') !== project)) continue;
    if (!next || (orderDue(row) || '9999') < (orderDue(next) || '9999')) next = row;
  }
  return next;
}

export function deskActions(row: DataRecord, code: string, mayReceive: boolean): string[] {
  return orderActions(row, code).filter((key: string) => mayReceive || !['accept', 'quote'].includes(key));
}

export function stepLabel(row: DataRecord, code: string, mayReceive: boolean): string {
  const step = orderActions(row, code)[0];
  if (step === 'accept' && !mayReceive) return '接单权限已暂停';
  const todo = collaborationReminder(row, code);
  if (todo) return '待我' + todo;
  if (closedOrder(row)) return orderStatus(row);
  if (row['change']) return '等对方确认变更';
  if (row['quote']) return '等对方确认报价';
  if (row['pendingCost']) return '等对方核对成本';
  const titles: Record<string, string> = {
    'invited': '等对方接单', 'accepted': '等对方交付', 'revision': '等对方修改',
    'delivered': '等对方验收', 'approved': '等对方付款', 'paid': '等对方确认到账'
  };
  return titles[text(row, 'status')] || '请核对委托状态';
}

export function orderStage(row: DataRecord): number {
  const status = text(row, 'status');
  if (status === 'invited') return 1;
  if (status === 'accepted' || status === 'revision') return 2;
  if (status === 'delivered') return 3;
  if (['approved', 'paid', 'settled'].includes(status)) return 4;
  return 0;
}

export function stepHint(row: DataRecord, code: string, mayReceive: boolean): string {
  const action = orderActions(row, code)[0];
  if (action === 'accept' && !mayReceive) return '请联系运营方恢复接单权限，或在其他操作中谢绝委托。';
  const hints: Record<string, string> = {
    'accept': '先核对工作范围、交付日和金额。价格不合适时可提交新报价。',
    'acceptQuote': '比较原价与新报价。接受后将按新价格履约。',
    'acceptChange': '核对改动后的金额和交付日，再决定是否同意。',
    'deliver': '按验收约定准备成果，提交后由对方验收。',
    'approve': '先查看交付记录。需要调整时可要求修改。',
    'costApprove': '核对费用明细和是否另行收费，再确认制作预算。',
    'pay': '先完成实际付款，再登记本次金额和凭证。',
    'receipt': '请核对银行实际到账和付款记录，确认无误后再提交。'
  };
  if (hints[action]) return hints[action];
  if (closedOrder(row)) return '本单已结束，可查看服务明细与协作记录。';
  return '当前无需确认，可稍后刷新查看进展。';
}
