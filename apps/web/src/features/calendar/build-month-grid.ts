/**
 * Pure month-grid builder for the calendar view. Produces a stable 6-week
 * (42-cell) Monday-first grid for a given month, so the calendar never changes
 * height between months. All dates are computed in LOCAL time and emitted as
 * `YYYY-MM-DD` strings (matching the wire air-date format), so a cell never
 * shifts by a timezone offset. `todayStr` is injected for determinism/testing.
 */
export interface CalendarDay {
  /** `YYYY-MM-DD` (local calendar date). */
  readonly dateStr: string;
  /** Day-of-month number (1..31). */
  readonly day: number;
  /** True when the cell belongs to the displayed month (vs. leading/trailing padding). */
  readonly inMonth: boolean;
  /** True when the cell is `todayStr`. */
  readonly isToday: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function toDateStr(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * @param year  full year (e.g. 2026)
 * @param month zero-based month (0 = January)
 * @param todayStr `YYYY-MM-DD` used to flag the current day
 * @returns 6 weeks of 7 days each, Monday-first
 */
export function buildMonthGrid(year: number, month: number, todayStr: string): CalendarDay[][] {
  const firstOfMonth = new Date(year, month, 1);
  // Monday-first offset: JS getDay() is 0=Sunday..6=Saturday.
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7;

  const weeks: CalendarDay[][] = [];
  for (let week = 0; week < 6; week += 1) {
    const days: CalendarDay[] = [];
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
      const cellDate = new Date(year, month, 1 - mondayOffset + week * 7 + dayOfWeek);
      const dateStr = toDateStr(cellDate);
      days.push({
        dateStr,
        day: cellDate.getDate(),
        inMonth: cellDate.getMonth() === month,
        isToday: dateStr === todayStr,
      });
    }
    weeks.push(days);
  }
  return weeks;
}

/** Monday-first short weekday labels for a locale (e.g. lun., mar., …). */
export function weekdayLabels(locale: string): string[] {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  // 2024-01-01 is a Monday — walk 7 days from it.
  return Array.from({ length: 7 }, (_unused, index) => formatter.format(new Date(2024, 0, 1 + index)));
}
