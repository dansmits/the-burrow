/**
 * The intercom's words (approved mockup var/mockup-wall-next.html, frame D,
 * Dan 2026-12-15). Pure, apart from the one read of the rooms the page keeps.
 */
import { api, type WallIntercom } from '../../api.ts';

/** The lines a tap says, in the mockup's order. */
export const INTERCOM_LINES = [
  "Dinner's ready — come on down!",
  'Five minutes to dinner',
  'Time to leave — shoes on!',
  'Bedtime in 10 minutes',
  'Come to the kitchen, please',
] as const;

/** The longest line the house says (server: HA_ANNOUNCE_MAX). */
export const INTERCOM_MAX = 150;

/** How many columns the room tiles take: four while they fit two rows, then five. */
export function roomColumns(rooms: number): 4 | 5 {
  return rooms + 1 <= 8 ? 4 : 5;
}

/** "Kitchen", "Kitchen and Upstairs", "Kitchen, Upstairs and Den", or "every room". */
export function roomWords(names: readonly string[], all: boolean): string {
  if (all && names.length > 1) return 'every room';
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** The line as the house will say it: one line, spaces folded, at most INTERCOM_MAX letters. */
export function lineDraft(text: string): string {
  return [...text.replace(/\s+/g, ' ').trim()].slice(0, INTERCOM_MAX).join('');
}

/** How often the wall asks again: Echos a parent ticks, or Home Assistant coming back, reach the wall within this. */
export const INTERCOM_REREAD_MS = 60_000;

let rooms: Promise<WallIntercom | null> | null = null;
/** The intercom's rooms, shared by everything that asks until forgotten; null while it is off, or away from the wall. */
export function intercomRooms(read: () => Promise<WallIntercom> = api.panelIntercom): Promise<WallIntercom | null> {
  rooms ??= read().then((answer) => (answer.rooms.length ? answer : null)).catch(() => null);
  return rooms;
}
/** Forget the read, so the next ask reads again (the wall's minute, and tests). */
export function forgetIntercomRooms(): void {
  rooms = null;
}
