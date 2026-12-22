// Date pickers use local calendar dates. Never parse YYYY-MM-DD as UTC.
export function calendarStart(): Date { return new Date(1900, 0, 31, 12); }
export function calendarEnd(): Date { return new Date(2100, 11, 31, 12); }

export function pickerDate(value: string, monthOnly: boolean = false, today: Date = new Date()): Date {
  const match = (monthOnly ? /^(\d{4})-(\d{2})$/ : /^(\d{4})-(\d{2})-(\d{2})$/).exec(value);
  let result: Date = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  if (match) {
    const year = Number(match[1]); const month = Number(match[2]) - 1;
    const day = monthOnly ? 1 : Number(match[3]);
    const candidate = new Date(year, month, day, 12);
    if (candidate.getFullYear() === year && candidate.getMonth() === month && candidate.getDate() === day) result = candidate;
  }
  if (!Number.isFinite(result.getTime())) result = new Date(2026, 0, 1, 12);
  return new Date(Math.max(calendarStart().getTime(), Math.min(calendarEnd().getTime(), result.getTime())));
}

export function pickedValue(value: Date, monthOnly: boolean = false): string {
  if (!Number.isFinite(value.getTime()) || value.getFullYear() < 1900 || value.getFullYear() > 2100) return '';
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return String(value.getFullYear()) + '-' + month + (monthOnly ? '' : '-' + day);
}
