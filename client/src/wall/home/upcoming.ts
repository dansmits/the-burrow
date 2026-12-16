/**
 * UPCOMING EVENTS on the home board (approved mockup var/mockup-wall-next.html,
 * frame A, 2026-12-15): the days after today, grouped by day, as many rows as
 * the card holds without scrolling, then "+N more".
 *
 * Every row has a fixed height (UPCOMING_ROW_PX), so what fits is arithmetic,
 * not a measurement: the same events always lay out the same way.
 */
import type { CalendarEvent } from '../../api.ts';

/** A day's heading and an event row, in CSS px (wall.css holds the same numbers). */
export const UPCOMING_ROW_PX = { day: 42, event: 60 } as const;
/**
 * The room the rows get: the card's 688 less its padding (22 + 22), its label
 * (40), the countdown or hint at its foot (74) and the "more" line (54).
 */
export const UPCOMING_BUDGET = 688 - 44 - 40 - 74 - 54;

export type UpcomingRow =
  | { kind: 'day'; day: string; words: string }
  | { kind: 'event'; event: CalendarEvent; day: string };

export type UpcomingCardModel = { rows: UpcomingRow[]; more: number; total: number };

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** Whole days between two YYYY-MM-DD keys, b minus a. */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "Tomorrow", then the weekday for the rest of this week, then "Mon 22". */
export function dayWords(day: string, from: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  const ahead = daysBetween(from, day);
  if (ahead === 0) return 'Tomorrow';
  if (ahead < 6) return WEEKDAY_LONG[date.getUTCDay()]!;
  return `${WEEKDAY[date.getUTCDay()]} ${date.getUTCDate()}`;
}

/** The day an event is listed under: its first day in the window. */
function listedDay(event: CalendarEvent, from: string): string | null {
  return event.days.find((day) => day >= from) ?? null;
}

/**
 * The card's rows: each day that has events, its heading then its events in
 * the order the house sent them (all-day first, then by start), until the
 * next row would not fit. A day's heading is never left without an event
 * under it.
 */
export function upcomingCard(events: readonly CalendarEvent[] | undefined, from: string, budget = UPCOMING_BUDGET): UpcomingCardModel {
  const byDay = new Map<string, CalendarEvent[]>();
  for (const event of events ?? []) {
    const day = listedDay(event, from);
    if (!day) continue;
    byDay.set(day, [...(byDay.get(day) ?? []), event]);
  }
  const days = [...byDay.keys()].sort();
  const total = days.reduce((n, day) => n + byDay.get(day)!.length, 0);
  const rows: UpcomingRow[] = [];
  let used = 0;
  let shown = 0;
  for (const day of days) {
    const list = byDay.get(day)!;
    if (used + UPCOMING_ROW_PX.day + UPCOMING_ROW_PX.event > budget) break;
    rows.push({ kind: 'day', day, words: dayWords(day, from) });
    used += UPCOMING_ROW_PX.day;
    for (const event of list) {
      if (used + UPCOMING_ROW_PX.event > budget) break;
      rows.push({ kind: 'event', event, day });
      used += UPCOMING_ROW_PX.event;
      shown += 1;
    }
  }
  return { rows, more: total - shown, total };
}

/** The colour mark for a row: the ticked calendar's own colour, else the feed's token. */
export function eventMark(event: CalendarEvent): string {
  if (event.calendar?.color) return event.calendar.color;
  return event.feed === 'work' ? 'var(--cal-work)' : 'var(--cal-family)';
}
