import { DataRecord } from './LedgerCore';
import { chinaToday } from './ProjectDisplay';
import { dailyBrief } from './Today';
import { workspaceCalendarData } from './WorkspaceCalendar';

interface ViewSlot {
  key: string;
  ticket: number;
  savedAt: number;
  json: string;
}

interface StoredView {
  key: string;
  savedAt: number;
  value: DataRecord;
}

interface ViewArchive {
  version: number;
  scope: string;
  entries: StoredView[];
}

const ACTIVE_MS: number = 15 * 60 * 1000;
const RETAIN_MS: number = 72 * 60 * 60 * 1000;
const MAX_CHARS: number = 384 * 1024;
const MAX_VIEWS: number = 12;
const EVENT_FIELDS: string[] = ['id', 'title', 'kind', 'ref', 'projectId', 'projectName', 'partner',
  'phase', 'start', 'end', 'fromTime', 'toTime', 'busy', 'reserve', 'done', 'pending'];
const METRICS: string[] = ['receivable', 'revenue', 'grossProfit', 'bank', 'customerReceived', 'supplierPaid'];
const TASK_FIELDS: string[] = ['id', 'title', 'phase', 'startDate', 'endDate', 'location', 'done', 'archived'];

function validAge(savedAt: number, now: number, limit: number): boolean {
  return Number.isSafeInteger(savedAt) && savedAt > 0 && now >= savedAt && now - savedAt < limit;
}

// Keep only the primitive fields used to draw the read-only schedule. A response
// may also contain collaborator lists, attachments, edit flags and sharing links.
function displayRows(rows: DataRecord[], fields: string[]): DataRecord[] {
  const result: DataRecord[] = [];
  for (const row of rows) {
    if (!row || typeof row['id'] !== 'string' || !row['id'] || typeof row['title'] !== 'string' || !row['title']) {
      continue;
    }
    const item: DataRecord = {};
    for (const field of fields) {
      const value = row[field];
      if (typeof value === 'string' || typeof value === 'boolean') {
        item[field] = value;
      }
    }
    result.push(item);
  }
  return result;
}

// Project on both write and restore. No raw server response or grant is trusted.
// taxEpoch is a process-local invalidation counter, not a durable revision.
function projection(key: string, value: DataRecord, now: number, epoch?: number): DataRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  if (/^schedule:[a-zA-Z0-9_-]{1,160}$/.test(key) && Array.isArray(value['tasks'])) {
    const tasks = displayRows(value['tasks'] as DataRecord[], TASK_FIELDS);
    const result: DataRecord = { 'tasks':tasks };
    return result;
  }
  if (/^finance:20\d{2}-(0[1-9]|1[0-2])$/.test(key) && key.slice(8) === value['month']) {
    // Never resurrect completed tax reminders or stale calls to action.
    const source = value['metrics'] as DataRecord;
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      return undefined;
    }
    const metrics: DataRecord = {};
    for (const field of METRICS) {
      const amount = source[field];
      if (amount === undefined && (field === 'customerReceived' || field === 'supplierPaid')) {
        continue;
      }
      if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) {
        return undefined;
      }
      metrics[field] = amount;
    }
    const items: DataRecord[] = [];
    const result: DataRecord = { 'month':key.slice(8), 'metrics':metrics, 'items':items };
    return result;
  }
  const taxEpoch = epoch === undefined ? value['taxEpoch'] : epoch;
  if (typeof taxEpoch !== 'number' || !Number.isSafeInteger(taxEpoch) || taxEpoch < 0) {
    return undefined;
  }
  if (key === 'calendar') {
    const data = workspaceCalendarData(value);
    const result: DataRecord = { 'events':displayRows(data.events, EVENT_FIELDS), 'personalVersion':data.personalVersion,
      'warning':data.warning, 'taxEpoch':taxEpoch };
    return result;
  }
  if (key === 'brief' && value['date'] === chinaToday(now)) {
    const brief = dailyBrief(value, chinaToday(now));
    const result: DataRecord = { 'date':brief.date, 'greeting':brief.greeting, 'summary':brief.summary,
      'ai':brief.ai, 'canAsk':false, 'taxEpoch':taxEpoch };
    return result;
  }
  const count = value['count'];
  if (key === 'taxSummary' && value['day'] === chinaToday(now) && typeof count === 'number' &&
    Number.isSafeInteger(count) && count >= 0 && typeof value['label'] === 'string' && typeof value['urgent'] === 'boolean') {
    const result: DataRecord = { 'day':value['day'], 'count':count, 'urgent':value['urgent'], 'label':value['label'], 'taxEpoch':taxEpoch };
    return result;
  }
  return undefined;
}

function priority(key: string): number {
  if (key === 'calendar') {
    return 0;
  }
  return key.startsWith('schedule:') ? 2 : 1;
}

export class SessionViews {
  private scope: string = '';
  private serial: number = 0;
  private slots: ViewSlot[] = [];
  private retained: StoredView[] = [];
  private onSave: ((json: string) => void) | undefined = undefined;

  reset(scope: string): void {
    this.scope = scope;
    this.slots = [];
    this.retained = [];
    this.onSave = undefined;
  }

  // AppController attaches the encrypted store only after confirming the
  // current account and its offline grant. Session-only callers never persist.
  attach(scope: string, raw: string, onSave: (json: string) => void, taxEpoch: number = 0): void {
    if (!scope || scope !== this.scope || this.onSave || this.slots.length > 0) {
      return;
    }
    this.onSave = onSave;
    if (!raw || raw.length > MAX_CHARS) {
      return;
    }
    const now = Date.now();
    try {
      const archive = JSON.parse(raw) as ViewArchive;
      if (!archive || archive.scope !== scope || archive.version !== 1 ||
        !Array.isArray(archive.entries) || archive.entries.length > MAX_VIEWS) {
        return;
      }
      for (const row of archive.entries) {
        if (!row || typeof row.key !== 'string' || !validAge(row.savedAt, now, RETAIN_MS) ||
          this.retained.some((item: StoredView) => item.key === row.key)) {
          continue;
        }
        try {
          const safe = projection(row.key, row.value, now, taxEpoch);
          if (safe) {
            const restored: StoredView = { key:row.key, savedAt:row.savedAt, value:safe };
            this.retained.push(restored);
          }
        } catch (_) {
          // One outdated projection cannot block login or unrelated views.
        }
      }
    } catch (_) {
      this.retained = [];
    }
  }

  private persist(now: number): void {
    const onSave = this.onSave;
    if (!onSave) {
      return;
    }
    const archive: ViewArchive = { version:1, scope:this.scope, entries:[] };
    let size = JSON.stringify(archive).length;
    this.retained.sort((a: StoredView, b: StoredView) => priority(a.key) - priority(b.key) || b.savedAt - a.savedAt);
    for (const row of this.retained) {
      if (!validAge(row.savedAt, now, RETAIN_MS) || archive.entries.length >= MAX_VIEWS) {
        continue;
      }
      const chars = JSON.stringify(row).length + (archive.entries.length ? 1 : 0);
      if (size + chars <= MAX_CHARS) {
        archive.entries.push(row);
        size += chars;
      }
    }
    this.retained = archive.entries;
    if (size <= MAX_CHARS) {
      try {
        onSave(JSON.stringify(archive));
      } catch (_) {
        // The optional cache cannot turn a successful live refresh into an error.
      }
    }
  }

  read(scope: string, key: string, now: number = Date.now()): DataRecord | undefined {
    if (!scope || scope !== this.scope) {
      return undefined;
    }
    const slot = this.slots.find((row: ViewSlot) => row.key === key);
    if (slot && slot.json) {
      if (validAge(slot.savedAt, now, ACTIVE_MS)) {
        return JSON.parse(slot.json) as DataRecord;
      }
      slot.json = '';
    }
    const saved = this.retained.find((row: StoredView) => row.key === key);
    if (!saved) {
      return undefined;
    }
    if (!validAge(saved.savedAt, now, RETAIN_MS) || (key === 'brief' && saved.value['date'] !== chinaToday(now)) ||
      (key === 'taxSummary' && saved.value['day'] !== chinaToday(now))) {
      this.retained = this.retained.filter((row: StoredView) => row.key !== key);
      this.persist(now);
      return undefined;
    }
    return JSON.parse(JSON.stringify(saved.value)) as DataRecord;
  }

  begin(scope: string, key: string): number {
    if (!scope || scope !== this.scope) {
      return 0;
    }
    const at = this.slots.findIndex((row: ViewSlot) => row.key === key);
    const slot: ViewSlot = at >= 0 ? this.slots.splice(at, 1)[0] : { key:key, ticket:0, savedAt:0, json:'' };
    slot.ticket = ++this.serial;
    this.slots.push(slot);
    if (this.slots.length > MAX_VIEWS) {
      this.slots.shift();
    }
    return slot.ticket;
  }

  current(scope: string, key: string, ticket: number): boolean {
    return !!scope && scope === this.scope &&
      this.slots.some((row: ViewSlot) => row.key === key && row.ticket === ticket);
  }

  save(scope: string, key: string, ticket: number, value: DataRecord, now: number = Date.now()): void {
    if (!scope || scope !== this.scope) {
      return;
    }
    const slot = this.slots.find((row: ViewSlot) => row.key === key && row.ticket === ticket);
    if (!slot) {
      return;
    }
    const json = JSON.stringify(value);
    const maxChars = key === 'calendar' ? 1024 * 1024 : 256 * 1024;
    slot.json = json.length <= maxChars ? json : '';
    slot.savedAt = now;
    if (!this.onSave) {
      return;
    }
    this.retained = this.retained.filter((row: StoredView) => row.key !== key);
    if (slot.json) {
      try {
        const safe = projection(key, value, now);
        if (safe) {
          const row: StoredView = { key:key, savedAt:now, value:safe };
          this.retained.push(row);
        }
      } catch (_) {
        // A malformed replacement invalidates any older copy of this key.
      }
    }
    this.persist(now);
  }

  forget(scope: string, key: string): void {
    if (scope && scope === this.scope) {
      this.slots = this.slots.filter((row: ViewSlot) => row.key !== key);
      this.retained = this.retained.filter((row: StoredView) => row.key !== key);
      this.persist(Date.now());
    }
  }
}
