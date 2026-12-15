/**
 * The dinner week's words (approved mockup var/mockup-wall-next.html, frame C,
 * Dan 2026-12-15): the board that replaces the family's dry-erase board. Pure.
 */
import type { DinnerCook, DinnerNeed, WallDinnerDay, WallDinnerState } from '../../api.ts';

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

export type WeekColumn = {
  day: string; name: string; date: string; dish: string | null; today: boolean;
  /** The dinner board (approved mockup dinner-board v1): who cooks, and how many of its things are to buy or on the list. */
  cook: DinnerCook | null; toBuy: number; listed: number;
};

export function weekColumns(state: WallDinnerState): WeekColumn[] {
  return state.days.slice(0, WEEK_DAYS).map(({ day, dish, cook = null, needs = [] }) => ({
    day,
    name: day === state.today ? 'Tonight' : weekday.format(at(day)),
    date: shortDate.format(at(day)),
    dish,
    today: day === state.today,
    cook: dish ? cook : null,
    toBuy: dish ? needs.filter((need) => !need.listed).length : 0,
    listed: dish ? needs.filter((need) => need.listed).length : 0,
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

// ---------------------------------------------------------------- the dinner board (approved mockup dinner-board v1, 2026-12-15)

/** The most things a dish remembers, as the server keeps them (grocery/dinner.ts NEEDS_MAX). */
export const NEEDS_MAX = 18;
/** How long "Added 3 to the grocery list" stays up. */
export const ADDED_MS = 4000;

/** "Saturday · Dec 19", or "Tonight · Dec 15". */
export function dayTitle(day: string, today: string): string {
  return `${day === today ? 'Tonight' : weekday.format(at(day))} · ${shortDate.format(at(day))}`;
}

/** "Sam cooks", "Everyone cooks", "Eating out". */
export function cookWords(cook: DinnerCook): string {
  return cook.kind === 'person' ? `${cook.name} cooks` : cook.kind === 'together' ? 'Everyone cooks' : 'Eating out';
}

/** One thing a day needs as the day page shows it: to buy, on the list, or at home this time. */
export type NeedState = 'buy' | 'listed' | 'have';
export function needState(need: DinnerNeed, have: ReadonlySet<string>): NeedState {
  return need.listed ? 'listed' : have.has(need.norm) ? 'have' : 'buy';
}

/** The day page's foot, in words, and how many its button adds. */
export function dayShopping(needs: readonly DinnerNeed[], have: ReadonlySet<string>): { toBuy: number; listed: number; words: string } {
  const toBuy = needs.filter((need) => needState(need, have) === 'buy').length;
  const listed = needs.filter((need) => need.listed).length;
  const words = toBuy === 0
    ? (listed ? 'Everything it needs is on the grocery list.' : 'Nothing to add to groceries.')
    : `${toBuy} to buy${listed ? `, ${listed} already on the list` : ''}.`;
  return { toBuy, listed, words };
}

/** The board's own days that have a dinner, in order. */
function boardDays(state: WallDinnerState): WallDinnerDay[] {
  return state.days.slice(0, WEEK_DAYS).filter((day) => !!day.dish);
}

/**
 * The whole board's shopping: every dinner's missing things, each once (as
 * the server's "Add all" counts them), how many dinners they are for, and how
 * many of the board's things are on the list already.
 */
export function boardShopping(state: WallDinnerState): { toBuy: string[]; dinners: number; listed: number } {
  const toBuy = new Map<string, string>();
  const listed = new Set<string>();
  let dinners = 0;
  for (const day of boardDays(state)) {
    const missing = (day.needs ?? []).filter((need) => !need.listed);
    if (missing.length) dinners += 1;
    for (const need of missing) if (!toBuy.has(need.norm)) toBuy.set(need.norm, need.name);
    for (const need of day.needs ?? []) if (need.listed) listed.add(need.norm);
  }
  return { toBuy: [...toBuy.values()], dinners, listed: listed.size };
}

/** "See them": the board's missing things grouped by dinner, in the board's order; each thing under its first dinner only. */
export function boardList(state: WallDinnerState): { day: string; title: string; dish: string; items: string[] }[] {
  const seen = new Set<string>();
  const out: { day: string; title: string; dish: string; items: string[] }[] = [];
  for (const day of boardDays(state)) {
    const items = (day.needs ?? []).filter((need) => !need.listed && !seen.has(need.norm));
    for (const need of items) seen.add(need.norm);
    if (items.length) out.push({ day: day.day, title: dayTitle(day.day, state.today), dish: day.dish!, items: items.map(({ name }) => name) });
  }
  return out;
}

/** "Added 3 to the grocery list", or that all was there already. */
export function addedWords(added: number): string {
  return added === 0 ? 'All of it was on the grocery list already' : `Added ${added} to the grocery list`;
}
