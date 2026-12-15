/**
 * The ambient screen on the wall (it replaced The Daily Burrow on 2026-12-14,
 * approved mockup var/mockup-ambient.html, and keeps its rules, run ISA wall-kit
 * F5, lane F): when it comes up and goes down (front.ts `frontStep`, on a fake
 * clock), what it says (AmbientView and ambient.ts on made-up panels), and how
 * the shell holds it (the mount, the reload rule, the viewer). The test names match the run ISA's Test
 * Strategy probes. Every name, title, dish and photo address is made up.
 */
import { describe, expect, setSystemTime, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CalendarDayView, CalendarEvent, CalendarFeed, PensieveSlide, TasksBoard, WallPerson } from '../client/src/api.ts';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { todaysPanel } from '../client/src/wall/home/reader.ts';
import { wallMayReload } from '../client/src/wall/reload-rule.ts';
import { WallFacesProvider } from '../client/src/wall/people/faces.tsx';
import { wallOpenableSlides } from '../client/src/wall/WallPage.tsx';
import { AmbientView, type AmbientViewProps } from '../client/src/wall/front/AmbientView.tsx';
import { FrontPage, READY as FRONT_READY } from '../client/src/wall/front/FrontPage.tsx';
import { frontTimerHolds } from '../client/src/wall/front/timers-read.ts';
import { initialTimersState, type TimersState, type WallTimer } from '../client/src/wall/timers/model.ts';
import { TimersShow } from '../client/src/wall/timers/Timers.tsx';
import { installTinyDom, renderCounter, TinyElement } from './fixtures/tiny-dom.ts';
import { timersFront, type TimerFront } from '../client/src/wall/timers/front.ts';
import {
  FRONT_IDLE_MS, NO_HOLDS, REST_DEFAULT, agoWords, captionPeople, countWords, dayAhead, frontClock, frontDate, frontDrawn,
  frontStart, frontStep, inNightHours, leadCaption, restHours, type FrontHolds, type FrontState,
} from '../client/src/wall/front/front.ts';
import {
  AMBIENT_PHOTO_MS, DRIFT_SPOTS, GLANCE_MS, ambientPhoto, ambientSlides, glanceAt, glances, isEvening,
} from '../client/src/wall/front/ambient.ts';
import { withFailure } from '../client/src/wall/home/photo.ts';
import { REST_DEFAULT as SERVER_REST, restHours as serverRest } from '../server/modules/pensieve/front.ts';
import { wallPeople } from '../server/modules/pensieve/view.ts';
import * as night from '../client/src/screens/wall-settings/NightHoursSection.tsx';
import { WALL_SETTINGS_SECTIONS, wallSettingsPage } from '../client/src/screens/wall-settings/sections.ts';

const ROOT = join(import.meta.dir, '..');
const source = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const FRONT_DIR = 'client/src/wall/front';
const frontFiles = () => readdirSync(join(ROOT, FRONT_DIR)).map((name) => `${FRONT_DIR}/${name}`);

/** 2:30 PM in the house on a made-up Sunday. */
const NOW = new Date('2026-11-22T20:30:00Z');
const DAY = '2026-11-22';
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const clock = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }).format(d);

const PEOPLE: WallPerson[] = [
  { id: 'u-papa', name: 'Papa', names: ['Papa'], face: '/api/panel/m/pensieve/face/u-papa?v=1' },
  { id: 'u-mama', name: 'Mama', names: ['Mama'], face: null },
  { id: 'u-cora', name: 'Cora', names: ['Cora'], face: null },
  { id: 'u-delia', name: 'Delia', names: ['Delia', 'Dee'], face: null },
];
const SLIDES: PensieveSlide[] = [
  { year: 2018, ago: '8 years ago', people: ['Mama', 'Cora', 'Wren'], place: 'Fernhill', src: '/api/panel/m/pensieve/asset/00000000-0000-4000-8000-000000000001/preview' },
  { year: 2020, ago: '6 years ago', people: [], place: null, src: '/api/panel/m/pensieve/asset/00000000-0000-4000-8000-000000000002/preview' },
  { year: 2024, ago: '2 years ago', people: ['Delia'], place: null, src: '/api/panel/m/pensieve/asset/00000000-0000-4000-8000-000000000003/preview' },
];
const FEED: CalendarFeed = { id: 'family', label: 'Family', person: null, state: 'connected', account_email: null, last_synced_at: at(-10).toISOString(), last_error: null, stale: false } as CalendarFeed;
const event = (id: string, title: string, start: number, minutes = 45): CalendarEvent => ({
  id: `family:${id}`, feed: 'family', title, location: null, all_day: false, start: at(start).toISOString(), end: at(start + minutes).toISOString(),
  start_date: null, end_date: null, days: [DAY], start_label: clock(at(start)), end_label: clock(at(start + minutes)),
});
const calendar = (events: CalendarEvent[], extra: Partial<CalendarDayView> = {}): CalendarDayView => ({
  date: DAY, events, pill: { kind: 'unknown', label: 'Dad', until: null, until_label: null, text: '' }, synced_at: at(-10).toISOString(), stale: false, feeds: [FEED], ...extra,
});
const board: TasksBoard = {
  day: DAY, current_part: 'afternoon',
  lists: ['Alma', 'Beatrix', 'Cora', 'Delia', 'Esme', 'Fern'].map((name, index) => ({
    id: `u-${name.toLowerCase()}`, name, glyph: 'x',
    items: Array.from({ length: 4 }, (_, n) => ({ id: `t${index}${n}`, name: 'Sweep', done: index === 2 || n < index % 3 } as never)),
  })),
};
const NOTE = { ink: { strokes: [{ id: 'lineAAAA1', p: [[10, 10], [200, 120]], c: 'blue', w: 2 }] }, updated_at: at(-30).toISOString(), rev: 2 };

function panel(extra: { blocks?: Record<string, unknown>; today?: string } = {}): WallPanel {
  return {
    today: extra.today ?? NOW.toISOString(),
    blocks: {
      calendar: calendar([event('a', 'Lunch out', -150), event('b', "Cora's piano lesson", 60), event('c', 'Delia and Mama swim', 120), event('d', 'Board game evening', 240), event('e', 'Evening walk', 300)],
        { countdowns: [{ id: 'c1', label: 'Lake trip', date: '2026-11-26', days_left: 4, words: '4 days', auto: false }] }),
      grocery: { items: [], dinner: [{ day: DAY, dish: 'Potato soup' }] },
      map: { weather: { now: { condition: 'partlycloudy', temperature: 61.4, unit: '°F', observed_at: at(-20).toISOString(), stale: false }, forecast: [{ day: DAY, condition: 'partlycloudy', high: 64, low: 45 }], forecast_at: at(-25).toISOString() } },
      owlery: { flights: [], broadcasts: [], note: NOTE },
      tasks: board,
      pensieve: { status: 'ok', asOf: at(-60).toISOString(), slides: SLIDES, people: PEOPLE, front: { rest: { ...REST_DEFAULT }, live: [] } },
      ...(extra.blocks ?? {}),
    },
  } as unknown as WallPanel;
}

const PHOTO = { shown: SLIDES[0]!, previous: null };
function draw(props: Partial<AmbientViewProps> = {}, people: WallPerson[] = PEOPLE): string {
  const view: AmbientViewProps = { panel: panel(), now: NOW, lost: null, photo: PHOTO, timers: [], onOpen: () => {}, ...props };
  return renderToStaticMarkup(createElement(WallFacesProvider, { people, children: createElement(AmbientView, view) }));
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

/** Run the rules from `state` through the inputs, one second at a time for `seconds`, with `holds`. */
function run(state: FrontState, from: number, seconds: number, holds: FrontHolds = NO_HOLDS): FrontState {
  let next = state;
  for (let s = 1; s <= seconds; s++) next = frontStep(next, { kind: 'tick', at: from + s * 1000, holds });
  return next;
}
const T0 = NOW.getTime();

describe('when it is up', () => {
  test('opens: five minutes with no touch and no voice bring it up, and not a second before', () => {
    expect(FRONT_READY).toBe(true);
    expect(FRONT_IDLE_MS).toBe(300_000);
    const start = frontStart(T0);
    expect(run(start, T0, 299).phase).toBe('board');
    expect(run(start, T0, 300).phase).toBe('front');
    // The shell mounts it on the home board only, with the viewer closed, and it is up from its own clock.
    const shell = source('client/src/wall/WallPage.tsx');
    expect(shell).toContain("{FRONT_PAGE_READY && view === 'home' && !memories");
    expect(shell).toContain('<FrontPage panel={panel} now={now} lost={lost} patActive={pat.active} openPhoto={openMemories} />');
    // Up, it carries the clock, the date and a photograph from this day in an earlier year; no newspaper.
    const html = draw();
    expect(html).not.toContain('Daily Burrow');
    expect(text(html)).toContain('Sunday, November 22');
    expect(html).toContain(`src="${SLIDES[0]!.src}"`);
    expect(text(html)).toContain('On this day · 2018 · eight years ago');
  });

  test('holds off: while Pat is up, a sheet is in use, a timer rings or the night hours run, it never opens; each starts the five minutes over', () => {
    for (const hold of ['pat', 'held', 'ringing', 'night'] as const) {
      const holds = { ...NO_HOLDS, [hold]: true };
      const held = run(frontStart(T0), T0, 3600, holds);
      expect(held.phase, hold).toBe('board');
      // The hold ends at the hour: five more minutes, not at once.
      const after = T0 + 3600_000;
      expect(run(held, after, 299).phase, hold).toBe('board');
      expect(run(held, after, 300).phase, hold).toBe('front');
    }
    // A door, the memories viewer and Zone Mode's takeover (which moves the wall to FAMILY) all leave home,
    // and the shell draws the front page only on home with the viewer closed (asserted in "opens").
    expect(source('client/src/wall/views/auto-view.ts')).toContain('the wall is on FAMILY');
    const page = source(`${FRONT_DIR}/FrontPage.tsx`);
    expect(page).toContain('const held = useWallHeld();');
    expect(page).toContain('ringing: timers.ringing');
    expect(source(`${FRONT_DIR}/timers-read.ts`)).toContain('ringing: view.alarm || view.missed !== null');
  });

  test('night: inside the night hours the front page never opens; 9 PM to 6 AM until a parent sets them', () => {
    expect(REST_DEFAULT).toEqual(SERVER_REST);
    expect(restHours(undefined)).toEqual({ from: '21:00', to: '06:00' });
    expect(restHours({ rest: { from: '25:00', to: '06:00' }, live: [] })).toEqual({ from: '21:00', to: '06:00' });
    const house = (hhmm: string) => new Date(`2026-11-22T${hhmm}:00-06:00`);
    const rest = restHours(undefined);
    for (const [time, dark] of [['20:59', false], ['21:00', true], ['23:59', true], ['00:00', true], ['05:59', true], ['06:00', false], ['14:30', false]] as const) {
      expect(inNightHours(house(time), rest), time).toBe(dark);
    }
    // A daytime stretch a parent might set, not over midnight.
    expect(inNightHours(house('13:00'), { from: '12:30', to: '15:00' })).toBe(true);
    expect(inNightHours(house('15:00'), { from: '12:30', to: '15:00' })).toBe(false);
    // Up when the night begins: it goes down, and stays down all night.
    const up = run(frontStart(T0), T0, 300);
    expect(up.phase).toBe('front');
    expect(run(up, T0 + 300_000, 9 * 3600, { ...NO_HOLDS, night: true }).phase).toBe('board');
    // The parents' page takes 15-minute steps and never lets the two times meet.
    expect(night.READY).toBe(true);
    expect(night.stepRest({ from: '21:00', to: '06:00' }, 'from', 1)).toEqual({ from: '21:15', to: '06:00' });
    expect(night.stepRest({ from: '05:45', to: '06:00' }, 'from', 1)).toEqual({ from: '06:15', to: '06:00' });
    expect(night.stepRest({ from: '00:00', to: '06:00' }, 'from', -1)).toEqual({ from: '23:45', to: '06:00' });
    // A tap sends only the end it moved, so it never sends back the other end from an older read (fix round, digest #14).
    expect(night.stepSent({ from: '21:00', to: '06:00' }, 'from', 1)).toEqual({ from: '21:15' });
    expect(night.stepSent({ from: '21:00', to: '06:00' }, 'to', -1)).toEqual({ to: '05:45' });
    expect(night.restLength({ from: '21:00', to: '06:00' })).toBe('9 hours');
    expect(night.restLength({ from: '21:30', to: '06:00' })).toBe('8 hours 30 minutes');
    expect(() => serverRest('21:00', '21:00')).toThrow();
    expect(WALL_SETTINGS_SECTIONS.find((section) => section.id === 'night')?.ready).toBe(true);
    expect(wallSettingsPage('/wall-settings/night', 'admin')).toBe('night');
    expect(wallSettingsPage('/wall-settings/night', 'member')).toBeNull();
    const page = renderToStaticMarkup(createElement(night.NightHoursView, { page: { rest: { from: '21:00', to: '06:00' }, set: false }, problem: '', busy: false, onStep: () => {}, onBack: () => {} }));
    for (const words of ['Night hours', 'Rests from', '9:00 PM', 'Wakes at', '6:00 AM', 'The newspaper never opens at night.', 'Timers, Pat and the board still work.', '9 hours']) expect(text(page)).toContain(words);
    expect(page.match(/<button/g)?.length).toBe(5);
  });

  test('voice counts: Pat\'s turn ending starts the five minutes over', () => {
    let state = run(frontStart(T0), T0, 200);
    // Pat is up for a minute: held, and the clock restarts from her last instant.
    state = run(state, T0 + 200_000, 60, { ...NO_HOLDS, pat: true });
    const ended = T0 + 260_000;
    expect(run(state, ended, 299).phase).toBe('board');
    expect(run(state, ended, 300).phase).toBe('front');
    // The page tells the rules the hold that just ended, at the moment it ends, not a second later.
    expect(source(`${FRONT_DIR}/FrontPage.tsx`)).toContain('else if (wasHeld.current) dispatch({ kind: \'tick\', at: Date.now(), holds: wasHeld.current });');
  });

  test('stays up: thirty untouched minutes after it opens never take it back to the board', () => {
    const up = run(frontStart(T0), T0, 300);
    expect(run(up, T0 + 300_000, 1800).phase).toBe('front');
  });

  test('one touch: a touch anywhere but the caption begins taking it down at once and reaches nothing under it; a tap on the caption opens the viewer', () => {
    const up = run(frontStart(T0), T0, 300);
    const touched = frontStep(up, { kind: 'touch', at: T0 + 400_000, onLead: false });
    expect(touched.phase).toBe('leaving');
    // Still drawn while the finger is down, so the tap lands on the layer; the board is back when it lets go.
    expect(frontDrawn(touched)).toBe(true);
    const gone = frontStep(touched, { kind: 'let-go', at: T0 + 400_100 });
    expect(gone.phase).toBe('board');
    expect(frontDrawn(gone)).toBe(false);
    expect(run(gone, T0 + 400_100, 299).phase).toBe('board');
    // A touch on the caption leaves the page up (the viewer opens over it, and the shell then unmounts it).
    expect(frontStep(up, { kind: 'touch', at: T0 + 400_000, onLead: true }).phase).toBe('front');
    // The layer: it fades at once (an opacity animation of .15 s, well inside 300 ms; the wall's new CSS transitions nothing), catches the tap, and lets go on it.
    const css = source(`${FRONT_DIR}/wall-ambient.css`);
    expect(css).toContain('.wall-amb[data-front-leaving="true"] { animation: wall-amb-out .15s ease-out both; }');
    expect(css).toContain('@keyframes wall-amb-out { to { opacity: 0; } }');
    expect(css).toMatch(/\.wall-front-catch \{ position: absolute; inset: 0; z-index: 40; \}/);
    expect(source(`${FRONT_DIR}/FrontPage.tsx`)).toContain('<div className="wall-front-catch" onClick={letGo} onPointerUp={lifted} onPointerCancel={lifted}>');
    // The caption is the one control, wired to the viewer's opener with the shown photograph's own address.
    const html = draw();
    expect((html.match(/<button/g) ?? []).length, 'the only control on the screen is the caption').toBe(1);
    expect(html).toContain('data-front-lead=""');
    expect(source(`${FRONT_DIR}/AmbientView.tsx`)).toContain('onClick={() => onOpen(shown.src)}');
    // With no photograph there is nothing to open, and no control at all.
    expect(draw({ photo: { shown: null, previous: null } })).not.toContain('<button');
  });

  test('keyboard Enter or Space on the focused caption keeps it up to activate onOpen; other keys dismiss the page', async () => {
    const intervals = new Map<number, { run: () => void; ms: number }>();
    const windowListeners: Array<{ type: string; fn: (event: unknown) => void }> = [];
    let next = 1;
    const dom = installTinyDom({
      setInterval: (run: () => void, ms: number) => { intervals.set(next, { run, ms }); return next++; },
      clearInterval: (id: number) => { intervals.delete(id); },
      setTimeout: () => next++,
      clearTimeout: () => {},
      addEventListener: (type: string, fn: (event: unknown) => void) => { windowListeners.push({ type, fn }); },
      removeEventListener: (type: string, fn: (event: unknown) => void) => {
        const at = windowListeners.findIndex((item) => item.type === type && item.fn === fn);
        if (at >= 0) windowListeners.splice(at, 1);
      },
    });
    const made = dom.document.createElement.bind(dom.document);
    dom.document.createElement = (tag: string) => {
      const el = made(tag);
      if (tag === 'video') Object.assign(el, { pause() {}, load() {}, play: () => Promise.resolve() });
      return el;
    };
    const opened: string[] = [];
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const root = createRoot(dom.container as never);
      let atNow = T0;
      setSystemTime(new Date(atNow));
      const livePanel = panel();
      const drawPage = () => act(() => {
        root.render(createElement(WallFacesProvider, {
          people: PEOPLE,
          children: createElement(TimersShow, { state: initialTimersState(atNow) },
            createElement(FrontPage, { panel: livePanel, now: NOW, lost: null, patActive: false, openPhoto: (src) => opened.push(src) })),
        }));
      });
      await drawPage();
      atNow += FRONT_IDLE_MS;
      setSystemTime(new Date(atNow));
      const tick = [...intervals.values()].find((entry) => entry.ms === 1_000)!;
      await act(() => { tick.run(); });
      expect(dom.container.findAll('data-front', 'layer')).toHaveLength(1);

      const leadButton = dom.container.findAll('data-front-lead')[0]!;
      // tiny-dom's base closest() returns null; give this button DOM-accurate closest('[data-front-lead]').
      (leadButton as unknown as { closest: (sel: string) => unknown }).closest = (sel: string) => (sel === '[data-front-lead]' ? leadButton : null);
      const catchDiv = dom.container.findAll('class', 'wall-front-catch')[0]!;
      const catchProps = Object.entries(catchDiv).find(([k]) => k.startsWith('__reactProps$'))![1] as { onClick: () => void };
      const btnProps = Object.entries(leadButton).find(([k]) => k.startsWith('__reactProps$'))![1] as { onClick: () => void };
      const fireKey = (key: string, target: unknown) => {
        for (const listener of windowListeners) if (listener.type === 'keydown') listener.fn({ type: 'keydown', key, target });
      };

      for (const key of ['Enter', ' ']) {
        await act(() => {
          fireKey(key, leadButton);
        });
        expect(dom.container.findAll('data-front', 'layer'), `front stays up on ${JSON.stringify(key)}`).toHaveLength(1);
        await act(() => {
          btnProps.onClick();
          catchProps.onClick();
        });
      }
      expect(opened).toEqual([SLIDES[0]!.src, SLIDES[0]!.src]);

      await act(() => {
        fireKey('Escape', leadButton);
      });
      expect(dom.container.findAll('data-front', 'layer')).toHaveLength(0);
      await act(() => { root.unmount(); });
    } finally {
      setSystemTime();
      dom.restore();
    }
  });

  test('comes through: Pat waking, a timer ringing or starting, and Zone Mode each take the front page down at once', () => {
    const up = run(frontStart(T0), T0, 300);
    expect(frontStep(up, { kind: 'tick', at: T0 + 301_000, holds: { ...NO_HOLDS, pat: true } }).phase).toBe('board');
    expect(frontStep(up, { kind: 'tick', at: T0 + 301_000, holds: { ...NO_HOLDS, ringing: true } }).phase).toBe('board');
    expect(frontStep(up, { kind: 'arrival', at: T0 + 301_000 }).phase).toBe('board');
    const page = source(`${FRONT_DIR}/FrontPage.tsx`);
    // Pat and a ring are told at once, not at the next second; a new timer id is an arrival.
    expect(page).toContain('}, [patActive, held, timers.ringing]);');
    expect(page).toContain("dispatch({ kind: 'arrival', at: Date.now() })");
    // Zone Mode's takeover moves the wall to FAMILY, and the shell unmounts the front page off home.
    expect(source('client/src/wall/views/auto-view.ts')).toContain('the wall is on FAMILY');
    // Pat and the timers' cards are drawn after the front page, over it.
    const shell = source('client/src/wall/WallPage.tsx');
    expect(shell.indexOf('<FrontPage ')).toBeLessThan(shell.indexOf('<PatLayer />'));
    expect(shell.indexOf('<FrontPage ')).toBeLessThan(shell.indexOf('<TimersLayer '));
    // The timers' reading: a ring is a ring, the running ones in order.
    // The timers' own read-only view: a timer at zero, and the quiet notice while it stands, each hold the page down.
    const state = initialTimersState(T0);
    expect(frontTimerHolds(timersFront(state))).toEqual({ ringing: false, ids: '' });
    expect(frontTimerHolds(timersFront({ ...state, ringing: { timers: [], startedAt: T0, stopAsked: false, stopOwed: false, heard: true, rungByPage: [] } })).ringing).toBe(true);
    expect(frontTimerHolds({ running: [], alarm: false, missed: { name: 'Pasta timer', when: 'at 2:10 PM' } }).ringing).toBe(true);
    expect(frontTimerHolds(timersFront({ ...state, timers: [{ id: 'a', name: 'pasta', totalSeconds: 60, endsAt: T0 + 60_000 }] })).ids).toBe('a');
  });

  test('new build: the front page is a layer over home, never a view, and takes no hold, so a build reaches the wall while it is up; nothing is kept across a reload', () => {
    // The reload rule answers on home with Pat quiet, no timer and no hold: the front page is none of those.
    expect(wallMayReload('home', { active: false, phase: 'idle' } as never, { holdsReload: false }, false)).toBe(true);
    for (const file of frontFiles()) {
      const code = source(file);
      expect(code, file).not.toMatch(/useWallHold\(|\.hold\(/);
      expect(code, file).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    }
    expect(source('client/src/wall/contract.ts')).toContain("export type WallView =");
    expect(source('client/src/wall/contract.ts')).not.toMatch(/WallView\s*=[^;]*'front'/);
    // After a reload the page starts on the board, from a fresh quiet.
    expect(frontStart(T0)).toEqual({ phase: 'board', quietSince: T0 });
  });

  test('close goes home: closing the viewer opened from the front page shows the home board, and so does the idle return', () => {
    // The shell's viewer closes back to the view it was opened over, which is home; the front page is not a view.
    const shell = source('client/src/wall/WallPage.tsx');
    expect(shell).toContain('const closeMemories = useCallback(() => {\n    viewNow.current = baseNow.current;\n    setMemories(null);');
    // Remounted after the viewer closes, it starts on the board with a fresh quiet: never straight back up.
    expect(frontDrawn(frontStart(T0))).toBe(false);
    expect(source(`${FRONT_DIR}/FrontPage.tsx`)).toContain('useReducer((current: FrontState, input: FrontInput) => frontStep(current, input), Date.now(), frontStart)');
  });
});

describe('the page and a running timer', () => {
  const pasta: WallTimer = { id: 't1', name: 'pasta', totalSeconds: 1_800, endsAt: T0 + 1_200_000 };
  const cookies: WallTimer = { id: 't2', name: 'cookies', totalSeconds: 2_400, endsAt: T0 + 1_500_000 };

  /**
   * The front page in React DOM on the tiny DOM, the wall's own one-second check and the timers' seconds driven by
   * hand on a set clock. The page's element is made once, as the shell makes it between its own clock ticks.
   */
  async function stage(running: WallTimer[], body: (wall: {
    second: (extra?: Partial<TimersState>, timers?: WallTimer[]) => Promise<void>;
    wait: (ms: number) => void;
    up: () => boolean;
    left: () => string[];
    text: () => string;
    counts: () => Readonly<Record<string, number>>;
  }) => Promise<void>, start = T0): Promise<number> {
    const intervals = new Map<number, { run: () => void; ms: number }>();
    let next = 1;
    const dom = installTinyDom({
      setInterval: (run: () => void, ms: number) => { intervals.set(next, { run, ms }); return next++; },
      clearInterval: (id: number) => { intervals.delete(id); },
      setTimeout: () => next++,
      clearTimeout: () => {},
    });
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const counter = renderCounter(dom.container);
      const root = createRoot(dom.container as unknown as HTMLElement);
      const page = createElement(FrontPage, { panel: panel(), now: NOW, lost: null, patActive: false, openPhoto: () => {} });
      let at = start;
      let state: TimersState = { ...initialTimersState(at), timers: running };
      const draw = () => act(() => { root.render(createElement(WallFacesProvider, { people: PEOPLE, children: createElement(TimersShow, { state }, page) })); });
      setSystemTime(new Date(at));
      await draw();
      await body({
        // One second: the clock moves, the timers' view is drawn at it, and the page's own check runs.
        async second(extra = {}, timers = running) {
          at += 1_000;
          setSystemTime(new Date(at));
          state = { ...initialTimersState(at), timers, ...extra };
          await draw();
          const checks = [...intervals.values()].filter((entry) => entry.ms === 1_000);
          expect(checks, 'the page keeps one one-second check').toHaveLength(1);
          await act(() => { checks[0]!.run(); });
        },
        wait(ms) { at += ms; },
        up: () => dom.container.findAll('data-front', 'layer').length === 1,
        left: () => dom.container.findAll('class', 'wall-amb-count').map((node) => node.textContent),
        text: () => dom.container.textContent,
        counts: counter.totals,
      });
      const commits = counter.commits();
      await act(() => { root.unmount(); });
      counter.stop();
      return commits;
    } finally {
      setSystemTime();
      dom.restore();
    }
  }

  test('quiet seconds: only the timer on the glance card draws again each second; the page draws when a hold changes, and comes down on the alarm', async () => {
    const commits = await stage([pasta, cookies], async (wall) => {
      expect(wall.counts()).toMatchObject({ FrontPage: 1, FrontTimerHoldsGate: 1, FrontPageLayer: 1 });
      expect(wall.up()).toBe(false);
      // Two timers already running when the house goes quiet: five quiet minutes later the page comes up, the
      // soonest timer on the glance card, its words and its clock straight from the view, and how many more.
      wall.wait(300_000);
      await wall.second();
      expect(wall.up()).toBe(true);
      expect(wall.left()).toEqual(['14:59left']);
      expect(wall.text()).toContain('Timer · pasta timer14:59left+1 more running');
      const risen = wall.counts();
      expect(risen.AmbientView).toBe(1);
      expect(risen.LiveGlanceCard).toBe(1);

      // Ten seconds of running timers: the gate and the glance card draw each second; the page, its layer and its view never.
      const shown: string[] = [];
      for (let i = 0; i < 10; i++) {
        await wall.second();
        shown.push(wall.left()[0]!);
      }
      const ticked = wall.counts();
      for (const quiet of ['FrontPage', 'FrontPageLayer', 'AmbientView', 'Photo', 'Weather']) expect(ticked[quiet], quiet).toBe(risen[quiet]);
      expect(ticked.FrontTimerHoldsGate).toBe(risen.FrontTimerHoldsGate! + 10);
      expect(ticked.LiveGlanceCard).toBe(risen.LiveGlanceCard! + 10);
      expect(shown).toEqual(['14:58left', '14:57left', '14:56left', '14:55left', '14:54left', '14:53left', '14:52left', '14:51left', '14:50left', '14:49left']);
      expect(wall.up()).toBe(true);

      // A timer reaches zero: the hold changes, the layer draws for it, and the page comes down at once.
      const ringing = { timers: [pasta], startedAt: T0, stopAsked: false, stopOwed: false, heard: true, rungByPage: [] };
      await wall.second({ ringing });
      expect(wall.up()).toBe(false);
      const rung = wall.counts();
      expect(rung.FrontPageLayer).toBeGreaterThan(ticked.FrontPageLayer!);
      // While it rings, and then while its quiet notice stands, the hold does not change: nothing of the page
      // draws, and five more quiet minutes never bring the page back over the notice.
      for (let i = 0; i < 5; i++) await wall.second({ ringing });
      const missed = { timers: [pasta], alarms: [{ timers: [pasta], startedAt: T0 }] as [{ timers: WallTimer[]; startedAt: number }], until: T0 + 3_600_000 };
      for (let i = 0; i < 5; i++) await wall.second({ missed });
      wall.wait(300_000);
      await wall.second({ missed });
      const held = wall.counts();
      expect(held.FrontPage).toBe(rung.FrontPage);
      expect(held.FrontPageLayer).toBe(rung.FrontPageLayer);
      expect(held.FrontTimerHoldsGate).toBe(rung.FrontTimerHoldsGate! + 11);
      expect(wall.up()).toBe(false);

      // The notice put away: the hold ends, the layer draws for it, and five quiet minutes from then bring the page
      // back, and not a second before.
      await wall.second({}, [cookies]);
      const freed = wall.counts().FrontPageLayer!;
      expect(freed).toBeGreaterThan(held.FrontPageLayer!);
      for (let i = 0; i < 299; i++) await wall.second({}, [cookies]);
      expect(wall.up()).toBe(false);
      await wall.second({}, [cookies]);
      expect(wall.up()).toBe(true);
      expect(wall.text()).toContain('Timer · cookies timer');
    });
    // The counter saw every second's commit: it counted something, not nothing.
    expect(commits).toBeGreaterThanOrEqual(320);
  });

  test('the night: its seconds draw nothing, and the five quiet minutes still count from its last second', async () => {
    // 5:58 AM in the house, inside the night hours (9 PM to 6 AM), with no timer and no hold of any other kind.
    const dawn = Date.parse('2026-11-23T11:58:00Z');
    await stage([], async (wall) => {
      const mounted = wall.counts().FrontPageLayer!;
      for (let i = 0; i < 119; i++) await wall.second();
      // 5:59:59: two minutes of night seconds, and the layer never drew for them.
      expect(wall.counts().FrontPageLayer).toBe(mounted);
      expect(wall.up()).toBe(false);
      // 6:00:00 ends the night; the quiet counts from 5:59:59, the night's last second, exactly as before.
      for (let i = 0; i < 299; i++) await wall.second();
      expect(wall.up()).toBe(false);
      await wall.second();
      expect(wall.up()).toBe(true);
    }, dawn);
  });

  test('a new timer comes through: one more running takes the page down at once, as the timers\' own card shows', async () => {
    await stage([pasta], async (wall) => {
      wall.wait(300_000);
      await wall.second();
      expect(wall.up()).toBe(true);
      expect(wall.text()).not.toContain('+1 more');
      const before = wall.counts().FrontPageLayer!;
      await wall.second({}, [pasta, cookies]);
      expect(wall.up()).toBe(false);
      expect(wall.counts().FrontPageLayer!).toBeGreaterThan(before);
    });
  });
});

describe('what it says', () => {
  test('the clock, the date, the weather and the photograph\'s caption, each in words', () => {
    const words = text(draw());
    expect(frontClock(NOW)).toEqual({ time: '2:30', half: 'PM' });
    expect(frontDate(NOW)).toBe('Sunday, November 22');
    expect(words).toContain('2:30 PM');
    expect(words).toContain('Sunday, November 22');
    expect(words).toContain('61°');
    expect(words).toContain('Partly cloudy · high 64°, low 45°');
    expect(words).toContain('Touch anywhere for the board');
    // The caption: who is in it when the library knows, then the year, how long ago and where.
    expect(words).toContain('Mama, Cora and Wren');
    expect(words).toContain('On this day · 2018 · eight years ago · Fernhill');
    expect(text(draw({ photo: { shown: SLIDES[1]!, previous: null } }))).toContain('On this day · 2020 · six years ago');
    expect(agoWords(2025, NOW)).toBe('a year ago');
    expect(countWords(42)).toBe('forty-two');
    // The family in it are matched by the name the wall calls them; someone outside the family is named only.
    expect(captionPeople(SLIDES[0]!, PEOPLE).map((person) => person.id)).toEqual(['u-mama', 'u-cora']);
    expect(leadCaption(SLIDES[0]!, NOW)).toEqual({ who: 'Mama, Cora and Wren', when: 'November 22, 2018 · eight years ago · Fernhill' });
  });

  test('names: the caption is the Pensieve\'s own names, and the wall\'s one name rule gives an outsider her first name only', () => {
    const names = new Map([['p-mama', 'Mama']]);
    const item = { people: [{ id: 'p-mama', name: 'Mama Testfamily' }, { id: 'p-wren', name: 'Wren Q. Outsider' }] } as never;
    expect(wallPeople(item, names)).toEqual(['Mama', 'Wren']);
    // The screen adds no name of its own: what it prints is the slide's list, and nothing reads another name source.
    const code = frontFiles().map(source).join('\n');
    expect(code).not.toMatch(/immichName|\/api\/m\/pensieve\/people|pensieve_people/);
    expect(source(`${FRONT_DIR}/AmbientView.tsx`)).toContain('shown.people.length ? inWords(shown.people) : null');
  });

  test('the glance card: what is next, tonight\'s dinner, the nearest countdown, the note and the kids\' rings, one at a time', () => {
    const list = glances(panel(), NOW, null);
    expect(list.map((glance) => glance.kind)).toEqual(['next', 'dinner', 'countdown', 'note', 'tasks']);
    // What is next is the Today card's own rule: only events still to come, the next first, and the one after it.
    expect(list[0]).toEqual({ kind: 'next', time: clock(at(60)), title: "Cora's piano lesson", now: false, then: `${clock(at(120))} · Delia and Mama swim` });
    expect(list[1]).toEqual({ kind: 'dinner', dish: 'Potato soup' });
    expect(list[2]).toMatchObject({ kind: 'countdown', countdown: { id: 'c1', label: 'Lake trip', words: '4 days' } });
    expect(list[3]).toMatchObject({ kind: 'note' });
    const rings = list[4]!.kind === 'tasks' ? list[4]!.rings : [];
    expect(rings).toHaveLength(6);
    expect(rings.find((ring) => ring.name === 'Cora')?.words).toBe('All done!');
    // The card turns through them, round and round, one dot lit for the one shown.
    expect(glanceAt(list, 0).glance.kind).toBe('next');
    expect(glanceAt(list, 6)).toMatchObject({ index: 1, glance: { kind: 'dinner' } });
    expect(GLANCE_MS).toBeGreaterThanOrEqual(8_000);
    expect(GLANCE_MS).toBeLessThanOrEqual(10_000);
    const html = draw();
    const words = text(html);
    expect(words).toContain(`Up next · ${clock(at(60))}`);
    expect(words).toContain("Cora's piano lesson");
    expect(words).toContain(`Then: ${clock(at(120))} · Delia and Mama swim`);
    expect(words).not.toContain('Lunch out');
    expect(html.match(/<i data-on="true"/g)?.length).toBe(1);
    expect(html.match(/class="wall-amb-dots"[^>]*>(<i[^>]*><\/i>)+/)?.[0].match(/<i/g)?.length).toBe(5);
  });

  test('a day with less on the board: only what is there turns, and a bare board says so once', () => {
    const countdownOnly = panel({ blocks: { calendar: calendar([], { countdowns: [{ id: 'c1', label: 'Lake trip', date: '2026-11-26', days_left: 4, words: '4 days', auto: false }] }), grocery: { items: [] }, owlery: { flights: [], broadcasts: [], note: null }, tasks: undefined } });
    expect(glances(countdownOnly, NOW, null).map((glance) => glance.kind)).toEqual(['countdown']);
    const one = draw({ panel: countdownOnly });
    expect(text(one)).toContain('Lake trip in 4 days');
    expect(one, 'one thing needs no dots').not.toContain('wall-amb-dots');
    const bare = panel({ blocks: { calendar: calendar([]), grocery: { items: [] }, owlery: { flights: [], broadcasts: [], note: null }, tasks: undefined } });
    expect(glances(bare, NOW, null)).toEqual([{ kind: 'quiet' }]);
    expect(text(draw({ panel: bare }))).toContain('Nothing else on the board today');
  });

  test('timer shows: a running timer takes the glance card over with its name and time left', () => {
    const timer: TimerFront = { id: 't1', label: 'Cookies timer', short: 'Cookies', secondsLeft: 462, clock: '7:42', totalSeconds: 720, share: 36, soon: false };
    const html = draw({ timers: [timer, { ...timer, id: 't2', label: 'Pasta timer', short: 'Pasta', clock: '15:00' }] });
    const words = text(html);
    expect(words).toContain('Timer · Cookies timer');
    expect(words).toContain('7:42 left');
    expect(words).toContain('+1 more running');
    expect(html).toContain('data-urgent="true"');
    expect(words).not.toContain("Cora's piano lesson");
  });

  test('lost the house: it says so, shows no weather and no calendar, and never shows yesterday\'s board as today\'s', () => {
    const lost = text(draw({ lost: 'Lost the house · last heard 2:10 PM', photo: { shown: null, previous: null } }));
    expect(lost).toContain('Lost the house · last heard 2:10 PM');
    expect(lost).not.toContain('61°');
    expect(lost).not.toContain("Cora's piano lesson");
    expect(glances(panel(), NOW, 'Lost the house').map((glance) => glance.kind)).not.toContain('next');
    // A calendar out of step is left out rather than shown stale.
    const stale = panel({ blocks: { calendar: calendar([event('b', "Cora's piano lesson", 60)], { stale: true }) } });
    expect(glances(stale, NOW, null).map((glance) => glance.kind)).not.toContain('next');
    // Yesterday's panel, through the wall's one day rule: no event, no dinner, no rings from it.
    const yesterday = todaysPanel(panel({ today: new Date(NOW.getTime() - 86_400_000).toISOString() }), NOW);
    const kinds = glances(yesterday, NOW, null).map((glance) => glance.kind);
    expect(kinds).not.toContain('next');
    expect(kinds).not.toContain('dinner');
    expect(kinds).not.toContain('tasks');
    expect(dayAhead(calendar([event('b', 'x', 60)], { date: '2026-11-21' }), NOW).rows).toEqual([]);
  });

  test('photographs: still photos only, each in turn, skipping one that would not load; no photos shows the look\'s own ground', () => {
    expect(ambientPhoto(SLIDES, 0, new Map(), T0)).toBe(SLIDES[0]!);
    expect(ambientPhoto(SLIDES, 4, new Map(), T0)).toBe(SLIDES[1]!);
    const failed = withFailure(new Map(), SLIDES[1]!.src, T0);
    expect(ambientPhoto(SLIDES, 1, failed, T0 + 1_000)).toBe(SLIDES[2]!);
    let all = new Map<string, number>();
    for (const slide of SLIDES) all = new Map(withFailure(all, slide.src, T0));
    expect(ambientPhoto(SLIDES, 0, all, T0 + 1_000)).toBeNull();
    expect(ambientPhoto([], 0, new Map(), T0)).toBeNull();
    expect(AMBIENT_PHOTO_MS).toBeLessThanOrEqual(60_000);
    // The whole photograph shows, over a blurred copy of itself; the last one stays under the next while it fades in.
    const html = draw({ photo: { shown: SLIDES[1]!, previous: SLIDES[0]! } });
    expect(html.match(/class="wall-amb-fit"/g)?.length).toBe(2);
    expect(html).toContain('data-amb-photo="under"');
    expect(html).toContain('data-amb-photo="coming"');
    expect(html.indexOf(SLIDES[0]!.src)).toBeLessThan(html.indexOf(SLIDES[1]!.src));
    // No video, no Live Photo: nothing moves but the still's slow drift.
    expect(frontFiles().map(source).join('\n')).not.toMatch(/<video|motion\//);
    const none = draw({ photo: { shown: null, previous: null } });
    expect(none).toContain('data-amb="ground"');
    expect(none).toContain('data-amb-photos="false"');
    expect(text(none)).toContain('No family photos from this day yet');
    expect(none).not.toContain('<img class="wall-amb-fit"');
  });

  test('kind to a kitchen wall: the words drift a few pixels, the evening dims the photo, and motion waits for no-preference', () => {
    for (const [x, y] of DRIFT_SPOTS) { expect(Math.abs(x)).toBeLessThanOrEqual(12); expect(Math.abs(y)).toBeLessThanOrEqual(12); }
    expect(isEvening(NOW)).toBe(false);
    expect(isEvening(new Date('2026-11-23T02:00:00Z'))).toBe(true); // 8 PM in the house
    expect(draw({ now: new Date('2026-11-23T02:00:00Z') })).toContain('data-evening="true"');
    const css = source(`${FRONT_DIR}/wall-ambient.css`);
    const guarded = [...css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n')
      + [...css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{([^\n]*)\}/g)].map((m) => m[1]).join('\n');
    expect(guarded).toContain('animation: wall-amb-drift');
    expect(guarded).toContain('transition: transform 3s ease');
    expect(css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\}\n\}|@media \(prefers-reduced-motion: no-preference\) \{[^\n]*\}/g, '')).not.toMatch(/wall-amb-drift \d|transition:/);
  });

  test('every look dresses it with its own tokens, and a look may add a frame in CSS alone', () => {
    const css = source(`${FRONT_DIR}/wall-ambient.css`);
    for (const look of [':root[data-theme="workshop"] .wall-amb-frame', ':root[data-theme^="christmas"] .wall-amb-frame', ':root[data-theme="halloween"] .wall-amb-frame']) {
      expect(css, look).toContain(look);
    }
    // The card is painted on the look's surface, so its words take the card ink; the words on the photo take the ground's.
    expect(css).toMatch(/\.wall-amb-glance \{[^}]*background: color-mix\(in srgb, var\(--surface\)[^}]*color: var\(--ink\);/);
    expect(css).toMatch(/\.wall-amb \{[^}]*color: var\(--on-bg\);/);
    expect(css).not.toMatch(/--news/);
  });
});

describe('the wall\'s rules on the page', () => {
  test('no text under 20 px, no colour literal, no colour transition, and the guards\' words kept out', () => {
    const css = source(`${FRONT_DIR}/wall-ambient.css`) + source('client/src/screens/wall-settings/night-hours.css');
    const sizes = [...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    expect(sizes.length, 'the corpus has sizes').toBeGreaterThan(20);
    expect(sizes.filter((size) => size < 20)).toEqual([]);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    expect(css).not.toMatch(/transition:[^;]*(background|color|border|fill|stroke)/);
    expect(css).not.toMatch(/cycle|period|pms/i);
    for (const file of [...frontFiles(), 'client/src/screens/wall-settings/NightHoursSection.tsx']) {
      expect(source(file), file).not.toMatch(/\bcycle\b|PMS|\.style\.visibility = /);
    }
  });

  test('the photograph is the one memory the screen draws, from the panel\'s own Pensieve slides only', () => {
    const drawing = frontFiles().filter((file) => /<img\b/.test(source(file))).sort();
    expect(drawing).toEqual([`${FRONT_DIR}/AmbientView.tsx`]);
    expect(source('test/wall-memories.test.tsx')).toContain("'wall/front/AmbientView.tsx'");
    // Every photograph it draws is a slide's own panel address: an address from anywhere else is never drawn.
    const odd = panel({ blocks: { pensieve: { status: 'ok', asOf: null, slides: [...SLIDES, { ...SLIDES[0]!, src: 'https://elsewhere.example/x.jpg' }], people: PEOPLE } } });
    expect(ambientSlides(odd).map((slide) => slide.src)).toEqual(SLIDES.map((slide) => slide.src));
  });
});
