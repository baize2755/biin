import { DataRecord, LedgerError, text, validDate } from './LedgerCore';
import { recordArray } from './ContractForms';
import { projectBucket } from './ProjectDisplay';
import { orderActions } from './Collaboration';

export type HomeSource = 'finance' | 'crm' | 'network';
export type HomeLoadState = 'idle' | 'loading' | 'ready' | 'disconnected' | 'revoked' | 'unsupported' | 'forbidden' |
  'session' | 'offline' | 'invalid' | 'unavailable';

export function homeResultState(source: HomeSource, result: DataRecord, month: string): HomeLoadState {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return 'invalid';
  if (source === 'finance') {
    const metrics = nested(result, 'metrics');
    if (text(result, 'month') !== month || !Array.isArray(result['items']) ||
        !['receivable', 'revenue', 'grossProfit', 'bank'].every((key: string) => Number.isSafeInteger(metrics[key]))) return 'invalid';
  } else if (source === 'crm') {
    if (!Array.isArray(result['leads']) || !Array.isArray(result['opportunities'])) return 'invalid';
  } else {
    if (result['revoked'] === true) return 'revoked';
    if (result['connected'] === false) return 'disconnected';
    if (result['stale'] === true) return 'unavailable';
    if (result['connected'] !== true || !text(nested(result, 'me'), 'code') || !Array.isArray(result['orders'])) return 'invalid';
  }
  return 'ready';
}

export function homeFailureState(error: Error): HomeLoadState {
  if (error instanceof SyntaxError) return 'invalid';
  const status = error instanceof LedgerError ? error.status : undefined;
  if (status === 401) return 'session';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 405 || status === 501) return 'unsupported';
  if (status === 0) return 'offline';
  return 'unavailable';
}

export function homeCanRetry(state: HomeLoadState): boolean {
  return state === 'offline' || state === 'invalid' || state === 'unavailable';
}

export function homeStatusNote(source: HomeSource, state: HomeLoadState, cached: boolean): string {
  const label = source === 'finance' ? '经营情况' : source === 'crm' ? '商务待办' : '协作待办';
  if (state === 'idle' || state === 'loading') return cached ? '正在更新，显示上次结果' : '正在读取' + label + '…';
  if (state === 'unsupported') return '当前工作台未提供' + label + '，请管理员核对云端版本及接口配置。';
  if (state === 'forbidden') return '当前账号没有查看' + label + '的权限。';
  if (state === 'session') return '登录已失效，请重新登录工作室。';
  if (state === 'disconnected') return '工作室尚未加入协作网络。';
  if (state === 'revoked') return '协作网络授权已失效，请在协作网络中重新连接。';
  if (state === 'offline') return '网络暂不可达' + (cached ? '，显示上次结果。' : '，联网后重试。');
  if (state === 'invalid') return label + '返回内容异常' + (cached ? '，显示上次结果。' : '，请重试。');
  if (state === 'unavailable') return '暂时无法读取' + label + (cached ? '，显示上次结果。' : '，请重试。');
  return '';
}

export class HomeTodo {
  id: string;
  category: string;
  title: string;
  detail: string;
  day: string;
  destination: string;
  target: string;
  constructor(id: string, category: string, title: string, detail: string, day: string, destination: string, target: string = '') {
    this.id = id;
    this.category = category;
    this.title = title;
    this.detail = detail;
    this.day = day;
    this.destination = destination;
    this.target = target;
  }
}

function nested(record: DataRecord, key: string): DataRecord {
  const value = record[key];
  return value && typeof value === 'object' && !Array.isArray(value) ? value as DataRecord : {};
}

// Keep the primary decisions aligned with OPC's lib/order-inbox.mjs.
export function collaborationReminder(order: DataRecord, code: string): string {
  const action = orderActions(order, code)[0];
  if (action === 'deliver' && text(order, 'status') === 'revision') return '修改交付';
  const labels: Record<string, string> = {
    'accept': '处理委托', 'acceptQuote': '确认报价', 'acceptChange': '确认变更', 'costApprove': '核对制作成本',
    'deliver': '提交成果', 'approve': '验收成果', 'pay': '登记付款', 'receipt': '核实到账'
  };
  return labels[action] || '';
}

function collaborationTodos(state: DataRecord, records: DataRecord[]): HomeTodo[] {
  const code = text(nested(state, 'me'), 'code');
  if (state['connected'] !== true || state['stale'] === true || state['revoked'] === true || !code) return [];
  const latest = new Map<string, DataRecord>();
  for (const order of recordArray(state, 'orders')) {
    const id = text(order, 'id');
    const previous = latest.get(id);
    if (id && (!previous || Number(text(order, 'version') || '0') >= Number(text(previous, 'version') || '0'))) latest.set(id, order);
  }
  const result: HomeTodo[] = [];
  for (const task of recordArray(state, 'financeTasks')) {
    const taskId = text(task, 'id');
    if (taskId && text(task, 'label')) {
      result.push(new HomeTodo('joint-finance-' + taskId, '协作', text(task, 'title') || '资金与收益',
        text(task, 'label'), '', 'jointFinance', taskId));
    }
  }
  for (const task of recordArray(state, 'partnershipTasks')) {
    const taskId = text(task, 'id');
    if (taskId && text(task, 'label')) {
      result.push(new HomeTodo('partnership-' + taskId, '协作', text(task, 'title') || '项目合伙',
        text(task, 'label'), '', 'partnership', taskId));
    }
  }
  for (const order of latest.values()) {
    const action = collaborationReminder(order, code);
    if (!action) continue;
    const id = text(order, 'id');
    const projectId = text(order, 'projectId');
    const project = records.find((record: DataRecord) => text(record, 'id') === projectId);
    const projectName = (project ? text(project, 'name') : '') || text(nested(order, 'projectView'), 'name');
    const title = text(order, 'title') || projectName || '未命名委托';
    const other = text(order, text(order, 'to') === code ? 'fromName' : 'toName');
    const day = ['approved', 'paid'].includes(text(order, 'status')) ? text(order, 'payDue') : text(order, 'due');
    const detail = [action, other, projectName === title ? '' : projectName].filter((value: string) => !!value).join(' · ');
    result.push(new HomeTodo(id, '协作', title, detail, day, 'order', id));
  }
  return result;
}

export function workspaceTodos(records: DataRecord[], crm: DataRecord, collaboration: DataRecord, finance: DataRecord): HomeTodo[] {
  const rows = collaborationTodos(collaboration, records);
  for (const lead of recordArray(crm, 'leads')) {
    if (text(lead, 'status') !== 'open') continue;
    const id = text(lead, 'id');
    const source = text(lead, 'source');
    rows.push(new HomeTodo(id, '商务', text(lead, 'title') || text(lead, 'person') || '未命名线索',
      source ? '跟进线索 · ' + source : '跟进线索', text(lead, 'followUpDate'), 'lead', id));
  }
  for (const row of recordArray(crm, 'opportunities')) {
    if (['won', 'lost'].includes(text(row, 'stage'))) continue;
    const id = text(row, 'id');
    const owner = text(row, 'owner');
    rows.push(new HomeTodo(id, '商务', text(row, 'title'), owner ? '跟进商机 · ' + owner : '跟进商机',
      text(row, 'followUpDate'), 'opportunity', id));
  }
  for (const plan of records.filter((record: DataRecord) => text(record, 'kind') === 'projectPlan')) {
    const projectId = text(plan, 'projectId');
    const project = records.find((record: DataRecord) => text(record, 'kind') === 'project' &&
      text(record, 'id') === projectId && projectBucket(record) === '进行中');
    if (!project) continue;
    for (const task of recordArray(plan, 'tasks')) {
      if (task['done'] === true || task['archived'] === true) continue;
      rows.push(new HomeTodo(projectId + '-' + text(task, 'id'), '项目', text(task, 'title'), text(project, 'name'),
        text(task, 'endDate') || text(task, 'startDate'), 'project', projectId));
    }
  }
  const seenTax = new Set<string>();
  for (const item of recordArray(finance, 'items')) {
    if (text(item, 'kind') === 'tax') {
      const eventId = text(item, 'target');
      const day = text(item, 'day');
      if (eventId && !seenTax.has(eventId) && validDate(day) && text(item, 'title') && item['done'] !== true) {
        seenTax.add(eventId);
        rows.push(new HomeTodo('tax:' + eventId, '税务', text(item, 'title'), text(item, 'detail'), day, 'tax', eventId));
      }
      continue;
    }
    rows.push(new HomeTodo(text(item, 'id'), '财务', text(item, 'title'), text(item, 'detail'), '',
      text(item, 'kind'), text(item, 'target')));
  }
  return rows.sort((a: HomeTodo, b: HomeTodo) =>
    Number(b.category === '协作') - Number(a.category === '协作') || (a.day || '9999').localeCompare(b.day || '9999'));
}
