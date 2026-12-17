/**
 * The LISTS sheet's pure rules (approved mockup var/mockup-lists.html v1, Dan
 * 2026-12-16): how many rows a pane shows, the words its foot says, and the
 * names a new list is offered. No DOM, so the tests read them directly.
 */
import type { GroceryPanelItem, ListView } from '../../api.ts';

/** The rows a pane holds: two columns of six, 84 px each, inside the sheet's 1800 by 960 card. */
export const PANE_ROWS = 12;
/** The family's own lists the rail shows (the server sends no more): its 822 px budget. */
export const RAIL_LISTS = 6;
/** How long the "Made …" note stands. */
export const TOAST_MS = 3_000;

/** The names "A new list" offers, one tap each; a name the house already has is left out. */
export const LIST_PICKS = ['Packing', 'Hardware store', 'Costco', 'Christmas gifts', 'Birthday party', 'To-do this weekend', 'Camping trip'] as const;

export type Page<T> = { rows: T[]; page: number; pages: number; left: number };

/**
 * One page of a pane's rows. When everything fits it is all of them; when it
 * does not, each page holds one fewer, and the last cell turns the page
 * ("+5 more", or back to the first on the last page).
 */
export function pageOf<T>(all: readonly T[], page: number, per = PANE_ROWS): Page<T> {
  if (all.length <= per) return { rows: [...all], page: 0, pages: 1, left: 0 };
  const size = per - 1;
  const pages = Math.ceil(all.length / size);
  const at = Math.min(Math.max(0, page), pages - 1);
  const rows = all.slice(at * size, at * size + size);
  return { rows, page: at, pages, left: Math.max(0, all.length - (at * size + rows.length)) };
}

/** A grocery row on the sheet: the list's own, or one checked off while the sheet was open (struck, until cleared). */
export type GroceryRow = GroceryPanelItem & { done: boolean };

/** The open items, then the ones checked off here, in the order they were checked. */
export function groceryRows(items: readonly GroceryPanelItem[], checked: readonly GroceryPanelItem[]): GroceryRow[] {
  const open = new Set(items.map((item) => item.id));
  return [
    ...items.map((item) => ({ ...item, done: false })),
    ...checked.filter((item) => !open.has(item.id)).map((item) => ({ ...item, done: true })),
  ];
}

/** The Groceries pane's foot: what came from the dinner board and what was checked off. */
export function groceryFoot(rows: readonly GroceryRow[]): string {
  const dinner = rows.filter((row) => !row.done && row.for).length;
  const done = rows.filter((row) => row.done).length;
  const parts = [
    dinner ? `${dinner} from the dinner board` : '',
    done ? `${done} checked off` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Tap a thing when it’s in the cart.';
}

/** A list's line under its name. */
export function listSub(list: Pick<ListView, 'open' | 'done'>): string {
  if (list.open === 0 && list.done === 0) return 'Nothing on it yet';
  if (list.open === 0) return `All ${list.done} checked`;
  return list.done ? `${list.open} to go · ${list.done} checked` : `${list.open} to go`;
}

/** The count a rail tab shows: what is still open, or "empty". */
export function railCount(list: Pick<ListView, 'open' | 'done'>): string {
  if (list.open === 0 && list.done === 0) return 'empty';
  return String(list.open);
}

/** The picks "A new list" offers: the house's names left out. */
export function newListPicks(taken: readonly string[]): string[] {
  const have = new Set(taken.map((name) => name.toLowerCase().trim()));
  return LIST_PICKS.filter((pick) => !have.has(pick.toLowerCase()));
}

/** A typed name as it is saved: spaces collapsed and trimmed. */
export function cleanName(draft: string): string {
  return draft.replace(/\s+/g, ' ').trim();
}

/** The planned dinners on the board's seven days, today first (the rail's "5 of 7"). */
export function weekDinners(dinners: readonly { day: string }[] | undefined, today: string): number {
  const start = Date.parse(`${today}T12:00:00Z`);
  return (dinners ?? []).filter(({ day }) => {
    const ahead = Math.round((Date.parse(`${day}T12:00:00Z`) - start) / 86_400_000);
    return ahead >= 0 && ahead < 7;
  }).length;
}
