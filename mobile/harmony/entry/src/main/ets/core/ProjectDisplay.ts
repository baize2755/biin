// Shared display calculations for the API26 app and the cloud workbench.
export type DisplayRecord = Record<string, Object>;

export interface CalendarDay {
  date: string;
  number: number;
  inMonth: boolean;
  tasks: DisplayRecord[];
}
export interface CalendarWeek {
  key: string;
  days: CalendarDay[];
}
export interface QuoteGroup {
  key: string;
  title: string;
  sheet: string;
  amountCents: number;
  unknown: number;
  items: DisplayRecord[];
  matches: DisplayRecord[];
}

export const WEEKDAYS: string[] = ['一','二','三','四','五','六','日'];

function label(row: DisplayRecord, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function validDisplayDay(day: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function chinaToday(timestamp: number = Date.now()): string {
  return new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10);
}

export function scheduleStart(task: DisplayRecord): string {
  const start = label(task, 'startDate');
  const end = label(task, 'endDate');
  return validDisplayDay(start) ? start : validDisplayDay(end) ? end : '';
}

export function scheduleEnd(task: DisplayRecord): string {
  const end = label(task, 'endDate');
  const start = scheduleStart(task);
  return validDisplayDay(end) && end >= start ? end : start;
}

export function datedTasks(tasks: DisplayRecord[]): DisplayRecord[] {
  return tasks.filter((task: DisplayRecord) => task['archived'] !== true && !!scheduleStart(task))
    .sort((a: DisplayRecord,b: DisplayRecord) => scheduleStart(a).localeCompare(scheduleStart(b)));
}

export function tasksOnDay(tasks: DisplayRecord[], day: string): DisplayRecord[] {
  return tasks.filter((task: DisplayRecord) => task['archived'] !== true &&
    !!scheduleStart(task) && scheduleStart(task) <= day && scheduleEnd(task) >= day)
    .sort((a: DisplayRecord, b: DisplayRecord) => Number(isKeyMilestone(b)) - Number(isKeyMilestone(a)));
}

export function initialScheduleMonth(tasks: DisplayRecord[], today: string = chinaToday()): string {
  if (tasksOnDay(tasks, today).length) return today.slice(0, 7);
  const dated = datedTasks(tasks);
  const next = dated.find((task: DisplayRecord) => scheduleStart(task) >= today);
  if (next) return scheduleStart(next).slice(0, 7);
  const past = dated.map((task: DisplayRecord) => scheduleEnd(task)).sort();
  return (past.length ? past[past.length - 1] : today).slice(0, 7);
}

export function monthLabel(month: string): string {
  return month.slice(0, 4) + '年' + Number(month.slice(5, 7)) + '月';
}

export function shiftMonth(month: string, offset: number): string {
  if (!validDisplayDay(month + '-01')) return month;
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  const day = date.toISOString().slice(0, 10);
  return validDisplayDay(day) ? day.slice(0, 7) : month;
}

export function monthSelection(tasks: DisplayRecord[], month: string, today: string = chinaToday()): string {
  if (today.slice(0, 7) === month) {
    if (tasksOnDay(tasks, today).length) return today;
    const next = datedTasks(tasks).find((task: DisplayRecord) => scheduleStart(task) >= today &&
      scheduleStart(task).slice(0, 7) === month);
    if (next) return scheduleStart(next);
  }
  const start = month + '-01';
  const match = datedTasks(tasks).find((task: DisplayRecord) => scheduleStart(task).slice(0, 7) <= month && scheduleEnd(task) >= start);
  return match && scheduleStart(match) > start ? scheduleStart(match) : start;
}

export function calendarWeeks(tasks: DisplayRecord[], month: string): CalendarWeek[] {
  const first = month + '-01';
  if (!validDisplayDay(first)) return [];
  const start = new Date(first + 'T00:00:00Z');
  const weekdayOffset = (start.getUTCDay() + 6) % 7;
  const last = new Date(start.getTime());
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const weekCount = Math.ceil((weekdayOffset + last.getUTCDate()) / 7);
  const visible = datedTasks(tasks).filter((task: DisplayRecord) => scheduleStart(task).slice(0, 7) <= month &&
    scheduleEnd(task).slice(0, 7) >= month);
  start.setUTCDate(start.getUTCDate() - weekdayOffset);
  const weeks: CalendarWeek[] = [];
  for (let index = 0; index < weekCount; index++) {
    const week: CalendarWeek = {key:start.toISOString().slice(0, 10), days:[]};
    for (let column = 0; column < 7; column++) {
      const date = start.toISOString().slice(0, 10);
      const inMonth = date.slice(0, 7) === month;
      const cell: CalendarDay = {date, number:start.getUTCDate(), inMonth, tasks:inMonth ? tasksOnDay(visible, date) : []};
      week.days.push(cell);
      start.setUTCDate(start.getUTCDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

export function scheduleDayLabel(date: string, year: boolean = false): string {
  if (!validDisplayDay(date)) return '日期待定';
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  return (year ? date.slice(0, 4) + '年' : '') + Number(date.slice(5, 7)) + '月' + Number(date.slice(8, 10)) +
    '日 周' + WEEKDAYS[(weekday + 6) % 7];
}

export function scheduleRange(task: DisplayRecord): string {
  const start = scheduleStart(task);
  const end = scheduleEnd(task);
  if (!start || start === end) return scheduleDayLabel(start);
  const crossYear = start.slice(0, 4) !== end.slice(0, 4);
  return scheduleDayLabel(start, crossYear) + ' — ' + scheduleDayLabel(end, crossYear);
}

export function scheduleTone(task: DisplayRecord): string {
  const phase = label(task, 'phase');
  const title = label(task, 'title');
  if (phase === 'shoot' || /开拍|开机|杀青/.test(title)) return 'shoot';
  if (phase === 'delivery' || /交片|交付|验收|\bFA\b/i.test(title)) return 'delivery';
  if (phase === 'preproduction' || /\bPPM\b/i.test(title)) return 'preparation';
  if (phase === 'edit' || phase === 'finish' || /定剪|锁画|锁剪/.test(title)) return 'post';
  return 'other';
}

export function isKeyMilestone(task: DisplayRecord): boolean {
  const tone = scheduleTone(task);
  return tone === 'shoot' || tone === 'delivery' || /定剪|锁画|锁剪|\bPPM\b/i.test(label(task, 'title'));
}

export function displayedExpenseCents(row: DisplayRecord): number | null {
  if (Object.keys(row).includes('amount')) {
    const input = row['amount'];
    if (input === null || input === undefined || !/^\d+(?:\.\d{1,2})?$/.test(String(input))) return null;
    const cents = Math.round(Number(input) * 100);
    return Number.isSafeInteger(cents) && cents <= 1000000000000 ? cents : null;
  }
  const cents = row['amountCents'];
  return typeof cents === 'number' && Number.isSafeInteger(cents) ? cents : null;
}

export function quoteGroups(rows: DisplayRecord[], query: string = ''): QuoteGroup[] {
  const groups = new Map<string,QuoteGroup>();
  const needle = query.trim().toLowerCase();
  for (const row of rows) {
    const category = label(row, 'category') || '未分类';
    const match = category.match(/^([A-Z])\s*[.．、/／)]\s*(.+)$/i);
    const code = match ? match[1].toUpperCase() : label(row, 'categoryCode');
    const name = match ? match[2] : category;
    const chinese = name.match(/([\u3400-\u9fff][\u3400-\u9fff\d、及与（）() /／-]*)$/);
    const title = (code ? code + '. ' : '') + (chinese ? chinese[1].trim() : name);
    const sheet = label(row, 'sheet');
    const key = sheet + '|' + title;
    let group = groups.get(key);
    if (!group) {
      group = {key, title, sheet, amountCents:0, unknown:0, items:[], matches:[]};
      groups.set(key, group);
    }
    const cents = displayedExpenseCents(row);
    if (cents === null) group.unknown++;
    else group.amountCents += cents;
    group.items.push(row);
    const haystack = [title, sheet, label(row, 'name'), label(row, 'note')].join(' ').toLowerCase();
    if (!needle || haystack.includes(needle)) group.matches.push(row);
  }
  return Array.from(groups.values()).filter((group: QuoteGroup) => group.matches.length > 0);
}

export function expenseSpec(row: DisplayRecord): string {
  const pieces: string[] = [];
  if (row['quantity'] !== null && row['quantity'] !== undefined && String(row['quantity']) !== '') {
    pieces.push(String(row['quantity']) + (label(row, 'unit') ? ' ' + label(row, 'unit') : ' 数量'));
  } else if (label(row, 'unit')) {
    pieces.push(label(row, 'unit'));
  }
  if (row['days'] !== null && row['days'] !== undefined && String(row['days']) !== '') pieces.push(String(row['days']) + ' 天');
  const price = row['unitPriceCents'];
  if (typeof price === 'number') pieces.push('¥' + (price / 100).toFixed(2));
  return pieces.join(' × ');
}

const productionLabels: Record<string, string> = {
  'creative':'脚本', 'preproduction':'前期', 'shoot':'拍摄', 'edit':'后期', 'finish':'后期', 'delivery':'交付'
};
const productionOrder: string[] = ['脚本','前期','拍摄','后期','交付'];

export function projectBucket(project: DisplayRecord): string {
  const status = label(project, 'status');
  if (status === '已归档') return '已归档';
  if (status === '已完工' || validDisplayDay(label(project, 'completionDate'))) return '已完工';
  return '进行中';
}

export function projectStage(projectId: string, records: DisplayRecord[], today: string = chinaToday()): string {
  const plan = records.find((row: DisplayRecord) => label(row, 'kind') === 'projectPlan' && label(row, 'projectId') === projectId);
  const items = plan ? plan['tasks'] : undefined;
  if (!Array.isArray(items)) return '待排期';
  const rows = datedTasks(items as DisplayRecord[]).filter((row: DisplayRecord) => !!productionLabels[label(row, 'phase')]);
  if (!rows.length) return '待排期';
  const active = tasksOnDay(rows, today).sort((a: DisplayRecord,b: DisplayRecord) =>
    productionOrder.indexOf(productionLabels[label(b,'phase')]) - productionOrder.indexOf(productionLabels[label(a,'phase')]));
  if (active.length) return productionLabels[label(active[0],'phase')];
  const started = rows.filter((row: DisplayRecord) => scheduleStart(row) <= today);
  return productionLabels[label(started.length ? started[started.length-1] : rows[0],'phase')];
}
