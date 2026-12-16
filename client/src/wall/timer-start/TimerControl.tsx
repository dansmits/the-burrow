/**
 * The home board's Timer control, in the header's timer place
 * (home/places.ts, WALL_PLACES.timer) after the running timers' pills. The
 * control and its sheet live in `Control.tsx`; a sheet open over the board
 * holds the wall with `useWallHold` (hold.ts). The timers themselves are the
 * Burrow's (server/modules/map/timers.ts).
 */
import { TimerStartControl } from './Control.tsx';
import type { TimerSend } from './calls.ts';

export const READY: boolean = true;

export function TimerControl({ ready = READY, send }: { ready?: boolean; send?: TimerSend }) {
  return ready ? <TimerStartControl send={send} /> : null;
}
