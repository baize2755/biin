import { DataRecord, LedgerError, text } from './LedgerCore';
import { CalendarWeek, calendarWeeks, scheduleDayLabel, shiftMonth, validDisplayDay, WEEKDAYS } from './ProjectDisplay';

export interface WorkspaceCalendarData {
  events: DataRecord[];
  personalVersion: number;
  warning: string;
}

export interface PersonalScheduleForm {
  id: string;
  title: string;
  start: string;
  end: string;
  fromTime: string;
  toTime: string;
  note: string;
  busy: boolean;
  done: boolean;
}

const calendarKinds: Record<string, string> = {
  'task':'项目', 'order':'委托', 'personal':'个人', 'follow':'跟进', 'milestone':'节点', 'tax':'税务'
};

const phaseNames: Record<string, string> = {
  'creative':'创意脚本', 'preproduction':'前期筹备', 'shoot':'拍摄',
  'edit':'剪辑', 'finish':'后期制作', 'delivery':'交付', 'custom':'其他制作'
};

export const WORKSPACE_CALENDAR_KINDS: string[] = ['', 'task', 'order', 'personal', 'follow', 'milestone', 'tax'];

export function workspaceCalendarData(value: DataRecord): WorkspaceCalendarData {
  const events = value['events'];
  const version = value['personalVersion'];
  if (!Array.isArray(events) || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
    throw new LedgerError('工作台返回了无法识别的日历数据。', 422);
  }
  const seenTax = new Set<string>();
  const rows = (events as DataRecord[]).filter((event: DataRecord): boolean => {
    if (!event || !text(event, 'id') || !text(event, 'title') || !text(event, 'kind') ||
        !WORKSPACE_CALENDAR_KINDS.includes(text(event, 'kind'))) {
      return false;
    }
    if (text(event, 'kind') === 'tax') {
      const ref = text(event, 'ref');
      if (!ref || seenTax.has(ref)) {
        return false;
      }
      seenTax.add(ref);
    }
    return true;
  });
  return { events: rows, personalVersion: version, warning: text(value, 'warning') };
}

export function workspaceCalendarKind(key: string): string {
  return calendarKinds[key] || '全部';
}

export function workspaceCalendarSource(event: DataRecord): string {
  const kind = text(event, 'kind');
  const source = kind === 'task' ? phaseNames[text(event, 'phase')] : '';
  return source || workspaceCalendarKind(kind);
}

export function workspaceCalendarDay(date: string, offset: number): string {
  const value = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(value.getTime())) return '';
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

export function workspaceCalendarWeek(date: string): string[] {
  if (!validDisplayDay(date)) return [];
  const weekday = (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const week: string[] = [];
  for (let index = 0; index < 7; index += 1) {
    week.push(workspaceCalendarDay(date, index - weekday));
  }
  return week;
}

export function workspaceCalendarMove(date: string, mode: string, offset: number): string {
  if (mode === 'week') {
    const day = workspaceCalendarDay(date, offset * 7);
    return validDisplayDay(day) ? day : date;
  }
  if (!validDisplayDay(date)) return date;
  const before = date.slice(0, 7);
  const month = shiftMonth(before, offset);
  if (month === before) return date;
  const last = new Date(month + '-01T00:00:00Z');
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const day = Math.min(last.getUTCDate(), Number(date.slice(8)));
  return month + '-' + String(day).padStart(2, '0');
}

export function workspaceCalendarWeekday(date: string): string {
  const index = (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return '周' + WEEKDAYS[index];
}

export function workspaceCalendarMonth(date: string): CalendarWeek[] {
  return calendarWeeks([], date.slice(0, 7));
}

export function workspaceCalendarEvents(events: DataRecord[], date: string, end: string = date): DataRecord[] {
  return events.filter((event: DataRecord) => {
    const start = text(event, 'start');
    const last = text(event, 'end') || start;
    return validDisplayDay(start) && validDisplayDay(last) && start <= last && start <= end && last >= date;
  });
}

export function workspaceCalendarRange(event: DataRecord): string {
  const start = text(event, 'start');
  const end = text(event, 'end');
  const fromTime = text(event, 'fromTime');
  const toTime = text(event, 'toTime');
  if (!validDisplayDay(start)) return '日期待定';
  if (validDisplayDay(end) && start < end) {
    const showYear = start.slice(0, 4) !== end.slice(0, 4);
    return scheduleDayLabel(start, showYear) + ' — ' + scheduleDayLabel(end, showYear);
  }
  return scheduleDayLabel(start) + (fromTime && toTime ? ' · ' + fromTime + '–' + toTime : ' · 全天');
}

export function workspaceCalendarConflict(events: DataRecord[]): boolean {
  const busy = events.filter((event: DataRecord) => event['busy'] === true);
  for (let left = 0; left < busy.length; left += 1) {
    const a = busy[left];
    for (let right = left + 1; right < busy.length; right += 1) {
      const b = busy[right];
      const aStart = text(a, 'start');
      const bStart = text(b, 'start');
      const aFrom = text(a, 'fromTime');
      const bFrom = text(b, 'fromTime');
      if (aFrom && bFrom && aStart === text(a, 'end') && bStart === text(b, 'end')) {
        if (aFrom < text(b, 'toTime') && bFrom < text(a, 'toTime')) return true;
      } else return true;
    }
  }
  return false;
}

export function personalScheduleForm(day: string, event: DataRecord = {}): PersonalScheduleForm {
  return {
    id: text(event, 'ref'), title: text(event, 'title'), start: text(event, 'start') || day,
    end: text(event, 'end') || day, fromTime: text(event, 'fromTime'), toTime: text(event, 'toTime'),
    note: text(event, 'note'), busy: event['reserve'] !== false, done: event['done'] === true
  };
}

export function personalScheduleCommand(draft: PersonalScheduleForm, version: number, remove: boolean = false): DataRecord {
  if (!Number.isSafeInteger(version) || version < 0) throw new LedgerError('请刷新日历后再编辑日程。', 409);
  if (remove) {
    if (!draft.id) throw new LedgerError('请选择要移除的个人日程。', 400);
    return { 'id':draft.id, 'remove':true, 'personalVersion':version };
  }
  const title = draft.title.trim();
  if (!title || draft.title.length > 96 || draft.note.length > 360 ||
      /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(draft.title + draft.note)) {
    throw new LedgerError('请填写日程标题（最多 96 字），备注最多 360 字。', 400);
  }
  if (!validDisplayDay(draft.start) || !validDisplayDay(draft.end) || draft.end < draft.start) {
    throw new LedgerError('结束日期不得早于开始日期，支持 2000 至 2099 年。', 400);
  }
  const fromTime = draft.fromTime.trim();
  const toTime = draft.toTime.trim();
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if ((fromTime || toTime) && (!clock.test(fromTime) || !clock.test(toTime) || draft.start !== draft.end || toTime <= fromTime)) {
    throw new LedgerError('请填写同一天的起止时刻，跨天请清空时刻。', 400);
  }
  return {
    'id':draft.id, 'title':title, 'start':draft.start, 'end':draft.end, 'fromTime':fromTime,
    'toTime':toTime, 'note':draft.note.trim(), 'busy':draft.busy, 'done':draft.done, 'personalVersion':version
  };
}
