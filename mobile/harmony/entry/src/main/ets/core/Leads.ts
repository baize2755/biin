export interface LeadHistory {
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

export interface LeadOverview {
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
  archived?: boolean;
  clientId?: string;
  personId?: string;
  createPerson?: boolean;
  stage?: string;
}

interface LeadClientReply extends LeadClient {
  ledgerMissing?: boolean;
}

interface LeadOverviewReply {
  ok?: boolean;
  revision?: number;
  permissions?: string[];
  leads?: Lead[];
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

export interface LeadRecognition {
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
    leads.push({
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
  return { revision, canWrite: Array.isArray(reply.permissions) && reply.permissions.includes('sales.write'), leads, clients, people };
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
