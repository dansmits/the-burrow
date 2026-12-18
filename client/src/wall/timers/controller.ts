/**
 * The wall's timers, driven: frames in from Pat's feed (through the feed
 * bridge), taps in from the screen, the model's clock run on its own
 * deadlines, and its one command (`stop_timer_ringing`) sent back out.
 *
 * Every dependency is injected, so a fake clock and a fake feed drive it in
 * tests exactly as the browser does. It stores, logs and forwards nothing
 * (ISC-95): a timer's name is something a person said.
 */
import { initialTimersState, isBurrowTimer, timersNextDeadline, timersStep, type EchoRing,
  type ServerTimer, type TimersInput, type TimersState } from './model.ts';

export interface WallTimersDeps {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  onChange: (state: TimersState) => void;
  /** Send a command on the voice service's feed: true when it went out, false when the link was not open. */
  send: (command: string) => boolean;
  /** Tell the Burrow these of its timers were stopped on the done card. */
  stopBurrow?: (ids: string[]) => void;
}

export interface WallTimers {
  state: () => TimersState;
  /** One raw frame off the feed. */
  frame: (raw: unknown) => void;
  /** The done card's Stop (ISC-121). */
  stop: () => void;
  openList: () => void;
  closeList: () => void;
  page: (delta: 1 | -1) => void;
  /** A touch anywhere inside the open list: its idle wait starts again (ISC-159). */
  touchList: () => void;
  /** Tap the quiet notice away (ISC-141). */
  dismiss: () => void;
  /** Remove a running timer cancelled by touch from the wall list. */
  cancel: (id: string) => void;
  /** The wall stopped showing the home board: an open list closes, so coming home shows the board. */
  leaveHome: () => void;
  /** The Burrow's running timers, read from the server. */
  sync: (timers: readonly ServerTimer[], ringSeconds: number, echo?: readonly ServerTimer[], echoRinging?: readonly EchoRing[]) => void;
  /** STOP was tapped on an Echo's ringing timer: its card goes. */
  stopEcho: (ids: readonly string[]) => void;
  /** Stop the clock; nothing happens after this. */
  dispose: () => void;
}

export function createWallTimers(deps: WallTimersDeps): WallTimers {
  let state = initialTimersState(deps.now());
  let timer: unknown = null;
  let disposed = false;

  const schedule = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
    if (disposed) return;
    const due = timersNextDeadline(state);
    if (due === null) return;
    timer = deps.setTimer(() => {
      timer = null;
      apply({ kind: 'tick' });
    }, Math.max(0, due - deps.now()));
  };

  const apply = (input: TimersInput) => {
    if (disposed) return;
    const step = timersStep(state, input, deps.now());
    const changed = step.state !== state;
    state = step.state;
    schedule();
    if (changed) deps.onChange(state);
    // A command the model asked for is sent and the model told how it went: one that did not go out is owed again,
    // never dropped (ISC-151); one that did takes its card with it (ISC-181).
    if (step.command) apply({ kind: deps.send(step.command) ? 'sent' : 'unsent' });
  };

  return {
    state: () => state,
    frame: (raw) => apply({ kind: 'frame', raw }),
    // A tap is judged at the moment of the tap (ISC-210): the timers step to now first, so a card whose alarm the clock
    // has already ended (its limit passed while a clock step was late) goes quiet and sends nothing: the command names
    // no timer and would silence whatever rings now. A card still up is tried on the feed, so the model knows whether
    // the Stop went out (ISC-121, ISC-151).
    stop: () => {
      if (disposed) return;
      apply({ kind: 'tick' });
      if (!state.ringing) return;
      const burrow = state.ringing.timers.filter((t) => isBurrowTimer(t.id)).map((t) => t.id);
      if (burrow.length) deps.stopBurrow?.(burrow);
      // A card of the Burrow's timers only rings on this wall: it stops here, with nothing to send on the feed.
      const burrowOnly = burrow.length === state.ringing.timers.length;
      apply({ kind: 'stop', sent: burrowOnly ? true : deps.send('stop_timer_ringing') });
    },
    openList: () => apply({ kind: 'open-list' }),
    closeList: () => apply({ kind: 'close-list' }),
    page: (delta) => apply({ kind: 'page', delta }),
    touchList: () => apply({ kind: 'touch-list' }),
    dismiss: () => apply({ kind: 'dismiss' }),
    cancel: (id) => apply({ kind: 'cancel', id }),
    leaveHome: () => apply({ kind: 'leave-home' }),
    sync: (timers, ringSeconds, echo, echoRinging) => apply({ kind: 'sync', timers, ringSeconds, echo, echoRinging }),
    stopEcho: (ids) => apply({ kind: 'echo-stop', ids }),
    dispose: () => {
      disposed = true;
      if (timer !== null) deps.clearTimer(timer);
      timer = null;
    },
  };
}
