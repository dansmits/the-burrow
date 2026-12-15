/**
 * The dinner week's words (approved mockup var/mockup-wall-next.html, frame C,
 * Dan 2026-12-15): the board that replaces the family's dry-erase board. Pure.
 */
import type { WallDinnerState } from '../../api.ts';

/** How many days the board shows, today first. The server holds one more (DINNER_DAYS_AHEAD 7). */
export const WEEK_DAYS = 7;
/** One-tap dishes the family reaches for, before the ones had lately. */
export const QUICK_DISHES = ['Leftovers', 'Eating out', 'Pizza night', 'Tacos'] as const;
/** How many picks the editor shows in its row. */
export const PICKS_MAX = 8;
/** The longest dish, as the server takes it (grocery/dinner.ts DISH_MAX). */
export const DISH_MAX = 60;

const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' });
const shortDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const at = (day: string) => new Date(`${day}T12:00:00Z`);

export type WeekColumn = { day: string; name: string; date: string; dish: string | null; today: boolean };

export function weekColumns(state: WallDinnerState): WeekColumn[] {
  return state.days.slice(0, WEEK_DAYS).map(({ day, dish }) => ({
    day,
    name: day === state.today ? 'Tonight' : weekday.format(at(day)),
    date: shortDate.format(at(day)),
    dish,
    today: day === state.today,
  }));
}

/** "Tonight's dinner", "Tuesday's dinner". */
export function editorTitle(day: string, today: string): string {
  return day === today ? "Tonight's dinner" : `${weekday.format(at(day))}'s dinner`;
}

/** The quick dishes, then the ones had lately, none twice (case aside), at most PICKS_MAX. */
export function dinnerPicks(recent: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dish of [...QUICK_DISHES, ...recent]) {
    const key = dish.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(dish.trim());
    if (out.length === PICKS_MAX) break;
  }
  return out;
}

/** The dish as it will be saved: one line, spaces folded; empty means nothing to save. */
export function dishDraft(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, DISH_MAX);
}
