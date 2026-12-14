/**
 * The ambient screen (approved mockup var/mockup-ambient.html, 2026-12-14; it
 * replaced The Daily Burrow and keeps its rules and its name in code).
 *
 * The shell mounts this once, as a layer over the home board, only while the
 * home board shows and the memories viewer is closed, under Pat's layer and
 * the timers' (WallPage.tsx). It is never a view: the reload rule reloads only
 * on home (reload-rule.ts), so a new build reaches the wall while it is up
 * (ISC-111), and it takes no busy hold. After a reload the wall comes back on
 * the home board, and five quiet minutes later on this screen again; it keeps
 * nothing between loads.
 *
 * It decides for itself when to show (front.ts `frontStep`): five minutes with
 * no touch and no voice, never while Pat is up, a sheet over the board is in
 * use (the busy hold), a timer rings, or in the night hours. A touch anywhere
 * but the photograph's caption takes it down at once and reaches nothing under
 * it; a tap on the caption opens the memories viewer on that photograph, and
 * closing the viewer comes back to the home board (ISC-131). It never plays
 * sound.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { PensieveSlide } from '../../api.ts';
import type { WallFrontPageProps } from '../contract.ts';
import { useWallHeld } from '../hold.ts';
import { NO_PHOTO_FAILURES, PHOTO_RETRY_MS, photoShows, stillWaiting, withFailure, type PhotoFailures } from '../home/photo.ts';
import { AmbientView } from './AmbientView.tsx';
import { AMBIENT_PHOTO_MS, ambientPhoto, ambientSlides } from './ambient.ts';
import { FrontTimerHoldsGate, useFrontTimerHolds } from './timers-read.ts';
import {
  FRONT_CHECK_MS, FRONT_LET_GO_MS, anyHold, frontDrawn, frontStart, frontStep, inNightHours, restHours,
  type FrontHolds, type FrontInput, type FrontState,
} from './front.ts';

export const READY: boolean = true;

/**
 * The timers' view changes every second while one runs; the page reads only its holds, from the gate, so it draws
 * again when a hold changes (a timer starts or ends, the alarm, the notice), never for a second ticking by. The
 * running timer on the glance card is its own leaf and draws each second (AmbientView.tsx).
 */
export function FrontPage(props: WallFrontPageProps) {
  return <FrontTimerHoldsGate><FrontPageLayer {...props} /></FrontTimerHoldsGate>;
}

function FrontPageLayer({ panel, now, lost, patActive, openPhoto }: WallFrontPageProps) {
  const held = useWallHeld();
  const timers = useFrontTimerHolds();
  const [state, apply] = useReducer((current: FrontState, input: FrontInput) => frontStep(current, input), Date.now(), frontStart);
  const rest = restHours(panel?.blocks.pensieve?.front);

  // What holds the wall this instant, written at each render and read by the clock's own callback (never inside an updater).
  const holds = useRef<FrontHolds>({ pat: patActive, held, ringing: timers.ringing, night: false });
  holds.current = { pat: patActive, held, ringing: timers.ringing, night: false };
  // The phase drawn, written at each render and read by the clock's own callback (never inside an updater).
  const phase = useRef(state.phase);
  phase.current = state.phase;

  // While a hold stands with the board showing, each second's check moves only the instant the quiet will count from
  // when the hold ends: the newest such check is kept here and handed to the rules before anything else they hear,
  // exactly as if it had been heard on its second. So the layer does not draw again every second of an alarm, the
  // notice, Pat or the night for a state it does not show.
  const heldCheck = useRef<FrontInput | null>(null);
  const dispatch = useCallback((input: FrontInput) => {
    const kept = heldCheck.current;
    heldCheck.current = null;
    if (kept) apply(kept);
    apply(input);
  }, []);

  // The clock: every second, read the time and what holds the wall, and let the rules decide.
  useEffect(() => {
    const tick = () => {
      const holdsNow: FrontHolds = { ...holds.current, night: inNightHours(new Date(), rest) };
      const check: FrontInput = { kind: 'tick', at: Date.now(), holds: holdsNow };
      if (phase.current === 'board' && anyHold(holdsNow)) heldCheck.current = check;
      else dispatch(check);
    };
    const timer = window.setInterval(tick, FRONT_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [rest.from, rest.to]);

  // Pat waking, a sheet taken up or a timer ringing comes through at once, not at the next second; and the
  // moment the last of them ends, the five quiet minutes start from then (ISC-109): the clock is told the hold
  // that just ended, as at its last instant.
  const wasHeld = useRef<FrontHolds | null>(null);
  useEffect(() => {
    const current = { ...holds.current };
    const any = current.pat || current.held || current.ringing;
    if (any) dispatch({ kind: 'tick', at: Date.now(), holds: current });
    else if (wasHeld.current) dispatch({ kind: 'tick', at: Date.now(), holds: wasHeld.current });
    wasHeld.current = any ? current : null;
  }, [patActive, held, timers.ringing]);

  // A timer starting comes through the front page (ISC-47): the timers' own "Timer set" card shows over the board.
  const started = useRef(timers.ids);
  useEffect(() => {
    const before = new Set(started.current.split('|'));
    if (timers.ids && timers.ids.split('|').some((id) => !before.has(id))) dispatch({ kind: 'arrival', at: Date.now() });
    started.current = timers.ids;
  }, [timers.ids]);

  // A finger anywhere on the wall: the quiet starts over, and on the front page it begins taking it down.
  // A key is a whole touch at once, unless Enter or Space is activating the focused photo caption.
  useEffect(() => {
    const onLeadTarget = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      return Boolean(target?.closest('[data-front-lead]'));
    };
    const touched = (event: Event) => {
      dispatch({ kind: 'touch', at: Date.now(), onLead: onLeadTarget(event) });
    };
    const keyed = (event: Event) => {
      const key = 'key' in event ? (event as KeyboardEvent).key : '';
      if ((key === 'Enter' || key === ' ') && onLeadTarget(event)) {
        dispatch({ kind: 'touch', at: Date.now(), onLead: true });
        return;
      }
      dispatch({ kind: 'touch', at: Date.now(), onLead: false });
      dispatch({ kind: 'let-go', at: Date.now() });
    };
    window.addEventListener('pointerdown', touched, { capture: true, passive: true });
    window.addEventListener('keydown', keyed, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', touched, { capture: true });
      window.removeEventListener('keydown', keyed, { capture: true });
    };
  }, []);

  // The finger that is taking the page down lets go: on its tap the board is back; a drag or a cancelled touch
  // lets it back a moment after it lifts. The layer is still there for that tap, so it reaches nothing under it.
  const letGo = useCallback(() => dispatch({ kind: 'let-go', at: Date.now() }), []);
  const lifted = useCallback(() => { window.setTimeout(letGo, FRONT_LET_GO_MS); }, [letGo]);

  // The photographs: the day's still Pensieve slides in turn, skipping one that would not load until it may try again.
  const slides = ambientSlides(panel);
  const [turn, setTurn] = useState(0);
  const [failures, setFailures] = useState<PhotoFailures>(NO_PHOTO_FAILURES);
  const up = state.phase === 'front';
  useEffect(() => {
    if (!up || slides.length < 2) return undefined;
    const every = window.setInterval(() => setTurn((n) => n + 1), AMBIENT_PHOTO_MS);
    return () => window.clearInterval(every);
  }, [up, slides.length]);
  useEffect(() => {
    if (failures.size === 0) return undefined;
    const due = Math.max(1, Math.min(...failures.values()) + PHOTO_RETRY_MS - Date.now());
    const timer = window.setTimeout(() => { const at = Date.now(); setFailures((current) => stillWaiting(current, at)); }, due);
    return () => window.clearTimeout(timer);
  }, [failures]);
  const onPhotoFailed = useCallback((src: string) => { const at = Date.now(); setFailures((current) => withFailure(current, src, at)); }, []);
  const shown = ambientPhoto(slides, turn, failures, Date.now());
  // The photograph just turned from stays under the new one while it fades in.
  const last = useRef<{ shown: PensieveSlide | null; previous: PensieveSlide | null }>({ shown: null, previous: null });
  if (last.current.shown?.src !== shown?.src) last.current = { shown, previous: last.current.shown };
  const previous = last.current.previous && photoShows(last.current.previous.src, failures, Date.now()) ? last.current.previous : null;

  if (!frontDrawn(state)) return null;
  return (
    <div className="wall-front-catch" onClick={letGo} onPointerUp={lifted} onPointerCancel={lifted}>
      <AmbientView
        panel={panel}
        now={now}
        lost={lost}
        photo={{ shown, previous }}
        leaving={state.phase === 'leaving'}
        onOpen={openPhoto}
        onPhotoFailed={onPhotoFailed}
      />
    </div>
  );
}
