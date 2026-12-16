/**
 * What the Timer sheet offers (approved mockup var/mockup-timers.html, Dan
 * 2026-12-15): the house's quick timers, which a parent sets in Wall settings
 * → Timers and the wall reads from the Burrow, a Custom button for a typed
 * name, and plain lengths for a timer with no name.
 */
import type { KitPlace } from '../kit/kit.ts';

/** A quick timer as the wall reads it (server/modules/map/timers.ts). */
export type QuickTimer = { id: string; name: string; picture: string; seconds: number };

/** The plain lengths on the sheet, in minutes: one tap each starts a timer with no name. */
export const TIMER_LENGTHS: readonly number[] = [1, 3, 5, 10, 15, 20, 30, 45, 60, 120];
/** The lengths beside the keyboard once a name is typed. */
export const CUSTOM_LENGTHS: readonly number[] = [1, 2, 3, 5, 8, 10, 12, 15, 20, 30, 45, 60];

/** A typed length: at most three digits of minutes. */
export const TYPED_DIGITS = 3;
export const TYPED_MAX_MINUTES = 999;
/** A typed name's longest, as the server holds it (TIMER_NAME_MAX). */
export const NAME_MAX = 24;
/** The sheet holds nine quick timers; the tenth place is Custom. */
export const QUICK_SHOWN = 9;

/** A preset's number and its unit on its button: 5 "min", 1 "hour", 2 "hours", 90 → 1.5 "hours". */
export function lengthParts(minutes: number): { value: number; unit: string } {
  if (minutes < 60) return { value: minutes, unit: 'min' };
  return { value: Math.round((minutes / 60) * 10) / 10, unit: minutes === 60 ? 'hour' : 'hours' };
}

/** A length in words: "12 min", "1 hour", "2 hours". */
export function lengthWords(minutes: number): string {
  const { value, unit } = lengthParts(minutes);
  return `${value} ${unit}`;
}

/** A quick timer's picture address, `<group>/<key>`, as the kit reads it; null for anything else. */
export function pictureOf(picture: string): { place: KitPlace; name: string } | null {
  const match = /^(task|shop|mark)\/([a-z0-9-]+)$/.exec(picture);
  return match ? { place: match[1] as KitPlace, name: match[2]! } : null;
}

/** A typed name as the server takes it: spaces folded, the first letter capital; empty when nothing is typed. */
export function typedName(value: string): string {
  const folded = value.replace(/\s+/g, ' ').trim();
  return folded ? folded[0]!.toUpperCase() + folded.slice(1) : '';
}
