import { DataRecord } from './LedgerCore';

interface ViewSlot {
  key: string;
  ticket: number;
  savedAt: number;
  json: string;
}

// Only successfully decoded, read-only views live here. Never write to disk,
// never retain the client/cookie, and never use this as a source for writes.
export class SessionViews {
  private scope: string = '';
  private serial: number = 0;
  private slots: ViewSlot[] = [];

  reset(scope: string): void {
    this.scope = scope;
    this.slots = [];
  }

  read(scope: string, key: string, now: number = Date.now()): DataRecord | undefined {
    if (!scope || scope !== this.scope) return undefined;
    const slot = this.slots.find((row: ViewSlot) => row.key === key);
    if (!slot || !slot.json) return undefined;
    if (now < slot.savedAt || now - slot.savedAt >= 15 * 60 * 1000) {
      slot.json = '';
      return undefined;
    }
    return JSON.parse(slot.json) as DataRecord;
  }

  begin(scope: string, key: string): number {
    if (!scope || scope !== this.scope) return 0;
    const at = this.slots.findIndex((row: ViewSlot) => row.key === key);
    const slot: ViewSlot = at >= 0 ? this.slots.splice(at, 1)[0] : { key:key, ticket:0, savedAt:0, json:'' };
    slot.ticket = ++this.serial;
    this.slots.push(slot);
    if (this.slots.length > 12) this.slots.shift();
    return slot.ticket;
  }

  current(scope: string, key: string, ticket: number): boolean {
    return !!scope && scope === this.scope &&
      this.slots.some((row: ViewSlot) => row.key === key && row.ticket === ticket);
  }

  save(scope: string, key: string, ticket: number, value: DataRecord, now: number = Date.now()): void {
    if (!scope || scope !== this.scope) return;
    const slot = this.slots.find((row: ViewSlot) => row.key === key && row.ticket === ticket);
    if (!slot) return;
    // Cap retained memory even if one server sends an unusually large calendar.
    const json = JSON.stringify(value);
    const maxChars = key === 'calendar' ? 1024 * 1024 : 256 * 1024;
    slot.json = json.length <= maxChars ? json : '';
    slot.savedAt = now;
  }

  forget(scope: string, key: string): void {
    if (scope && scope === this.scope) this.slots = this.slots.filter((row: ViewSlot) => row.key !== key);
  }
}
