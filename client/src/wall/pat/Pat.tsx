/**
 * Pat's presence on the kitchen wall (run ISA burrow-wall-command-center, F4).
 *
 * PatProvider holds her state from the Pi's own feed; usePat hands the shell
 * the contract's PatApi; PatButton is the dock's third door; PatLayer is the
 * dimmed board, the light around the edge and her card, the stage's last child.
 * The look is the approved mockup's (design/wall-home-mockup.html), drawn from
 * layers painted once and moved only by transform and opacity (ISC-94).
 */
import { LookPackContext } from '../look/pack.ts';
import { LookThemeContext, scriptLook } from '../look/LookGlyph.tsx';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { PAT_FEED_URL, patFeedWanted, type PatApi } from '../contract.ts';
import { createPatFeed, type PatFeed, type PatSocketLike } from './feed.ts';
import { fitAnswer, PAT_ANSWER_SIZES, type PatAnswerFit } from './fit.ts';
import {
  initialPatState,
  patActive,
  patAvailable,
  patButtonLine,
  patButtonStatus,
  PAT_WORDS,
  type PatState,
} from './machine.ts';
import '../wall-pat.css';
import { assistantInitials, assistantName, assistantOrb, assistantWord } from '../../assistant.ts';

interface PatContextValue {
  state: PatState;
  toggle: () => void;
  /** Her state this instant, straight from the feed, before React has drawn it. */
  current: () => PatState;
}

const PatContext = createContext<PatContextValue | null>(null);

/** Outside a provider (a stray render, a test): Pat is simply away. A crash would blank the wall. */
const AWAY_STATE = initialPatState(false, 0);
const AWAY: PatContextValue = { state: AWAY_STATE, toggle: () => {}, current: () => AWAY_STATE };

/** The browser's WebSocket behind the small surface the feed drives. Exported for its test. */
export function browserSocket(url: string): PatSocketLike {
  const ws = new WebSocket(url);
  const like: PatSocketLike = {
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    // The browser's own send throws only while CONNECTING and drops the data in silence while CLOSING
    // or CLOSED, so a send on any socket that is not OPEN throws here: the feed counts it as not sent.
    send: (data) => {
      if (ws.readyState !== WebSocket.OPEN) throw new Error('the voice feed is not open');
      ws.send(data);
    },
    close: () => ws.close(),
  };
  ws.onopen = (ev) => like.onopen?.(ev);
  ws.onmessage = (ev) => like.onmessage?.({ data: ev.data });
  ws.onclose = (ev) => like.onclose?.(ev);
  ws.onerror = (ev) => like.onerror?.(ev);
  return like;
}

function pageWantsFeed(): boolean {
  return typeof window !== 'undefined' && patFeedWanted(window.location.search);
}

/**
 * The feed's other listener (the wall's timers, through timers/bridge.ts): it
 * hears every frame and sends its own commands on Pat's one connection.
 */
export interface PatFeedShare {
  frame: (raw: unknown) => void;
  attach: (send: ((command: string) => boolean) | null) => void;
}

export function PatProvider({ children, share }: { children: ReactNode; share?: PatFeedShare }) {
  const [wanted] = useState(pageWantsFeed);
  const [state, setState] = useState<PatState>(() => initialPatState(wanted, Date.now()));
  const feedRef = useRef<PatFeed | null>(null);
  // The feed's newest state, written as it changes, so a check made between a
  // feed event and React's next render (the fresh-reload watch) still sees her.
  const stateRef = useRef(state);

  useEffect(() => {
    if (!wanted) return;
    const feed = createPatFeed({
      url: PAT_FEED_URL,
      wanted,
      openSocket: browserSocket,
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      onChange: (next) => {
        stateRef.current = next;
        setState(next);
      },
      onFrame: share?.frame,
    });
    share?.attach(feed.command);
    feedRef.current = feed;
    stateRef.current = feed.state();
    setState(feed.state());
    // A page the back-forward cache restores keeps this feed (the effect does not run again), but its
    // socket may have been closed while hidden without telling it: connect afresh (ISC-163).
    const back = (ev: PageTransitionEvent) => {
      if (ev.persisted) feed.reconnect();
    };
    window.addEventListener('pageshow', back);
    return () => {
      window.removeEventListener('pageshow', back);
      share?.attach(null);
      feed.stop();
      feedRef.current = null;
    };
  }, [wanted, share]);

  const toggle = useCallback(() => feedRef.current?.tap(), []);
  const current = useCallback(() => stateRef.current, []);
  const value = useMemo(() => ({ state, toggle, current }), [state, toggle, current]);
  return <PatContext.Provider value={value}>{children}</PatContext.Provider>;
}

function usePatContext(): PatContextValue {
  return useContext(PatContext) ?? AWAY;
}

/** Pat, as the contract describes her to the shell. */
export function patApiOf(state: PatState, toggle: () => void): PatApi {
  return {
    phase: state.phase,
    active: patActive(state),
    available: patAvailable(state),
    muted: state.muted,
    heard: state.heard,
    answer: state.answer,
    message: state.message,
    toggle,
  };
}

export function usePat(): PatApi {
  const { state, toggle } = usePatContext();
  return useMemo(() => patApiOf(state, toggle), [state, toggle]);
}

/**
 * A reader of Pat's state this instant. A check that must not act while she is
 * busy (the fresh-reload watch) reads this rather than the last render.
 */
export function usePatNow(): () => PatNow {
  const { current } = usePatContext();
  return useCallback(() => patNowOf(current()), [current]);
}

/** What the reload rule asks of Pat (wall/reload-rule.ts). */
export interface PatNow {
  active: boolean;
  phase: PatState['phase'];
}

/** The reload rule's view of Pat's state: the same mapping the page reads through usePatNow. */
export function patNowOf(now: PatState): PatNow {
  return { active: patActive(now), phase: now.phase };
}

/** The dock's PAT door: her orb, her name, and what she can do right now in words. */
export function PatButton() {
  const { state, toggle } = usePatContext();
  return <PatButtonView state={state} onTap={toggle} />;
}

export function PatButtonView({ state, onTap }: { state: PatState; onTap: () => void }) {
  const status = patButtonStatus(state);
  const line = patButtonLine(state);
  const orb = assistantOrb();
  const script = scriptLook(useContext(LookThemeContext));
  return (
    <button
      type="button"
      className="wall-pat-button"
      data-pat="button"
      data-pat-status={status}
      data-pat-orb={orb}
      aria-pressed={patActive(state)}
      aria-label={`${assistantName()}: ${line}`}
      onClick={onTap}
    >
      {orb === 'hud' ? <HudOrb /> : orb === 'fairies' ? <FairyOrb /> : (
        <span className="wall-pat-orb" aria-hidden="true">
          <i className="wall-pat-orb-halo" />
          <i className="wall-pat-orb-mark" />
        </span>
      )}
      <span className="wall-pat-door-words">
        <b>{script ? assistantName() : assistantWord()}</b>
        <span>{line}</span>
      </span>
    </button>
  );
}

/**
 * The HUD orb (assistantOrb "hud"): three rings of ticks and segments that turn,
 * faster while she is listening or speaking, round a dark centre with her name
 * spelt across it. The SVG only draws; the button around it takes the tap.
 * How it moves for each status lives in wall-pat.css, keyed on the button's
 * data-pat-status like the gold orb.
 */
function HudOrb() {
  const initials = assistantInitials();
  return (
    <span className="wall-pat-hud" aria-hidden="true">
      <svg viewBox="0 0 124 124" focusable="false">
        <g className="wall-pat-hud-ticks">
          <circle cx="62" cy="62" r="58" className="wall-pat-hud-fine" />
          <circle cx="62" cy="62" r="58" className="wall-pat-hud-long" />
          <circle cx="62" cy="62" r="61.5" className="wall-pat-hud-edge" />
        </g>
        <g className="wall-pat-hud-band">
          <circle cx="62" cy="62" r="48" className="wall-pat-hud-segments" />
          <path d="M 62 14 A 48 48 0 0 1 96 28" className="wall-pat-hud-lit" />
        </g>
        <g className="wall-pat-hud-inner">
          <circle cx="62" cy="62" r="37" className="wall-pat-hud-ring" />
          <path d="M 30 44 A 37 37 0 0 0 30 80" className="wall-pat-hud-arc" />
          <circle cx="62" cy="25" r="2.2" className="wall-pat-hud-dot" />
          <circle cx="74" cy="27" r="2.2" className="wall-pat-hud-dot" />
          <circle cx="85" cy="32" r="2.2" className="wall-pat-hud-dot" />
        </g>
      </svg>
      <i className="wall-pat-hud-core" />
      <b className="wall-pat-hud-name" data-letters={Math.min(8, Math.max(1, initials.length / 2))}>{initials}</b>
      <i className="wall-pat-orb-mark" />
    </span>
  );
}

/**
 * The three-fairy orb (assistantOrb "fairies", Briar Rose; approved mockup
 * var/mockup-theme-fairytale.html): three lights, rose, leaf and sky, circle a
 * golden core on a dashed orbit, faster while she listens or speaks. Original
 * drawing in CSS; every colour is a --pat-fae-* token (wall-pat.css).
 */
function FairyOrb() {
  // A worn look pack may put its own pictures on the core and the three lights (docs/LOOK-PACKS.md).
  const pictures = useContext(LookPackContext);
  const light = (fairy: string, slot: 'assistant.fairy1' | 'assistant.fairy2' | 'assistant.fairy3') => {
    const src = pictures[slot];
    return (
      <i className="wall-pat-fae-light" data-fae={fairy} data-picture={src ? 'true' : undefined}>
        {src ? <img src={src} alt="" draggable={false} /> : null}
      </i>
    );
  };
  const core = pictures['assistant.core'];
  return (
    <span className="wall-pat-fae" aria-hidden="true">
      <i className="wall-pat-fae-orbit" />
      <i className="wall-pat-fae-trail" />
      <i className="wall-pat-fae-core" data-picture={core ? 'true' : undefined}>{core ? <img src={core} alt="" draggable={false} /> : null}</i>
      <span className="wall-pat-fae-ring">
        {light('rose', 'assistant.fairy1')}
        {light('leaf', 'assistant.fairy2')}
        {light('sky', 'assistant.fairy3')}
      </span>
      <i className="wall-pat-orb-mark" />
    </span>
  );
}

/** The dimmed board, the band of light round the screen, and her card. */
export function PatLayer() {
  const { state, toggle } = usePatContext();
  return <PatLayerView state={state} onStop={toggle} />;
}

/**
 * `onStop` is the same tap as her PAT button. The PAT button lives on the home
 * board's dock, so on a door's view her card is the control that stops her
 * (ISC-43) or puts away a plain line: the whole card is one button.
 */
export function PatLayerView({ state, onStop }: { state: PatState; onStop?: () => void }) {
  const phase = state.phase;
  const word = phase === 'idle' ? '' : PAT_WORDS[phase];
  const line = phase === 'message' ? state.message : state.answer;
  const fit = useAnswerFit(line);
  const { answerRef, measureRef } = fit;
  return (
    <div className="wall-pat" data-pat-phase={phase}>
      <div className="wall-pat-scrim" data-pat="scrim" />
      <div className="wall-pat-glow" data-pat="glow" aria-hidden="true">
        <div className="wall-pat-pulse">
          <i className="wall-pat-wash" />
          <div className="wall-pat-halo">
            <i className="wall-pat-spin" />
          </div>
          <div className="wall-pat-band">
            <i className="wall-pat-spin" />
          </div>
        </div>
      </div>
      <div className="wall-pat-card" data-pat="card" role="status" aria-hidden={phase === 'idle'}>
        <div className="wall-pat-state" data-pat="state">
          <span>{word}</span>
          <span className="wall-pat-bars" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="wall-pat-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </div>
        {phase !== 'message' && state.heard ? (
          <div className="wall-pat-heard" data-pat="heard">
            “{state.heard}”
          </div>
        ) : null}
        <div className="wall-pat-answer" data-pat="answer" ref={answerRef} style={{ fontSize: `${fit.size}px` }}>
          {fit.text}
        </div>
        <div className="wall-pat-answer wall-pat-measure" ref={measureRef} aria-hidden="true" />
        {phase !== 'idle' && onStop ? (
          <button
            type="button"
            className="wall-pat-stop"
            data-pat="stop"
            data-no-press=""
            aria-label={phase === 'message' ? 'Put this away' : `Stop ${assistantName()}`}
            onClick={onStop}
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * Fit the answer to its box in the real layout (ISC-55). The hidden twin has
 * no React children, so writing its text here never fights React's own.
 */
type ElRef = (el: HTMLDivElement | null) => void;

function useAnswerFit(text: string): PatAnswerFit & { answerRef: ElRef; measureRef: ElRef } {
  const [fit, setFit] = useState<PatAnswerFit & { source: string }>({ size: PAT_ANSWER_SIZES[0], text, source: text });
  const [answer, setAnswer] = useState<HTMLDivElement | null>(null);
  const [measure, setMeasure] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!measure || !answer) return;
    // The cap is the answer box's own max-height, so the stylesheet is the one place it is set.
    const cap = Number.parseFloat(getComputedStyle(answer).maxHeight);
    if (!Number.isFinite(cap) || cap <= 0) return;
    const next = fitAnswer(text, (size, candidate) => {
      measure.style.fontSize = `${size}px`;
      measure.textContent = candidate;
      // Line boxes, not ink: the face's ascenders reach past the line box and are not a reason to shrink.
      return measure.offsetHeight <= cap + 0.5;
    });
    measure.textContent = '';
    setFit({ ...next, source: text });
    // No face arrives later to make this fit stale: the wall loads no web font, and every face it draws in is
    // installed and there from the first layout (test/wall-pat.test.ts, "the wall loads no font").
  }, [text, measure, answer]);

  const shown = fit.source === text ? fit : { size: PAT_ANSWER_SIZES[0], text };
  return { size: shown.size, text: shown.text, answerRef: setAnswer, measureRef: setMeasure };
}
