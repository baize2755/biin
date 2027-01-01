export interface LeadHistory {
  company?: string;
  person?: string;
  contact?: string;
  materials?: LeadMaterial[];
  phase?: string;
  next?: string;
  createdAt?: string;
  summary?: string;
  id: string;
  date: string;
  note: string;
  actorName: string;
  followUpDate: string;
}

export interface LeadMaterial {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export interface LeadDraft {
  title: string;
  categoryId: string;
  company: string;
  person: string;
  contact: string;
  source: string;
  notes: string;
  followUpDate: string;
  expectedCents: number | null;
  materialIds?: string[];
}

export interface Lead extends LeadDraft {
  id: string;
  phase?: string;
  next?: string;
  timeline?: LeadHistory[];
  status: string;
  owner: string;
  opportunityId: string;
  history: LeadHistory[];
  materials: LeadMaterial[];
}

export interface LeadClient {
  id: string;
  name: string;
}

export interface LeadPerson {
  id: string;
  clientId: string;
  name: string;
  phone: string;
}

export interface LeadCategory {
  id: string;
  name: string;
}

export interface LeadOverview {
  categories: LeadCategory[];
  revision: number;
  canWrite: boolean;
  leads: Lead[];
  clients: LeadClient[];
  people: LeadPerson[];
}

export interface LeadConversion {
  id: string;
  title: string;
  categoryId: string;
  clientId: string;
  company: string;
  personId: string;
  createPerson: boolean;
  stage: string;
  followUpDate: string;
}

export interface LeadResult {
  id: string;
  revision: number;
}

export interface LeadCommandPacket {
  action: string;
  revision: number;
  id?: string;
  requestId?: string;
  title?: string;
  categoryId?: string;
  company?: string;
  person?: string;
  contact?: string;
  source?: string;
  notes?: string;
  followUpDate?: string;
  expectedCents?: number | null;
  materialIds?: string[];
  note?: string;
  phase?: string;
  next?: string;
  archived?: boolean;
  clientId?: string;
  personId?: string;
  createPerson?: boolean;
  stage?: string;
}

interface LeadClientReply extends LeadClient {
  ledgerMissing?: boolean;
}

interface LeadRelated {
  changes?: LeadHistory[];
  id: string;
  opportunityId?: string;
  actorName?: string;
  date?: string;
  title?: string;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
  status?: string;
  stage?: string;
  projectId?: string;
  version?: number;
}

interface LeadReceived extends Lead {
  changes?: LeadHistory[];
  createdAt?: string;
  updatedAt?: string;
}

interface LeadOverviewReply {
  categories?: LeadCategory[];
  ok?: boolean;
  revision?: number;
  permissions?: string[];
  leads?: LeadReceived[];
  opportunities?: LeadRelated[];
  activities?: LeadRelated[];
  quotes?: LeadRelated[];
  clients?: LeadClientReply[];
  people?: LeadPerson[];
}

interface LeadResultReply {
  ok?: boolean;
  id?: string;
  revision?: number;
}

export interface LeadSuggestionFields {
  title?: string;
  categoryId?: string;
  company?: string;
  person?: string;
  contact?: string;
  source?: string;
  notes?: string;
  expectedCents?: number | null;
}

export interface LeadFollow {
  note: string;
  next: string;
  phase: string;
  followUpDate: string;
}

export interface LeadTouchDetails {
  requestId: string;
  company?: string;
  person?: string;
  contact?: string;
  materialIds?: string[];
}

export interface LeadMatch {
  id: string;
  type: string;
  title: string;
  company: string;
  person: string;
  reason: string;
  phase?: string;
}

export interface LeadAdvice {
  reply?: string;
  nextSteps?: string[];
  execution?: string[];
}

export interface LeadRecognition {
  guide?: LeadAdvice;
  intakeVersion?: number;
  matches?: LeadMatch[];
  follow?: LeadFollow;
  draft?: LeadSuggestionFields;
  warnings?: string[];
  source?: string;
}

export const LEAD_MATERIAL_LIMIT = 8 * 1024 * 1024;
export const LEAD_BATCH_LIMIT = 24 * 1024 * 1024;
const LEAD_MATERIAL_TYPES: string[] = ['jpg', 'jpeg', 'png', 'webp', 'txt', 'md', 'csv', 'pdf', 'doc', 'docx', 'xlsx', 'pptx'];

export function leadMaterialFits(name: string, size: number): boolean {
  return Number.isSafeInteger(size) && size > 0 && size <= LEAD_MATERIAL_LIMIT &&
    LEAD_MATERIAL_TYPES.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
}

export function canAttachLeadMaterials(permissionKey: string): boolean {
  try {
    const grants = JSON.parse(permissionKey) as string[][];
    if (!Array.isArray(grants[0]) || !Array.isArray(grants[1]) || !grants[0].includes('admin')) return false;
    return ['accounts.manage', 'settings.manage', 'finance.read', 'procurement.approve', 'sales.read', 'sales.write']
      .every((right: string) => grants[1].includes(right));
  } catch (_) {
    return false;
  }
}

export function leadSuggestion(value: LeadSuggestionFields | undefined): LeadSuggestionFields {
  const budget = value?.expectedCents;
  return {
    title: stringField(value?.title).slice(0, 160),
    company: stringField(value?.company).slice(0, 160),
    person: stringField(value?.person).slice(0, 140),
    contact: stringField(value?.contact).slice(0, 140),
    source: stringField(value?.source).slice(0, 50),
    categoryId: stringField(value?.categoryId).slice(0, 100),
    notes: stringField(value?.notes).slice(0, 2000),
    expectedCents: typeof budget === 'number' && Number.isSafeInteger(budget) &&
      budget >= 0 && budget <= 1000000000000 ? budget : null
  };
}

export function leadFollow(value: LeadFollow | undefined): LeadFollow {
  const date = stringField(value?.followUpDate);
  const phase = stringField(value?.phase);
  const instant = new Date(date + 'T00:00:00Z');
  return {
    note: stringField(value?.note).trim().slice(0, 2200),
    next: stringField(value?.next).trim().slice(0, 120),
    phase: ['brief', 'proposal', 'submitted', 'waiting', 'paused'].includes(phase) ? phase : '',
    followUpDate: /^20\d\d-\d\d-\d\d$/.test(date) && Number.isFinite(instant.getTime()) &&
      instant.toISOString().slice(0, 10) === date ? date : ''
  };
}

export function leadChoices(data: LeadRecognition, rows: Lead[], clients: LeadClient[]): LeadMatch[] {
  const result: LeadMatch[] = [];
  if (data.intakeVersion !== 2 || !Array.isArray(data.matches)) return result;
  for (const match of data.matches) {
    if (!match || result.length >= 5 || !stringField(match.id) ||
      result.some((previous: LeadMatch) => previous.id === match.id && previous.type === match.type)) continue;
    if (match.type === 'lead') {
      const row = rows.find((entry: Lead) => entry.id === match.id);
      if (row && row.status === 'open' && row.phase !== 'won' && row.phase !== 'lost') {
        result.push({ id: row.id, type: 'lead', title: row.title, company: row.company, person: row.person,
          phase: row.phase, reason: stringField(match.reason).slice(0, 120) });
      }
    } else if (match.type === 'client') {
      const client = clients.find((entry: LeadClient) => entry.id === match.id);
      if (client) result.push({ id: client.id, type: 'client', title: client.name, company: client.name,
        person: stringField(match.person).slice(0, 140), reason: stringField(match.reason).slice(0, 120) });
    }
  }
  return result;
}

export function leadIncomingText(existing: string, addition: string): string {
  const merged = [existing.trimEnd(), addition.trim()].filter((s: string) => !!s).join('\n');
  if (merged.length > 16000) throw new Error('聊天文字合计最多 16000 字，请分次添加。');
  return merged;
}

function stringField(value: string | undefined): string {
  return typeof value === 'string' ? value : '';
}

function validRevision(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function leadDate(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

export function leadBudgetCents(input: string): number | null {
  const amount = input.trim();
  if (!amount) return null;
  const parts = /^(\d{1,11})(?:\.(\d{1,2}))?$/.exec(amount);
  if (!parts) throw new Error('预估金额须为正数或零，最多保留两位小数。');
  const cents = Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0'));
  if (cents > 1000000000000) throw new Error('预估金额超出工作台允许范围。');
  return cents;
}

function leadTimeline(row: LeadReceived, opportunity: LeadRelated | undefined, activities: LeadRelated[],
  offers: LeadRelated[]): LeadHistory[] {
  const events: Map<string, LeadHistory> = new Map<string, LeadHistory>();
  const entry: LeadHistory = { id: row.id, date: row.createdAt || '', note: row.title,
    actorName: row.owner || '', followUpDate: '', summary: '登记线索' };
  events.set(row.id, entry);
  if (Array.isArray(row.history)) {
    for (const touch of row.history) {
      if (touch && touch.id) events.set(touch.id, touch);
    }
  }
  for (const edit of (row.changes || []).concat(opportunity?.changes || [])) {
    if (edit && edit.id) events.set(edit.id, edit);
  }
  if (opportunity) {
    const converted: LeadHistory = { id: opportunity.id, date: opportunity.updatedAt || row.updatedAt || '',
      note: opportunity.title || row.title, actorName: '', followUpDate: '',
      summary: opportunity.projectId ? '已赢单立项' : opportunity.stage === 'lost' ? '未中选' : '跟进商机' };
    events.set(opportunity.id, converted);
    for (const touch of activities) {
      if (touch.opportunityId === opportunity.id && !events.has(touch.id)) {
        const action: LeadHistory = { id: touch.id, date: touch.createdAt || touch.date || '', note: touch.note || '',
          actorName: touch.actorName || row.owner || '', followUpDate: '', summary: '商机跟进' };
        events.set(touch.id, action);
      }
    }
    for (const offer of offers) {
      if (offer.opportunityId === opportunity.id) {
        const quote: LeadHistory = { id: offer.id, date: offer.updatedAt || '', note: offer.title || row.title,
          actorName: '', followUpDate: '', summary: '报价 V' + String(offer.version || 1) + ' · ' +
          (offer.status === 'approved' ? '已批准' : offer.status === 'submitted' ? '待审批' : '草稿') };
        events.set(offer.id, quote);
      }
    }
  }
  return Array.from(events.values()).sort((a: LeadHistory, b: LeadHistory): number =>
    (b.createdAt || b.date || '').localeCompare(a.createdAt || a.date || ''));
}

export function readLeadOverview(body: string): LeadOverview {
  let reply: LeadOverviewReply;
  try { reply = JSON.parse(body) as LeadOverviewReply; }
  catch (_) { throw new Error('无法读取线索，请核对工作台服务版本。'); }
  const revision = reply?.revision ?? -1;
  if (!reply || reply.ok !== true || !validRevision(revision) ||
      !Array.isArray(reply.leads) || !Array.isArray(reply.clients) || !Array.isArray(reply.people)) {
    throw new Error('无法读取线索，请核对工作台服务版本。');
  }
  const leads: Lead[] = [];
  for (const row of reply.leads) {
    if (!row || !row.id || !row.title || !['open', 'converted', 'archived'].includes(row.status)) continue;
    const opportunity = row.opportunityId && Array.isArray(reply.opportunities) ?
      reply.opportunities.find((o: LeadRelated): boolean => !!o && o.id === row.opportunityId) : undefined;
    const resolved = opportunity?.stage === 'won' || opportunity?.stage === 'lost' ? opportunity.stage : 'converted';
    leads.push({
      phase: row.status === 'converted' ? resolved : row.status === 'archived' ? 'archived' : stringField(row.phase) || 'brief',
      next: stringField(row.next),
      timeline: leadTimeline(row, opportunity, Array.isArray(reply.activities) ? reply.activities : [],
        Array.isArray(reply.quotes) ? reply.quotes : []),
      id: row.id, title: row.title, status: row.status, categoryId: stringField(row.categoryId),
      company: stringField(row.company), person: stringField(row.person), contact: stringField(row.contact),
      source: stringField(row.source), notes: stringField(row.notes), owner: stringField(row.owner),
      followUpDate: stringField(row.followUpDate), opportunityId: stringField(row.opportunityId),
      expectedCents: typeof row.expectedCents === 'number' && Number.isSafeInteger(row.expectedCents) ? row.expectedCents : null,
      history: Array.isArray(row.history) ? row.history : [], materials: Array.isArray(row.materials) ? row.materials : []
    });
  }
  const clients = reply.clients.filter(row => !!row && !row.ledgerMissing && !!row.id && !!row.name)
    .map((row): LeadClient => ({ id: row.id, name: row.name }));
  const people = reply.people.filter(row => !!row && !!row.id && !!row.clientId && !!row.name)
    .map((row): LeadPerson => ({ id: row.id, clientId: row.clientId, name: row.name, phone: stringField(row.phone) }));
  const categories: LeadCategory[] = Array.isArray(reply.categories) ? reply.categories.filter((row: LeadCategory): boolean =>
    !!row && !!stringField(row.id) && !!stringField(row.name)) : [];
  return { revision, categories, canWrite: Array.isArray(reply.permissions) && reply.permissions.includes('sales.write'), leads, clients, people };
}

export function readLeadResult(body: string): LeadResult {
  let reply: LeadResultReply;
  try { reply = JSON.parse(body) as LeadResultReply; }
  catch (_) { throw new Error('尚未确认线索操作结果，请刷新后核对。'); }
  const revision = reply?.revision ?? -1;
  if (!reply || reply.ok !== true || typeof reply.id !== 'string' || !reply.id || !validRevision(revision)) {
    throw new Error('尚未确认线索操作结果，请刷新后核对。');
  }
  return { id: reply.id, revision };
}
