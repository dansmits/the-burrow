/**
 * The family's day, not UTC's.
 *
 * Lives in its own file because several modules need it and
 * none should have to import another to get it.
 */
import { houseTimeZone } from '../modules/calendar/time.ts';

/** `2026-07-27`. A 9pm review counts as today; a 1am one does not count as tomorrow. */
export function dayKey(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleDateString('en-CA', { timeZone: houseTimeZone() });
}

/** Which day of the week a date falls on in the family's timezone, Sunday = 0. */
export function weekday(d: Date): number {
  const name = d.toLocaleDateString('en-US', { timeZone: houseTimeZone(), weekday: 'short' });
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
}
