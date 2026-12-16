/**
 * The Timer sheet's state as a pure function of (state, tap) (approved mockup
 * var/mockup-timers.html). One tap on a quick timer starts it. A plain length
 * starts a timer with no name; so does START after typed minutes. Custom
 * opens a keyboard: type a name, tap a length, and it starts. A tap that
 * starts one hands back what to send; the sheet then waits for the Burrow's
 * answer and either closes or says what went wrong.
 */
import { CUSTOM_LENGTHS, NAME_MAX, TIMER_LENGTHS, TYPED_MAX_MINUTES, typedName } from './presets.ts';

export type TimerProblem = 'away' | 'too_many' | 'failed';

export type TimerSheetState = {
  open: boolean;
  /** The main sheet, or the keyboard for a custom name. */
  mode: 'pick' | 'custom';
  /** The digits typed so far, as minutes. */
  typed: string;
  /** The custom name typed so far. */
  name: string;
  /** A start is on its way: every start button rests until it answers. */
  sending: boolean;
  problem: TimerProblem | null;
};

export type TimerTap =
  | { kind: 'open' }
  | { kind: 'close' }
  | { kind: 'quick'; name: string; seconds: number }
  | { kind: 'length'; minutes: number }
  | { kind: 'typed'; value: string }
  | { kind: 'start-typed' }
  | { kind: 'custom' }
  | { kind: 'back' }
  | { kind: 'name'; value: string }
  | { kind: 'custom-length'; minutes: number };

export type TimerAnswer = { kind: 'answer'; ok: true } | { kind: 'answer'; ok: false; problem: TimerProblem };

/** What a starting tap asks the Burrow for. */
export type TimerStartAsk = { seconds: number; name: string | null };

export const CLOSED: TimerSheetState = { open: false, mode: 'pick', typed: '', name: '', sending: false, problem: null };

/** The minutes typed, or null when nothing usable is typed. */
export function typedMinutes(typed: string): number | null {
  if (!/^\d{1,3}$/.test(typed)) return null;
  const minutes = Number(typed);
  return minutes >= 1 && minutes <= TYPED_MAX_MINUTES ? minutes : null;
}

/** The keyboard's text, kept to letters, digits, spaces and an apostrophe, and to NAME_MAX. */
export function keptName(value: string): string {
  return [...value.replace(/[^\p{L}\p{N} '’]/gu, '').replace(/ {2,}/g, ' ').replace(/^ /, '')].slice(0, NAME_MAX).join('');
}

const sending = (state: TimerSheetState): TimerSheetState => ({ ...state, sending: true, problem: null });

export function timerTap(state: TimerSheetState, tap: TimerTap): { state: TimerSheetState; start?: TimerStartAsk } {
  if (tap.kind === 'open') return { state: { ...CLOSED, open: true } };
  if (tap.kind === 'close') return { state: CLOSED };
  if (!state.open || state.sending) return { state };
  switch (tap.kind) {
    case 'quick': {
      const name = typedName(tap.name);
      if (!name || !Number.isInteger(tap.seconds) || tap.seconds < 1) return { state };
      return { state: sending(state), start: { seconds: tap.seconds, name } };
    }
    case 'length':
      if (!TIMER_LENGTHS.includes(tap.minutes)) return { state };
      return { state: sending(state), start: { seconds: tap.minutes * 60, name: null } };
    case 'typed':
      return { state: { ...state, typed: tap.value, problem: null } };
    case 'start-typed': {
      const minutes = typedMinutes(state.typed);
      if (minutes === null) return { state };
      return { state: sending(state), start: { seconds: minutes * 60, name: null } };
    }
    case 'custom':
      return { state: { ...state, mode: 'custom', problem: null } };
    case 'back':
      return { state: { ...state, mode: 'pick', problem: null } };
    case 'name':
      return { state: { ...state, name: keptName(tap.value), problem: null } };
    case 'custom-length': {
      const name = typedName(state.name);
      if (state.mode !== 'custom' || !name || !CUSTOM_LENGTHS.includes(tap.minutes)) return { state };
      return { state: sending(state), start: { seconds: tap.minutes * 60, name } };
    }
  }
}

/** The Burrow's answer to a start: the sheet closes on a timer started, and says why on anything else. */
export function timerAnswer(state: TimerSheetState, answer: TimerAnswer): TimerSheetState {
  if (!state.open || !state.sending) return state;
  return answer.ok ? CLOSED : { ...state, sending: false, problem: answer.problem };
}

/** A start's refusal, read from the route's status and reason. */
export function problemOf(status: number | null, reason: unknown): TimerProblem {
  if (status === 404) return 'away';
  if (reason === 'too_many' || status === 429) return 'too_many';
  return 'failed';
}

/** A refusal in words, so a tap that did nothing never looks like a broken button. */
export function problemWords(problem: TimerProblem): string {
  switch (problem) {
    case 'away': return 'Timers start on the kitchen wall at home only.';
    case 'too_many': return 'That is a lot of timers at once. Wait a moment and try again.';
    case 'failed': return 'That did not go through. Try again.';
  }
}
