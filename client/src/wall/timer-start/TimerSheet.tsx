/**
 * The Timer control's two looks (run ISA wall-kit F11,
 * ISC-95; approved mockups beats-1-home.html, the header's TIMER, and
 * beats-8-timer.html, the sheet it opens). Plain functions of their props with
 * no hooks, so every piece and every tap can be checked directly.
 *
 * - The header button: the wide TIMER when no timer runs; a round 80 px
 *   button with a plus once timers sit in the header beside it.
 * - The sheet over the board: "Name it, if you like" (ten names, each with its
 *   kit picture), "How long" (ten lengths, each a small dial filled to its
 *   length), and "Or type it" on the wall's number pad with START.
 *
 * The chosen name is told by a thicker rim, a lift, a tick badge and the words
 * at the top ("Dinner chosen"), never by colour alone. A refusal is said in
 * words beside a "!" mark. Touch surfaces are HTML buttons; the dials are
 * pictures inside them.
 */
import { LookGlyph } from '../look/LookGlyph.tsx';
import type { ReactNode } from 'react';
import { KitPicture } from '../kit/KitPicture.tsx';
import { NumberPad } from '../kit/NumberPad.tsx';
import { problemWords, typedMinutes, type TimerSheetState, type TimerTap } from './flow.ts';
import {
  CUSTOM_LENGTHS, lengthParts, lengthWords, NAME_MAX, pictureOf, QUICK_SHOWN, TIMER_LENGTHS, TYPED_DIGITS, TYPED_MAX_MINUTES, typedName, type QuickTimer,
} from './presets.ts';
import './wall-timer-start.css';

/** The header's button: wide while the header has no timers, round beside them. */
export function TimerButtonView({ beside, onOpen }: { beside: boolean; onOpen: (stage: HTMLElement | null) => void }) {
  return (
    <button
      type="button"
      className="wall-ts-button"
      data-timer-start="button"
      data-beside={beside ? 'true' : undefined}
      aria-label="Start a timer"
      // The stage is found at the tap, from the button itself: the sheet is drawn over the whole board.
      onClick={(event) => onOpen(event.currentTarget.closest<HTMLElement>('[data-wall="stage"]'))}
    >
      <LookGlyph name="timer" on="ground" size={beside ? 48 : 52} />
      {beside ? <i className="wall-ts-plus" aria-hidden="true">+</i> : <b>TIMER</b>}
    </button>
  );
}

/** A small clock face filled to a length: a share of one hour, and a dashed rim past the hour (the mockup's dial). */
export function LengthDial({ minutes }: { minutes: number }) {
  const share = Math.min(minutes, 60) / 60;
  const angle = share * 2 * Math.PI;
  const r = 25;
  const c = 31;
  const x = (c + r * Math.sin(angle)).toFixed(2);
  const y = (c - r * Math.cos(angle)).toFixed(2);
  const ticks = [0, 90, 180, 270].map((deg) => {
    const t = (deg * Math.PI) / 180;
    return <line key={deg} className="wall-ts-dial-tick" x1={c + 21 * Math.sin(t)} y1={c - 21 * Math.cos(t)} x2={c + 27 * Math.sin(t)} y2={c - 27 * Math.cos(t)} />;
  });
  return (
    <svg className="wall-ts-dial" viewBox="0 0 62 62" aria-hidden="true">
      <circle className="wall-ts-dial-face" cx={c} cy={c} r={r + 3} />
      {share >= 1
        ? <circle className="wall-ts-dial-fill" cx={c} cy={c} r={r} />
        : <path className="wall-ts-dial-fill" d={`M${c} ${c}L${c} ${c - r}A${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${x} ${y}Z`} />}
      {ticks}
      {minutes > 60 ? <circle className="wall-ts-dial-more" cx={c} cy={c} r={r + 3} /> : null}
    </svg>
  );
}

export type TimerSheetViewProps = {
  state: TimerSheetState;
  /** The house's quick timers (Wall settings → Timers). */
  quick: readonly QuickTimer[];
  /** How many timers run now, for the Running timers button. */
  running: number;
  onTap: (tap: TimerTap) => void;
  /** "Running timers": the sheet gives way to the list. */
  onRunning: () => void;
  /** Any touch on the sheet: the idle wait and the wall's hold start again. */
  onTouch: () => void;
};

/** The words at the top: what a tap does, or what is happening. */
export function sheetHow(state: TimerSheetState): string {
  if (state.sending) return 'Starting the timer';
  return state.mode === 'custom' ? 'name it, then tap how long' : 'one tap on a quick timer and it starts';
}

/** What START says: the timer it starts, or what it needs first. */
export function startWords(state: TimerSheetState): { go: boolean; line: string } {
  const minutes = typedMinutes(state.typed);
  if (minutes === null) return { go: false, line: 'type the minutes first' };
  return { go: true, line: `Timer · ${minutes} min` };
}

const KEY_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'] as const;

const closeButton = (onTap: (tap: TimerTap) => void) => (
  <button type="button" className="wall-ts-close" data-timer-start="close" onClick={() => onTap({ kind: 'close' })}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
    Close
  </button>
);

export function TimerSheetView({ state, quick, running, onTap, onRunning, onTouch }: TimerSheetViewProps) {
  const custom = state.mode === 'custom';
  return (
    <div className="wall-ts" data-timer-start="layer">
      <button type="button" className="wall-ts-scrim" data-timer-start="scrim" data-no-press="" aria-label="Close the timer sheet" onClick={() => onTap({ kind: 'close' })} />
      <section className="wall-ts-sheet" data-timer-start="sheet" data-mode={state.mode} role="dialog" aria-modal="true" aria-label="Start a timer" onPointerDown={onTouch}>
        <div className="wall-ts-head">
          <h1 className="wall-ts-title">
            <LookGlyph name="timer" on="card" size={60} />
            <span>Start a timer</span>
            {state.problem
              ? <em className="wall-ts-problem" role="alert" data-timer-start="problem"><span className="wall-ts-problem-mark" aria-hidden="true">!</span>{problemWords(state.problem)}</em>
              : <em data-timer-start="how" aria-live="polite">{sheetHow(state)}</em>}
          </h1>
          <div className="wall-ts-head-buttons">
            {custom
              ? <button type="button" className="wall-ts-close" data-timer-start="back" disabled={state.sending} onClick={() => onTap({ kind: 'back' })}>‹ Back</button>
              : (
                <button type="button" className="wall-ts-running" data-timer-start="running" onClick={onRunning}>
                  <span className="wall-ts-running-count">{running}</span>Running timers
                </button>
              )}
            {closeButton(onTap)}
          </div>
        </div>
        <div className="wall-ts-body">{custom ? customBody(state, onTap) : pickBody(state, quick, onTap)}</div>
      </section>
    </div>
  );
}

function pickBody(state: TimerSheetState, quick: readonly QuickTimer[], onTap: (tap: TimerTap) => void) {
  const start = startWords(state);
  const resting = state.sending;
  return (
    <>
      <div className="wall-ts-left">
        <div className="wall-ts-step"><i>1</i>Quick timers <em>one tap starts it</em></div>
        <div className="wall-ts-grid" data-timer-start="quick">
          {quick.slice(0, QUICK_SHOWN).map((one) => {
            const picture = pictureOf(one.picture);
            return (
              <button key={one.id} type="button" className="wall-ts-name wall-ts-quick" data-timer-start="quick-timer" data-quick={one.id}
                aria-label={`${one.name}, ${lengthWords(one.seconds / 60)}`} disabled={resting}
                onClick={() => onTap({ kind: 'quick', name: one.name, seconds: one.seconds })}>
                {picture ? <KitPicture place={picture.place} name={picture.name} on="card" size={56} /> : null}
                <b>{one.name}</b>
                <span className="wall-ts-quick-len">{lengthWords(one.seconds / 60)}</span>
              </button>
            );
          })}
          <button type="button" className="wall-ts-name wall-ts-quick wall-ts-custom" data-timer-start="custom" disabled={resting} onClick={() => onTap({ kind: 'custom' })}>
            <span className="wall-ts-custom-mark" aria-hidden="true">Aa</span>
            <b>Custom</b>
            <span className="wall-ts-quick-len">type a name</span>
          </button>
        </div>
        <div className="wall-ts-gap" />
        <div className="wall-ts-step"><i>2</i>Or just a length <em>a timer with no name</em></div>
        <div className="wall-ts-grid" data-timer-start="lengths">
          {TIMER_LENGTHS.map((minutes) => {
            const { value, unit } = lengthParts(minutes);
            return (
              <button key={minutes} type="button" className="wall-ts-length" data-timer-start="length" data-minutes={minutes} aria-label={`${value} ${unit}`} disabled={resting} onClick={() => onTap({ kind: 'length', minutes })}>
                <LengthDial minutes={minutes} />
                <b>{value}<small>{unit}</small></b>
              </button>
            );
          })}
        </div>
      </div>
      <div className="wall-ts-right">
        <NumberPad
          kind="number"
          length={TYPED_DIGITS}
          max={TYPED_MAX_MINUTES}
          value={state.typed}
          onChange={(value) => onTap({ kind: 'typed', value })}
          heading={<span className="wall-ts-step">Or type it <em>in minutes</em></span>}
          unit="min"
          disabled={resting}
        />
        <button type="button" className="wall-ts-start" data-timer-start="start" data-go={start.go ? 'true' : undefined} disabled={!start.go || resting} onClick={() => onTap({ kind: 'start-typed' })}>
          <b>START</b>
          <span>{start.line}</span>
        </button>
        <p className="wall-ts-hint">A typed length starts a timer with no name.</p>
      </div>
    </>
  );
}

function customBody(state: TimerSheetState, onTap: (tap: TimerTap) => void) {
  const name = typedName(state.name);
  const resting = state.sending;
  const type = (next: string) => onTap({ kind: 'name', value: next });
  const key = (label: string, value: () => string, className = 'wall-ts-key') => (
    <button key={label} type="button" className={className} data-timer-start="key" data-key={label} disabled={resting} onClick={() => type(value())}>{label}</button>
  );
  return (
    <>
      <div className="wall-ts-left">
        <div className="wall-ts-step"><i>1</i>Type a name <em>{`up to ${NAME_MAX} letters`}</em></div>
        <div className="wall-ts-field" data-timer-start="field">
          {state.name ? <span>{state.name}</span> : <span className="wall-ts-placeholder">What is it for?</span>}
          <i className="wall-ts-caret" aria-hidden="true" />
          <small>{`${[...state.name].length} / ${NAME_MAX}`}</small>
        </div>
        <div className="wall-ts-kb" data-timer-start="keyboard">
          {KEY_ROWS.map((row, i) => (
            <div className="wall-ts-kb-row" key={row}>
              {[...row].map((letter) => key(letter, () => state.name + (state.name ? letter.toLowerCase() : letter)))}
              {i === 2 ? key('⌫ Back', () => [...state.name].slice(0, -1).join(''), 'wall-ts-key wall-ts-key-wide') : null}
            </div>
          ))}
          <div className="wall-ts-kb-row">
            {key('Clear', () => '', 'wall-ts-key wall-ts-key-wide')}
            {key('space', () => `${state.name} `, 'wall-ts-key wall-ts-key-space')}
            {key("'", () => `${state.name}'`, 'wall-ts-key wall-ts-key-wide')}
          </div>
        </div>
      </div>
      <div className="wall-ts-right wall-ts-custom-right">
        <div className="wall-ts-step"><i>2</i>How long <em>tap one and it starts</em></div>
        <div className="wall-ts-len-grid" data-timer-start="custom-lengths" data-resting={name ? undefined : 'true'}>
          {CUSTOM_LENGTHS.map((minutes) => {
            const { value, unit } = lengthParts(minutes);
            return (
              <button key={minutes} type="button" className="wall-ts-len" data-timer-start="custom-length" data-minutes={minutes}
                aria-label={`${value} ${unit}`} disabled={!name || resting} onClick={() => onTap({ kind: 'custom-length', minutes })}>
                <b>{value}</b><small>{unit}</small>
              </button>
            );
          })}
        </div>
        <p className="wall-ts-hint">{name ? `“${name}” starts the moment you tap a length.` : 'Type a name first, or go Back for a timer with no name.'}</p>
      </div>
    </>
  );
}
