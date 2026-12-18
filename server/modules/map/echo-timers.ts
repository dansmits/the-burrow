/**
 * Alexa's timers on the wall (approved mockup var/mockup-alexa-timers.html, Dan 2026-12-17).
 *
 * Home Assistant's Alexa Devices integration gives each Echo a `sensor.<echo>_next_timer`: the time
 * its soonest timer ends, or "unavailable" when none runs. That is all it says: no name, no length,
 * and a second timer on the same Echo only once the first is done. So an Echo's timer is named for
 * its Echo's room, and its length is counted from when the sensor took that end time
 * (`last_changed`), which is when someone said "Alexa, set a timer".
 *
 * Nothing here is stored. The wall reads them with its own timers (`wallTimers`), the Echo rings
 * them, never the wall, and the wall's Dismiss says "cancel the timer" to that Echo
 * (`HomeAssistantClient.alexaCommand`). A parent unticks an Echo in Settings › Timers to keep its
 * timers off the wall (`map_timer_settings.echo_hidden`).
 */
import type { HAState, HomeAssistantClient } from '../../ha.ts';

/** An Echo's next-timer sensor, as Alexa Devices names it. */
export const ECHO_TIMER_SENSOR = /^sensor\.([a-z0-9_]+)_next_timer$/;
/** An Echo timer's id on the wall: `echo:<echo>`. One per Echo, since each reports one. */
export const ECHO_TIMER_ID = /^echo:([a-z0-9_]+)$/;
/** After a Dismiss, the wall leaves that timer out this long while the Echo answers, so it does not flash back. */
export const ECHO_CANCEL_HIDE_MS = 15_000;

export type EchoTimer = { id: string; name: string; total_seconds: number; seconds_left: number; ends_at: number };
export type EchoTimerSource = { echo: string; sensor: string; name: string };

/** "Kitchen Next timer" → "Kitchen". */
function roomOf(state: HAState, echo: string): string {
  const friendly = typeof state.attributes.friendly_name === 'string' ? state.attributes.friendly_name.trim() : '';
  const room = friendly.replace(/\s*next timer$/i, '').trim();
  return room || echo.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** Every Echo with a next-timer sensor, by its room name, sorted by name. */
export function echoTimerSources(ha: Pick<HomeAssistantClient, 'getStates'> | undefined): EchoTimerSource[] {
  if (!ha) return [];
  const sources: EchoTimerSource[] = [];
  for (const state of ha.getStates()) {
    const echo = ECHO_TIMER_SENSOR.exec(state.entity_id)?.[1];
    if (echo) sources.push({ echo, sensor: state.entity_id, name: roomOf(state, echo) });
  }
  return sources.sort((a, b) => a.name.localeCompare(b.name) || a.echo.localeCompare(b.echo));
}

const cancelled = new Map<string, number>();

/** A Dismiss was sent for this Echo's timer: leave that end time off the wall a few seconds. */
export function markEchoCancelled(echo: string, endsAt: number, at: number): void {
  for (const [key, until] of cancelled) if (until <= at) cancelled.delete(key);
  cancelled.set(`${echo}|${endsAt}`, at + ECHO_CANCEL_HIDE_MS);
}

/** The Echos' running timers, soonest first, leaving out the Echos a parent unticked. */
export function echoTimers(ha: Pick<HomeAssistantClient, 'getStates'> | undefined, hidden: readonly string[], at: number): EchoTimer[] {
  if (!ha) return [];
  const timers: EchoTimer[] = [];
  for (const state of ha.getStates()) {
    const echo = ECHO_TIMER_SENSOR.exec(state.entity_id)?.[1];
    if (!echo || hidden.includes(echo)) continue;
    const endsAt = Date.parse(state.state);
    if (!Number.isFinite(endsAt) || endsAt <= at) continue;
    if ((cancelled.get(`${echo}|${endsAt}`) ?? 0) > at) continue;
    const setAt = Date.parse(state.last_changed ?? '');
    const left = Math.ceil((endsAt - at) / 1000);
    const total = Number.isFinite(setAt) && setAt < endsAt ? Math.round((endsAt - setAt) / 1000) : left;
    timers.push({ id: `echo:${echo}`, name: roomOf(state, echo), total_seconds: Math.max(left, total, 1), seconds_left: left, ends_at: endsAt });
  }
  return timers.sort((a, b) => a.ends_at - b.ends_at || a.id.localeCompare(b.id));
}
