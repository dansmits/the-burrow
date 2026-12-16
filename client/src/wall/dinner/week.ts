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

// ---------------------------------------------------------------- suggestions on the item keyboard (approved mockup var/mockup-dinner-suggest.html, 2026-12-15)

/** How many suggestions the item keyboard's row offers. */
export const SUGGEST_MAX = 6;
/** How long a thing just added keeps its ring in the row. */
export const FRESH_MS = 2500;

const fold = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** A name the row offers, and where in it the typed letters sit (to set them bold). */
export type NeedSuggestion = { name: string; at: number; length: number };

/**
 * What the item keyboard suggests for what has been typed: names bought
 * before (`bought`, most used first) that start with it, then names with a
 * word that starts with it, leaving out what the dinner needs already.
 * Nothing typed suggests nothing: the row shows the dinner's needs then.
 */
export function suggestNeeds(bought: readonly string[], typed: string, needs: readonly DinnerNeed[], max = SUGGEST_MAX): NeedSuggestion[] {
  const want = fold(typed);
  if (!want) return [];
  const have = new Set(needs.map((need) => need.norm));
  const seen = new Set<string>();
  const first: NeedSuggestion[] = [];
  const later: NeedSuggestion[] = [];
  for (const raw of bought) {
    const name = raw.replace(/\s+/g, ' ').trim();
    const key = name.toLowerCase();
    if (!name || have.has(key) || seen.has(key)) continue;
    seen.add(key);
    if (key.startsWith(want)) first.push({ name, at: 0, length: want.length });
    else {
      const word = key.indexOf(` ${want}`);
      if (word >= 0) later.push({ name, at: word + 1, length: want.length });
    }
    if (first.length >= max) break;
  }
  return [...first, ...later].slice(0, max);
}

/** The keyboard row's needs: newest first, so the thing just added is never the one cut off at the edge. */
export function needsNewestFirst(needs: readonly DinnerNeed[]): DinnerNeed[] {
  return [...needs].reverse();
}

// ---------------------------------------------------------------- long need lists (approved mockup var/mockup-dinner-more.html, 2026-12-15)

/** The "+N more" chip's own width, in px: room for its longest words, "‹ Back to the first". */
export const MORE_PX = 288;
/** The gap between the row's chips (wall-dinner.css .wall-dinner-picks). */
export const PICK_GAP = 12;

/**
 * The keyboard row's turns: which chips (by their widths, in order) each turn
 * shows, as [first, past-last). All on one turn when they fit whole; else as
 * many as fit beside the more chip, each turn at least one.
 */
export function needPages(widths: readonly number[], room: number, more = MORE_PX, gap = PICK_GAP): [number, number][] {
  const n = widths.length;
  const all = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, n - 1);
  // A row not laid out yet (no width) shows everything on one turn until it is measured.
  if (n === 0 || room <= 0 || all <= room) return [[0, n]];
  const space = room - more - gap;
  const pages: [number, number][] = [];
  let start = 0;
  while (start < n) {
    let end = start + 1;
    let used = widths[start]!;
    while (end < n && used + gap + widths[end]! <= space) { used += gap + widths[end]!; end += 1; }
    pages.push([start, end]);
    start = end;
  }
  return pages;
}
