/**
 * The parents' Dinner page (run ISA wall-kit F10, ISC-91; the dinner board on
 * the phone, approved mockup dinner-phone v1):
 * what GET /api/m/grocery/dinner answers and the small pure rules the page
 * draws from. Lane D10's file.
 */
import type { DinnerCook, DinnerCookChoice, DinnerNeed } from '../../api.ts';

export type DinnerVia = 'phone' | 'voice' | 'wall';
export type DinnerDayRow = {
  day: string; dish: string | null; via: DinnerVia | null;
  /** The dinner board: who cooks, and what the dish needs, each marked if on the grocery list. */
  cook?: DinnerCook | null; needs?: DinnerNeed[];
};
/** Today and the next seven days, each with its line or none, the dishes had before, and who may cook. */
export type DinnerPage = {
  today: string; days: DinnerDayRow[]; recent: string[];
  people?: { id: string; name: string }[];
  /** After "Add to groceries": how many it put on the list. */
  added?: number;
  /** Names bought before, most used first (grocery/dinner.ts boughtBefore). */
  bought?: string[];
};

export const DINNER_PATH = '/api/m/grocery/dinner';
/** The parents' hub the Back button returns to: sections.ts's WALL_SETTINGS_PATH, written here because sections.ts imports this page. */
export const DINNER_HUB = '/wall-settings';
/** The longest line the server takes (server/modules/grocery/dinner.ts, DISH_MAX). */
export const DISH_LETTERS = 60;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** A day's tile: its short weekday and its date, read from YYYY-MM-DD by the calendar alone. */
export function dayTile(day: string): { weekday: string; date: number; long: string } {
  const at = new Date(`${day}T00:00:00.000Z`);
  return { weekday: WEEKDAYS[at.getUTCDay()]!, date: at.getUTCDate(), long: LONG_WEEKDAYS[at.getUTCDay()]! };
}

/** What a row is called for a person who cannot see the tile: "Tonight", or "Tuesday 24". */
export function dayName(day: string, today: string): string {
  if (day === today) return 'Tonight';
  const tile = dayTile(day);
  return `${tile.long} ${tile.date}`;
}

/** A typed line as the server will keep it: spaces collapsed and trimmed. Empty is no line. */
export function typedDish(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** The error a request ended in, as words for the page. */
export function dinnerProblem(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'The Burrow did not answer. Try again.';
}

/** The days "Add all" counts: today and the next six, as on the wall (server BOARD_DAYS). */
export const BOARD_DAYS = 7;

/** A person's letter for their ring: the first letter of their name. */
export function letterOf(name: string): string {
  return ([...name.trim()][0] ?? '?').toUpperCase();
}

/** Who cooks, as the list's short words: the person's name, Together, or Out. */
export function cookName(cook: DinnerCook): string {
  return cook.kind === 'person' ? cook.name : cook.kind === 'together' ? 'Together' : 'Out';
}

/** What a day still needs from the shop, and how many of its things are on the list already. */
export function dayNeeds(row: DinnerDayRow): { toBuy: DinnerNeed[]; listed: number; total: number } {
  const needs = row.dish ? row.needs ?? [] : [];
  return { toBuy: needs.filter((need) => !need.listed), listed: needs.filter((need) => need.listed).length, total: needs.length };
}

/** What the board's days still need, each thing once, in the board's order. */
export function weekToBuy(page: DinnerPage): string[] {
  const seen = new Map<string, string>();
  for (const row of page.days.slice(0, BOARD_DAYS)) for (const need of dayNeeds(row).toBuy) if (!seen.has(need.norm)) seen.set(need.norm, need.name);
  return [...seen.values()];
}

/** Whether a cook button is the one chosen now. */
export function cookChosen(cook: DinnerCook | null | undefined, choice: Exclude<DinnerCookChoice, null>): boolean {
  if (!cook) return false;
  if (typeof choice === 'object') return cook.kind === 'person' && cook.id === choice.person;
  return cook.kind === choice;
}

/** The body a cook tap sends: the choice, or no one when it is tapped again. */
export function cookBody(cook: DinnerCook | null | undefined, choice: Exclude<DinnerCookChoice, null>): { cook: null | 'together' | 'out' | 'person'; person?: string } {
  if (cookChosen(cook, choice)) return { cook: null };
  return typeof choice === 'object' ? { cook: 'person', person: choice.person } : { cook: choice };
}

/** "Add N to groceries" words after it ran. */
export function addedLine(added: number): string {
  return added === 0 ? 'All of it was on the grocery list already' : `Added ${added} to the grocery list`;
}

/** The add field's suggestions: names bought before that the day's dinner does not need already, most used first. */
export function itemChoices(bought: readonly string[] | undefined, row: DinnerDayRow): string[] {
  const have = new Set((row.needs ?? []).map((need) => need.norm));
  return (bought ?? []).filter((name) => !have.has(name.replace(/\s+/g, ' ').trim().toLowerCase()));
}
