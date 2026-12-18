/**
 * The wall's timer requests (server/modules/map/timers.ts), through the app's
 * one `call`. Each sends a fresh request id, so a retried tap starts or stops
 * one timer, not two.
 */
import { call } from '../../api.ts';
import type { ServerTimer } from '../timers/model.ts';
import { problemOf, type TimerAnswer, type TimerStartAsk } from './flow.ts';
import type { QuickTimer } from './presets.ts';

export const TIMERS_URL = '/api/panel/m/map/timers';
export const TIMER_START_URL = '/api/panel/m/map/timer-start';
export const TIMER_CANCEL_URL = '/api/panel/m/map/timer-cancel';
export const TIMER_STOP_URL = '/api/panel/m/map/timer-stop';

/** What the wall reads: the running timers, the Echos' own (`echo_timers`), the quick timers and how long a done one rings. */
export type WallTimersRead = { timers: ServerTimer[]; echo_timers?: ServerTimer[]; echo_ringing?: { id: string; name: string }[]; quick: QuickTimer[]; ring_seconds: number };

/** A fresh request id: 16 random bytes as hex. */
export function requestId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type TimerSend = (ask: TimerStartAsk) => Promise<TimerAnswer>;

export const readWallTimers = (): Promise<WallTimersRead> => call<WallTimersRead>(TIMERS_URL);

export const sendTimerStart: TimerSend = async (ask) => {
  try {
    await call<{ ok: true }>(TIMER_START_URL, { method: 'POST', body: JSON.stringify({ id: requestId(), seconds: ask.seconds, name: ask.name }) });
    return { kind: 'answer', ok: true };
  } catch (error) {
    const failed = error as { status?: unknown; body?: { reason?: unknown } };
    const status = typeof failed?.status === 'number' ? failed.status : null;
    return { kind: 'answer', ok: false, problem: problemOf(status, failed?.body?.reason) };
  }
};

/** Dismiss one running timer early. True when the Burrow took it. */
export async function sendTimerCancel(timerId: string): Promise<boolean> {
  try {
    await call<{ ok: true }>(TIMER_CANCEL_URL, { method: 'POST', body: JSON.stringify({ id: requestId(), timer_id: timerId }) });
    return true;
  } catch {
    return false;
  }
}

/** Tell the Burrow the done card's timers were stopped. */
export async function sendTimerStop(timerIds: string[]): Promise<boolean> {
  try {
    await call<{ ok: true }>(TIMER_STOP_URL, { method: 'POST', body: JSON.stringify({ id: requestId(), timer_ids: timerIds }) });
    return true;
  } catch {
    return false;
  }
}
