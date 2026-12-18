/**
 * Timers on the kitchen wall (run ISA burrow-wall-command-center, F8).
 *
 * TimersProvider holds the timers' state from Pat's feed (through the feed
 * bridge); TimerPills is the header's row of pills; TimersLayer is the
 * "Timer set" card, the list, the done card and the quiet notice, drawn over
 * the stage after Pat's own layer. The look is the approved timer mockup
 * (`mockups/previews/wall-timers-v1.html`, Alex's yes 2026-11-21) in the
 * wall's own tokens and type. Outside a provider (a screen with no voice feed,
 * a test) there are simply no timers.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { FeedBridge } from './bridge.ts';
import { createWallTimers, type WallTimers } from './controller.ts';
import {
  initialTimersState,
  missedWords,
  nextPillFit,
  pillPlan,
  pillShape,
  pillsFit,
  pillsShown,
  ringWords,
  timerClock,
  timerHint,
  timerLabel,
  timerListPage,
  TIMER_PILLS_MAX,
  timerSecondsLeft,
  timerShare,
  timerShortName,
  timersHoldReload,
  timerSoon,
  type PillFit,
  type PillPlan,
  type TimerMissed,
  type TimersState,
  isBurrowTimer,
  isEchoTimer,
  echoRingWords,
  shownTimers,
  type WallTimer,
} from './model.ts';
import { readWallTimers, sendTimerCancel, sendTimerStop } from '../timer-start/calls.ts';
import type { QuickTimer } from '../timer-start/presets.ts';
import { HOUSE_TZ } from '../home/header.ts';
import { playAlarm } from '../sound.ts';
import '../wall-timers.css';
import { timersFront, type TimersFront } from './front.ts';
import { assistantName } from '../../assistant.ts';
export type { TimerFront, TimersFront } from './front.ts';

/** How often the wall reads the Burrow's timers: a timer started on a phone or another wall shows within this. */
export const TIMERS_READ_MS = 5_000;
/** How often the done card's alarm sounds while it rings. */
export const ALARM_EVERY_MS = 2_000;

interface TimersActions {
  openList: () => void;
  closeList: () => void;
  page: (delta: 1 | -1) => void;
  touchList: () => void;
  stop: () => void;
  dismiss: () => void;
  cancel: (id: string) => void;
  /** STOP on Echo timers' done card. */
  stopEcho: (ids: readonly string[]) => void;
  leaveHome: () => void;
  startLocal: (ask: { seconds: number; name: string | null }) => void;
  /** Read the Burrow's timers now (after a start, a dismiss). */
  refresh: () => void;
  /** The Timer sheet registers how it opens, so the list's "+ New timer" can open it. */
  registerSheet: (open: (() => void) | null) => void;
  openSheet: () => void;
  /** The timers' state this instant, before React has drawn it. */
  current: () => TimersState;
}

const QUIET = initialTimersState(0);
const NO_ACTIONS: TimersActions = {
  openList: () => {}, closeList: () => {}, page: () => {}, touchList: () => {}, stop: () => {}, dismiss: () => {}, cancel: () => {}, stopEcho: () => {},
  leaveHome: () => {}, startLocal: () => {}, refresh: () => {}, registerSheet: () => {}, openSheet: () => {}, current: () => QUIET,
};

// Two contexts: the state changes every second while a timer runs, and only
// the pills and the layer should draw again for it; the actions never change.
const TimersStateContext = createContext<TimersState>(QUIET);
const TimersActionsContext = createContext<TimersActions>(NO_ACTIONS);
/** The house's quick timers, as the wall last read them. */
const QuickTimersContext = createContext<readonly QuickTimer[]>([]);

/** Show this timers state to what is inside, with no controls behind it (the provider's own inner half). */
export function TimersShow({ state, children }: { state: TimersState; children?: ReactNode }) {
  return <TimersStateContext.Provider value={state}>{children}</TimersStateContext.Provider>;
}

export function TimersProvider({ bridge, children }: { bridge: FeedBridge; children: ReactNode }) {
  const [state, setState] = useState<TimersState>(() => initialTimersState(Date.now()));
  const [quick, setQuick] = useState<readonly QuickTimer[]>([]);
  const ref = useRef<WallTimers | null>(null);
  const sheet = useRef<(() => void) | null>(null);
  const readNow = useRef<() => void>(() => {});
  // The newest state, written as it changes, so the fresh-reload watch reads it between renders.
  const stateRef = useRef(state);

  useEffect(() => {
    const timers = createWallTimers({
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      onChange: (next) => {
        stateRef.current = next;
        setState(next);
      },
      send: (command) => bridge.send(command),
      stopBurrow: (ids) => { void sendTimerStop(ids); },
    });
    ref.current = timers;
    const off = bridge.listen(timers.frame);
    // The Burrow's timers: read now, every few seconds, and at once after a start or a dismiss.
    let live = true;
    let waiting: number | null = null;
    const read = () => {
      if (waiting !== null) window.clearTimeout(waiting);
      waiting = null;
      readWallTimers().then((answer) => {
        if (!live) return;
        timers.sync(answer.timers, answer.ring_seconds, answer.echo_timers ?? [], answer.echo_ringing ?? []);
        setQuick(answer.quick);
      }, () => undefined).finally(() => {
        if (live) waiting = window.setTimeout(read, TIMERS_READ_MS);
      });
    };
    readNow.current = read;
    read();
    return () => {
      live = false;
      if (waiting !== null) window.clearTimeout(waiting);
      readNow.current = () => {};
      off();
      timers.dispose();
      ref.current = null;
    };
  }, [bridge]);

  const actions = useMemo<TimersActions>(() => ({
    openList: () => ref.current?.openList(),
    closeList: () => ref.current?.closeList(),
    page: (delta) => ref.current?.page(delta),
    touchList: () => ref.current?.touchList(),
    stop: () => ref.current?.stop(),
    dismiss: () => ref.current?.dismiss(),
    cancel: (id) => ref.current?.cancel(id),
    stopEcho: (ids) => ref.current?.stopEcho(ids),
    leaveHome: () => ref.current?.leaveHome(),
    // A start is the Burrow's now: the wall reads it back rather than inventing one of its own.
    startLocal: () => readNow.current(),
    refresh: () => readNow.current(),
    registerSheet: (open) => { sheet.current = open; },
    openSheet: () => {
      ref.current?.closeList();
      sheet.current?.();
    },
    current: () => stateRef.current,
  }), []);

  return (
    <TimersActionsContext.Provider value={actions}>
      <QuickTimersContext.Provider value={quick}>
        <TimersShow state={state}>{children}</TimersShow>
      </QuickTimersContext.Provider>
    </TimersActionsContext.Provider>
  );
}

/**
 * A reader of the timers this instant. The fresh-reload watch reads it rather
 * than the last render: a new build never reloads the wall while a timer runs,
 * rings or stands unanswered (ISC-124), because the page is their only record.
 */
export function useTimersNow(): () => TimersNow {
  const { current } = useContext(TimersActionsContext);
  return useMemo(() => () => timersNowOf(current()), [current]);
}

/** What the reload rule asks of the timers (reload-rule.ts). */
export interface TimersNow {
  holdsReload: boolean;
}

/** The reload rule's view of a timers state: the same mapping the page reads through useTimersNow. */
export function timersNowOf(state: TimersState): TimersNow {
  return { holdsReload: timersHoldReload(state) };
}

/** True while the header row carries anything of the timers' (a running timer or the quiet notice): the date shortens to make room. */
export function useTimersInHeader(): boolean {
  const state = useContext(TimersStateContext);
  return shownTimers(state).length > 0 || state.missed !== null;
}

export function useTimersStartLocal(): (ask: { seconds: number; name: string | null }) => void {
  return useContext(TimersActionsContext).startLocal;
}

/** The house's quick timers, for the Timer sheet. */
export function useQuickTimers(): readonly QuickTimer[] {
  return useContext(QuickTimersContext);
}

/** How many timers run now: the sheet's "Running timers" count. */
export function useRunningCount(): number {
  return shownTimers(useContext(TimersStateContext)).length;
}

/** The sheet's own hooks into the list: open it, and let the list open the sheet. */
export function useTimersSheetLink(): Pick<TimersActions, 'openList' | 'registerSheet'> {
  const { openList, registerSheet } = useContext(TimersActionsContext);
  return useMemo(() => ({ openList, registerSheet }), [openList, registerSheet]);
}

/** The timers as a reader outside this folder may see them: read-only, no actions, none of the model's inner state (ISC-213). */
export function useTimersFront(): TimersFront {
  return timersFront(useContext(TimersStateContext));
}

// ---------------------------------------------------------------- the pills

/** The header's pills from what the wall knows now. */
export function TimerPills() {
  const state = useContext(TimersStateContext);
  const { openList, dismiss } = useContext(TimersActionsContext);
  return <TimerPillsView state={state} onOpen={openList} onDismiss={dismiss} />;
}

/** The laid-out row: its inner width and gap, and each part's width, read from the page. */
function measureRow(row: HTMLElement): boolean {
  const style = getComputedStyle(row);
  const widths = [...row.children].map((child) => (child as HTMLElement).offsetWidth);
  return pillsFit({
    width: row.clientWidth,
    paddingLeft: Number.parseFloat(style.paddingLeft) || 0,
    paddingRight: Number.parseFloat(style.paddingRight) || 0,
    gap: Number.parseFloat(style.columnGap) || 0,
  }, widths);
}

/**
 * The header row: the quiet notice first when one stands (ISC-155), then the
 * soonest timers as pills, as many as fit whole (two at most), then "+N more"
 * (ISC-115). The row is measured in the real layout after each draw and gives
 * up one pill at a time until what is left fits; when the pills' widths change
 * (a time text gets shorter, the room grows) it tries one back, once, so a
 * hidden pill that now fits shows (ISC-188, `nextPillFit`). A new set of
 * timers, or the notice coming or going, starts again from two.
 */
export function TimerPillsView({ state, onOpen, onDismiss }: { state: TimersState; onOpen: () => void; onDismiss: () => void }) {
  const running = shownTimers(state);
  const most = Math.min(TIMER_PILLS_MAX, running.length);
  const notice = state.missed ? missedWords(state.missed).name : '';
  const key = `${notice}\u0002${running.map((t) => `${t.id}\u0000${timerShortName(t)}`).join('\u0001')}`;
  const [fit, setFit] = useState<PillFit>({ key, shown: most, failed: null });
  const shown = pillsShown(fit, key, most);
  const [row, setRow] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!row) return;
    const next = nextPillFit(fit, { key, most, shape: pillShape(running, state.now, row.clientWidth), fits: measureRow(row) });
    if (next !== fit) setFit(next);
  });

  if (running.length === 0 && !state.missed) return null;
  return (
    <div className="wall-timer-pills" data-timers="pills" ref={setRow}>
      {state.missed ? missedButton(state.missed, onDismiss) : null}
      {pillButtons(pillPlan(running, shown), state.now, onOpen)}
    </div>
  );
}

/**
 * The quiet notice after an alarm nobody stopped (ISC-141, ISC-155): a cream
 * tag in the header row with a still bell, the timer's name and when it rang.
 * One tap puts it away; it ends by itself an hour after it appeared. No scrim,
 * no light, nothing that moves, and no card under it.
 */
export function missedButton(missed: TimerMissed, onDismiss: () => void): ReactNode {
  const words = missedWords(missed);
  return (
    <button key="missed" type="button" className="wall-timer-missed" data-timers="missed" aria-label={`${words.name} finished, ${words.when}. Tap to put this away.`} onClick={onDismiss}>
      {bell('wall-timer-mark')}
      <span className="wall-timer-missed-words">
        {/* Only the name gives way, cut with an ellipsis; "finished" stays whole beside it (ISC-212). */}
        <span className="wall-timer-missed-name"><span className="wall-timer-missed-who">{words.name}</span><span className="wall-timer-missed-done">finished</span></span>
        <span className="wall-timer-missed-when">{`${words.when} · tap to put away`}</span>
      </span>
    </button>
  );
}

/** The pills and the "+N more" pill; each one opens the list (ISC-117). */
export function pillButtons(plan: PillPlan, now: number, onOpen: () => void): ReactNode[] {
  const buttons: ReactNode[] = plan.pills.map((timer) => {
    const left = timerSecondsLeft(timer, now);
    const soon = timerSoon(timer, now);
    return (
      <button
        key={timer.id}
        type="button"
        className="wall-timer-pill"
        data-timers="pill"
        data-soon={soon ? 'true' : undefined}
        data-echo={isEchoTimer(timer.id) ? 'true' : undefined}
        aria-label={`${isEchoTimer(timer.id) ? 'Alexa ' : ''}${timerLabel(timer)}, ${timerClock(left)} left${soon ? ', soon' : ''}. Tap to see every timer.`}
        onClick={onOpen}
      >
        <span className="wall-timer-ring" style={{ '--p': timerShare(timer, now) } as CSSProperties} aria-hidden="true" />
        {isEchoTimer(timer.id) ? (
          <span className="wall-timer-words">
            <span className="wall-timer-name">{timerShortName(timer)}</span>
            <span className="wall-timer-alexa" aria-hidden="true">Alexa</span>
          </span>
        ) : <span className="wall-timer-name">{timerShortName(timer)}</span>}
        {soon ? <span className="wall-timer-soon">soon</span> : null}
        <span className="wall-timer-left">{timerClock(left)}</span>
      </button>
    );
  });
  if (plan.moreLabel) {
    buttons.push(
      <button key="more" type="button" className="wall-timer-pill wall-timer-more" data-timers="more" aria-label={`${plan.moreLabel}. Tap to see every timer.`} onClick={onOpen}>
        {plan.moreLabel}
      </button>,
    );
  }
  return buttons;
}

// ---------------------------------------------------------------- the layer

/** The bell of the approved mockup. */
function bell(className: string): ReactNode {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 6a12 12 0 0 0-12 12v8l-4 8h32l-4-8v-8A12 12 0 0 0 24 6z" />
      <path d="M19 38a5 5 0 0 0 10 0" />
    </svg>
  );
}

export function TimersLayer({ home }: { home: boolean }) {
  const state = useContext(TimersStateContext);
  const actions = useContext(TimersActionsContext);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  // The list lives over the home board: the moment the wall shows anything else (a door, the idle return, Zone
  // Mode), an open list is closed in state, so coming home shows the board, never a list left open.
  useEffect(() => {
    if (!home) actions.leaveHome();
  }, [home, actions]);
  const handleCancel = (timer: WallTimer) => {
    if (cancellingId === timer.id || !(isBurrowTimer(timer.id) || isEchoTimer(timer.id))) return;
    setCancellingId(timer.id);
    void sendTimerCancel(timer.id).then((ok) => {
      setCancellingId((cur) => (cur === timer.id ? null : cur));
      if (ok) {
        actions.cancel(timer.id);
        actions.refresh();
      }
    });
  };
  // A done timer of the Burrow's rings on the wall itself: no speaker on a Pi is counting it.
  const ringsHere = state.ringing !== null && state.ringing.timers.some((t) => isBurrowTimer(t.id));
  useEffect(() => {
    if (!ringsHere) return undefined;
    playAlarm();
    const id = window.setInterval(playAlarm, ALARM_EVERY_MS);
    return () => window.clearInterval(id);
  }, [ringsHere]);
  // STOP on an Echo's ringing timer: the card goes at once, and the Burrow says "stop" to that Echo.
  const stopEcho = () => {
    const ids = state.echoRinging.map((ring) => ring.id);
    if (!ids.length) return;
    actions.stopEcho(ids);
    void sendTimerStop(ids).then(() => actions.refresh());
  };
  return (
    <TimersLayerView
      state={state}
      home={home}
      onStop={actions.stop}
      onStopEcho={stopEcho}
      onCloseList={actions.closeList}
      onPage={actions.page}
      onTouchList={actions.touchList}
      onCancel={handleCancel}
      onNew={actions.openSheet}
      cancellingId={cancellingId}
    />
  );
}

export interface TimersLayerViewProps {
  state: TimersState;
  /** The home board is showing: the list opens only over it (its pills live in the home board's header). */
  home: boolean;
  onStop: () => void;
  /** STOP on the done card of Alexa's own timers. */
  onStopEcho?: () => void;
  onCloseList: () => void;
  onPage: (delta: 1 | -1) => void;
  /** A touch anywhere on the list's card, which restarts its idle wait (ISC-159). */
  onTouchList: () => void;
  onCancel?: (timer: WallTimer) => void;
  /** "+ New timer": the list gives way to the Timer sheet. */
  onNew?: () => void;
  cancellingId?: string | null;
}

/**
 * Everything the timers draw over the stage. A plain function of its props
 * with no hooks, so each piece and each tap can be checked directly. The done
 * card is the last thing drawn and sits above every layer of the stage,
 * Pat's included (ISC-125).
 */
export function TimersLayerView({ state, home, onStop, onStopEcho, onCloseList, onPage, onTouchList, onCancel, onNew, cancellingId }: TimersLayerViewProps) {
  // The wall's own alarm comes first; an Echo's ring shows its card once that is answered.
  const echoDone = !state.ringing && state.echoRinging.length > 0;
  return (
    <div className="wall-timers" data-timers="layer">
      {home && state.list.open && !state.ringing && !echoDone ? listView(state, onCloseList, onPage, onTouchList, onCancel, onNew, cancellingId) : null}
      {state.pop && !state.ringing && !echoDone ? popView(state) : null}
      {state.ringing ? doneView(state, onStop) : null}
      {echoDone ? echoDoneView(state, onStopEcho ?? (() => {})) : null}
    </div>
  );
}

/** The card that drops in when a timer is set (ISC-112). */
function popView(state: TimersState): ReactNode {
  const timer = state.pop!.timer;
  return (
    <div className="wall-timer-pop" data-timers="pop" role="status">
      <span className="wall-timer-pop-label">Timer set</span>
      <b className="wall-timer-pop-name">{timerLabel(timer)}</b>
      <i className="wall-timer-pop-time">{timerClock(timer.totalSeconds)}</i>
    </div>
  );
}

/** When a timer started, in the house's time: "7:43 PM". */
export function startedWords(timer: WallTimer): string {
  const at = new Date(timer.endsAt - timer.totalSeconds * 1000);
  return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: HOUSE_TZ });
}

/**
 * Every running timer, six to a page (ISC-117, ISC-118), each with a Dismiss
 * that stops it early (approved mockup var/mockup-timers.html). With none
 * running the card says so and offers a new one. A timer the voice service
 * keeps is listed with no Dismiss: it is stopped by voice.
 */
function listView(
  state: TimersState,
  onClose: () => void,
  onPage: (delta: 1 | -1) => void,
  onTouch: () => void,
  onCancel?: (timer: WallTimer) => void,
  onNew?: () => void,
  cancellingId?: string | null,
): ReactNode {
  const { rows, page, pages } = timerListPage(state);
  const count = shownTimers(state).length;
  const anyEcho = state.echoTimers.length > 0;
  return (
    <div className="wall-timer-list" data-timers="list" role="dialog" aria-modal="true" aria-label="Running timers">
      <button type="button" className="wall-timer-backdrop" data-timers="backdrop" data-no-press="" aria-label="Close the timers" onClick={onClose} />
      {/* Any touch on the card, a row, Back, Next or Close, restarts the list's idle wait; the backdrop closes it (ISC-159). */}
      <div className="wall-timer-list-card" data-timers="list-card" onPointerDown={onTouch}>
        <div className="wall-timer-list-head">
          <span className="wall-timer-list-title">{count ? `Running timers · ${count}` : 'Running timers'}</span>
          {pages > 1 ? (
            <>
              <span className="wall-timer-list-page">{`${page + 1} of ${pages}`}</span>
              <button type="button" className="wall-timer-list-button" data-timers="back" disabled={page === 0} onClick={() => onPage(-1)}>Back</button>
              <button type="button" className="wall-timer-list-button" data-timers="next" disabled={page === pages - 1} onClick={() => onPage(1)}>Next</button>
            </>
          ) : null}
          {onNew ? <button type="button" className="wall-timer-list-button wall-timer-new" data-timers="new" onClick={onNew}>+ New timer</button> : null}
          <button type="button" className="wall-timer-list-button" data-timers="close" onClick={onClose}>Close</button>
        </div>
        {count === 0 ? (
          <div className="wall-timer-empty" data-timers="empty">
            {bell('wall-timer-empty-bell')}
            <b>No timers running</b>
            <span>Start one and it shows here with its time left.</span>
            {onNew ? <button type="button" className="wall-timer-empty-start" data-timers="empty-start" onClick={onNew}>Start a timer</button> : null}
          </div>
        ) : (
          <div className="wall-timer-rows">
            {rows.map((timer) => {
              const left = timerSecondsLeft(timer, state.now);
              const soon = timerSoon(timer, state.now);
              const echo = isEchoTimer(timer.id);
              const ours = isBurrowTimer(timer.id) || echo;
              return (
                <div key={timer.id} className="wall-timer-row" data-timers="row" data-soon={soon ? 'true' : undefined}>
                  <span className="wall-timer-ring wall-timer-ring-big" style={{ '--p': timerShare(timer, state.now) } as CSSProperties} aria-hidden="true" />
                  <span className="wall-timer-row-name">
                    <ListName label={timerLabel(timer)} />
                    {echo
                      ? <small><span className="wall-timer-row-alexa">Alexa</span>{` · on the ${timer.name} Echo · set ${startedWords(timer)}`}</small>
                      : <small>{ours ? `started ${startedWords(timer)}` : 'set by voice'}</small>}
                  </span>
                  <span className="wall-timer-row-time">
                    <i>{timerClock(left)}</i>
                    {/* Alexa does not say an Echo timer's length: no "of". */}
                    {soon ? <span className="wall-timer-row-soon">soon</span> : echo ? null : <em>{`of ${timerClock(timer.totalSeconds)}`}</em>}
                  </span>
                  {ours ? (
                    <button
                      type="button"
                      className="wall-timer-row-cancel"
                      data-timers="cancel"
                      disabled={cancellingId === timer.id}
                      aria-label={`Dismiss ${timerLabel(timer)}`}
                      onClick={() => onCancel?.(timer)}
                    >
                      {cancellingId === timer.id ? (echo ? 'Asking…' : 'Stopping…') : 'Dismiss'}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        <p className="wall-timer-hint">{count
          ? (anyEcho ? 'Dismiss stops a timer early. An Alexa timer is asked to cancel on its own Echo.' : 'Dismiss stops a timer early.')
          : 'Timers started here, on another wall or by asking Alexa show in this list.'}</p>
      </div>
    </div>
  );
}

/**
 * A timer's name in the list (ISC-209): one line at the list's size, as it always was. A name that does not fit that
 * line, measured after the draw, takes two lines at a smaller size before its ellipsis. A name found too long stays
 * long, so its row never flips between the two.
 */
function ListName({ label }: { label: string }) {
  const ref = useRef<HTMLElement | null>(null);
  const [long, setLong] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || long === label) return;
    if (el.scrollWidth > el.clientWidth) setLong(label);
  });
  return <b ref={ref} data-long={long === label ? 'true' : undefined}>{label}</b>;
}

/**
 * One of Alexa's timers is ringing on its Echo: the same card as the wall's own, silent here (the Echo
 * is the alarm). STOP says "stop" to that Echo; after "Alexa, stop" the card goes at the next read.
 */
function echoDoneView(state: TimersState, onStop: () => void): ReactNode {
  const words = echoRingWords(state.echoRinging);
  return (
    <div className="wall-timer-done" data-timers="echo-done" role="alertdialog" aria-modal="true" aria-label={`${words.name} ${words.is}`}>
      <div className="wall-timer-done-scrim" />
      <div className="wall-timer-done-light" aria-hidden="true" />
      <div className="wall-timer-done-card">
        {bell('wall-timer-bell')}
        <b className="wall-timer-done-name" data-long={words.name.length > 18 ? 'true' : undefined}>{words.name}</b>
        <span className="wall-timer-done-is">{words.is}</span>
        <button type="button" className="wall-timer-stop" data-timers="echo-stop" onClick={onStop}>STOP</button>
        <p className="wall-timer-done-say">ringing on the Echo · or say “Alexa, stop”</p>
      </div>
    </div>
  );
}

/** A timer is done: the whole screen until someone stops it, or the alarm rings out (ISC-120, ISC-121, ISC-123). */
function doneView(state: TimersState, onStop: () => void): ReactNode {
  const words = ringWords(state.ringing!);
  return (
    <div className="wall-timer-done" data-timers="done" role="alertdialog" aria-modal="true" aria-label={`${words.name} ${words.is}`}>
      <div className="wall-timer-done-scrim" />
      <div className="wall-timer-done-light" aria-hidden="true" />
      <div className="wall-timer-done-card">
        {bell('wall-timer-bell')}
        <b className="wall-timer-done-name" data-long={words.name.length > 18 ? 'true' : undefined}>{words.name}</b>
        <span className="wall-timer-done-is">{words.is}</span>
        <button type="button" className="wall-timer-stop" data-timers="stop" onClick={onStop}>STOP</button>
        {state.ringing!.stopOwed
          ? <p className="wall-timer-done-say" data-timers="stop-owed" role="status">Stopping as soon as {assistantName()}’s speaker answers. You can also say “Stop”.</p>
          : state.ringing!.timers.every((t) => isBurrowTimer(t.id)) ? null : <p className="wall-timer-done-say">or say “Stop”</p>}
      </div>
    </div>
  );
}

