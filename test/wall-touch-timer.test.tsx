/**
 * The wall's timers, kept by the Burrow (approved mockup
 * var/mockup-timers.html): server/modules/map/timers.ts, the Timer sheet
 * (client/src/wall/timer-start/), the wall's timers model and list
 * (client/src/wall/timers/), and Wall settings → Timers.
 *
 * Every name here is made up.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import type { HomeAssistantClient } from '../server/ha.ts';
import { sha256 } from '../server/lib/ids.ts';
import {
  announceDone, cleanName, DEFAULT_QUICK_TIMERS, doneLine, exportTimers, readQuickTimers, readTimerSettings, restoreTimers,
  runningTimers, startTimer, TIMER_BURST, TIMER_PICTURES, TIMERS_EXPORT_PATH,
} from '../server/modules/map/timers.ts';
import { NOT_IN_THE_EXPORT } from '../server/restore-drill.ts';
import { seedUsers, userId } from '../server/seed.ts';
import * as control from '../client/src/wall/timer-start/TimerControl.tsx';
import { CLOSED, keptName, problemOf, problemWords, timerAnswer, timerTap, type TimerSheetState } from '../client/src/wall/timer-start/flow.ts';
import { lengthWords, pictureOf, TIMER_LENGTHS, typedName, type QuickTimer } from '../client/src/wall/timer-start/presets.ts';
import { TimerSheetView } from '../client/src/wall/timer-start/TimerSheet.tsx';
import { WallHeader } from '../client/src/wall/home/WallHeader.tsx';
import { wallPlacesOn } from '../client/src/wall/home/places.ts';
import { initialTimersState, timersStep, type ServerTimer, type TimersState } from '../client/src/wall/timers/model.ts';
import { TimersLayerView } from '../client/src/wall/timers/Timers.tsx';
import { quickId, ringWords } from '../client/src/screens/settings/TimersSection.tsx';
import { SETTINGS_SECTIONS } from '../client/src/screens/settings/sections.tsx';

const ROOT = join(import.meta.dir, '..');
const AT_THE_WALL = '127.0.0.1';
const AT_THE_STUDIO = '198.51.100.204';
const ECHO = 'notify.kitchen_echo_announce';

function cookieFor(app: ReturnType<typeof createApp>, name: string): string {
  const raw = `timers_${name.toLowerCase()}_${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), userId(name), at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'timers-test');
  return `${COOKIE}=${raw}`;
}

const ask = (app: ReturnType<typeof createApp>, path: string, init: { method?: string; body?: unknown; cookie?: string; ip?: string } = {}) => {
  const headers: Record<string, string> = { origin: 'http://burrow.local', host: 'burrow.local' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  return app.fetch(new Request(`http://burrow.local${path}`, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }), init.ip ?? AT_THE_WALL);
};

function house() {
  delete process.env.BURROW_WALL_NETS;
  const app = createApp(':memory:');
  seedUsers(app.db);
  return { app, parent: cookieFor(app, 'Alex'), child: cookieFor(app, 'Maya') };
}

let ids = 0;
const reqId = () => `req_${(ids += 1).toString().padStart(8, '0')}`;
const start = (app: ReturnType<typeof createApp>, body: Record<string, unknown>, ip?: string) =>
  ask(app, '/api/panel/m/map/timer-start', { method: 'POST', body: { id: reqId(), ...body }, ip });

// ---------------------------------------------------------------- the wall's routes

describe('the Burrow keeps the wall\'s timers', () => {
  test('the header draws the Timer control', () => {
    expect(control.READY).toBe(true);
    const header = renderToStaticMarkup(createElement(WallHeader, { now: new Date('2026-12-15T20:30:00Z'), lost: null, places: wallPlacesOn() }));
    expect(header).toContain('data-timer-start="button"');
  });

  test('a start with no Home Assistant at all is counted, listed and read back by the wall', async () => {
    const { app } = house();
    const answer = await start(app, { seconds: 720, name: 'Pizza' });
    expect(answer.status).toBe(200);
    const read = await (await ask(app, '/api/panel/m/map/timers')).json() as { timers: ServerTimer[]; quick: QuickTimer[]; ring_seconds: number };
    expect(read.timers).toHaveLength(1);
    expect(read.timers[0]).toMatchObject({ name: 'Pizza', total_seconds: 720 });
    expect(read.timers[0]!.id.startsWith('t_')).toBe(true);
    expect(read.quick).toEqual(DEFAULT_QUICK_TIMERS.map((one) => ({ ...one })));
    expect(read.ring_seconds).toBe(120);
  });

  test('outside the wall\'s addresses, or through the public door, every timer route is a 404', async () => {
    const { app } = house();
    expect((await ask(app, '/api/panel/m/map/timers', { ip: AT_THE_STUDIO })).status).toBe(404);
    expect((await start(app, { seconds: 60, name: null }, AT_THE_STUDIO)).status).toBe(404);
    const proxied = await app.fetch(new Request('http://burrow.local/api/panel/m/map/timers', { headers: { 'cf-connecting-ip': '203.0.113.9' } }), AT_THE_WALL);
    expect(proxied.status).toBe(404);
  });

  test('the same request twice starts one timer', async () => {
    const { app } = house();
    const body = { id: 'same_request_0001', seconds: 300, name: null };
    await ask(app, '/api/panel/m/map/timer-start', { method: 'POST', body });
    await ask(app, '/api/panel/m/map/timer-start', { method: 'POST', body });
    expect(runningTimers(app.db, Date.now())).toHaveLength(1);
  });

  test('a custom name is words only, at most 24 letters; a length is 1 second to 24 hours', async () => {
    const { app } = house();
    for (const body of [
      { seconds: 60, name: '🍕 time' }, { seconds: 60, name: 'x'.repeat(25) }, { seconds: 60, name: '' }, { seconds: 0, name: null },
      { seconds: 86_401, name: null }, { seconds: 1.5, name: null }, { seconds: 60, name: 'ok', extra: 1 },
    ]) expect((await start(app, body)).status).toBe(400);
    expect((await start(app, { seconds: 60, name: 'Pancakes flip' })).status).toBe(200);
    expect(cleanName('  Mom\'s   tea ')).toBe('Mom\'s tea');
    expect(cleanName('a​b')).toBeNull();
  });

  test('the audit says the length and whether it was named, never the name', async () => {
    const { app } = house();
    await start(app, { seconds: 60, name: 'Secret cake' });
    const rows = app.db.query<{ meta: string }, []>("SELECT meta FROM audit_log WHERE action = 'map.panel.timer.start'").all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.meta).not.toContain('Secret');
    expect(JSON.parse(rows[0]!.meta)).toMatchObject({ seconds: 60, named: true, outcome: 'started' });
  });

  test('Dismiss stops one early; Stop takes the done card\'s timers; both are audited', async () => {
    const { app } = house();
    const a = await (await start(app, { seconds: 600, name: 'Laundry' })).json() as { timer: ServerTimer };
    const b = await (await start(app, { seconds: 900, name: null })).json() as { timer: ServerTimer };
    const cancel = await ask(app, '/api/panel/m/map/timer-cancel', { method: 'POST', body: { id: reqId(), timer_id: a.timer.id } });
    expect(await cancel.json()).toEqual({ ok: true, stopped: 1 });
    expect(runningTimers(app.db, Date.now()).map((t) => t.id)).toEqual([b.timer.id]);
    const stop = await ask(app, '/api/panel/m/map/timer-stop', { method: 'POST', body: { id: reqId(), timer_ids: [b.timer.id] } });
    expect(await stop.json()).toEqual({ ok: true, stopped: 1 });
    expect(runningTimers(app.db, Date.now())).toEqual([]);
    expect((await ask(app, '/api/panel/m/map/timer-cancel', { method: 'POST', body: { id: reqId(), timer_id: 'not a timer' } })).status).toBe(400);
    const actions = app.db.query<{ action: string }, []>("SELECT action FROM audit_log WHERE action LIKE 'map.panel.timer.%' ORDER BY id").all().map((row) => row.action);
    expect(actions).toEqual(['map.panel.timer.start', 'map.panel.timer.start', 'map.panel.timer.cancel', 'map.panel.timer.stop']);
  });

  test('a child pressing every button starts a few, then the wall waits a moment', async () => {
    const { app } = house();
    const codes: number[] = [];
    for (let i = 0; i < TIMER_BURST + 2; i += 1) codes.push((await start(app, { seconds: 60, name: null })).status);
    expect(codes.filter((code) => code === 200)).toHaveLength(TIMER_BURST);
    expect(codes.slice(TIMER_BURST)).toEqual([429, 429]);
  });

  test('a done timer is listed with nothing left until its ring ends, then let go', () => {
    const { app } = house();
    const at = 1_000_000_000;
    startTimer(app.db, 'ring_test_0001', 60, 'Tea', at);
    expect(runningTimers(app.db, at + 61_000)[0]).toMatchObject({ name: 'Tea', seconds_left: 0 });
    expect(runningTimers(app.db, at + 60_000 + 121_000)).toEqual([]);
  });
});

// ---------------------------------------------------------------- the announcer

describe('a done timer is said on the parent\'s Echo', () => {
  function fakeHouse() {
    const said: { ids: string[]; line: string }[] = [];
    const ha = { announce: async (_actor: string, ids: string[], line: string) => { said.push({ ids, line }); return { ok: true as const }; } } as unknown as HomeAssistantClient;
    return { ha, said };
  }

  test('with no Echo picked it is marked and nothing is said', async () => {
    const { app } = house();
    const { ha, said } = fakeHouse();
    startTimer(app.db, 'announce_0001', 60, 'Pizza', 0);
    expect(await announceDone(app.db, ha, 61_000)).toBe(0);
    expect(said).toEqual([]);
  });

  test('with an Echo picked it is said once, by its name; an old one is never said', async () => {
    const { app, parent } = house();
    app.db.run(`INSERT INTO map_timer_settings (id, announce_entity, ring_seconds, updated_at) VALUES (1, '${ECHO}', 120, '2026-12-15T00:00:00.000Z')`);
    void parent;
    const { ha, said } = fakeHouse();
    startTimer(app.db, 'announce_0002', 60, 'Pizza', 0);
    startTimer(app.db, 'announce_0003', 60, null, 0);
    startTimer(app.db, 'announce_0004', 10, 'Stale', -120_000);
    expect(await announceDone(app.db, ha, 61_000)).toBe(2);
    expect(await announceDone(app.db, ha, 62_000)).toBe(0);
    expect(said.map((one) => one.line)).toEqual([doneLine('Pizza'), doneLine(null)]);
    expect(said[0]!.ids).toEqual([ECHO]);
    expect(doneLine('Pizza')).toBe('The Pizza timer is done.');
  });
});

// ---------------------------------------------------------------- the parents' page

describe('Wall settings → Timers', () => {
  test('the section is on the Settings page, under The screen', () => {
    const section = SETTINGS_SECTIONS.find((one) => one.id === 'timers');
    expect(section).toMatchObject({ ready: true, group: 'screen', label: 'Timers' });
  });

  test('a house that never chose gets the defaults, and exports nothing', async () => {
    const { app, parent } = house();
    const page = await (await ask(app, '/api/m/map/timers', { cookie: parent })).json() as { quick: QuickTimer[]; settings: unknown; max: number };
    expect(page.quick).toHaveLength(9);
    expect(page.settings).toEqual({ announce_entity: null, ring_seconds: 120, echo_hidden: [] });
    expect(page.max).toBe(9);
    expect(exportTimers(app.db)).toEqual([]);
  });

  test('a parent saves the list; the wall reads it; a child may not', async () => {
    const { app, parent, child } = house();
    const quick = [{ id: 'pizza', name: 'Pizza', picture: 'shop/pizza', seconds: 720 }, { id: 'tea', name: 'Tea', picture: 'mark/timer', seconds: 240 }];
    expect((await ask(app, '/api/m/map/timers/quick', { method: 'PUT', cookie: child, body: { quick } })).status).toBeGreaterThanOrEqual(400);
    expect((await ask(app, '/api/m/map/timers/quick', { method: 'PUT', cookie: parent, body: { quick } })).status).toBe(200);
    const wall = await (await ask(app, '/api/panel/m/map/timers')).json() as { quick: QuickTimer[] };
    expect(wall.quick).toEqual(quick);
    const empty = await ask(app, '/api/m/map/timers/quick', { method: 'PUT', cookie: parent, body: { quick: [] } });
    expect((await empty.json() as { quick: unknown[] }).quick).toEqual([]);
  });

  test('a bad list is refused and changes nothing', async () => {
    const { app, parent } = house();
    const one = { id: 'pizza', name: 'Pizza', picture: 'shop/pizza', seconds: 720 };
    for (const quick of [
      Array.from({ length: 10 }, (_, i) => ({ ...one, id: `p${i}` })), [one, one], [{ ...one, picture: 'shop/rocket' }],
      [{ ...one, seconds: 90 }], [{ ...one, seconds: 30 }], [{ ...one, name: '' }], [{ ...one, extra: true }], 'pizza',
    ]) expect((await ask(app, '/api/m/map/timers/quick', { method: 'PUT', cookie: parent, body: { quick } })).status).toBe(400);
    expect(readQuickTimers(app.db)).toEqual(DEFAULT_QUICK_TIMERS.map((q) => ({ ...q })));
  });

  test('the ring length is a choice; an Echo must be one the house has; the first change keeps the defaults', async () => {
    const { app, parent } = house();
    expect((await ask(app, '/api/m/map/timers/settings', { method: 'PUT', cookie: parent, body: { ring_seconds: 45 } })).status).toBe(400);
    expect((await ask(app, '/api/m/map/timers/settings', { method: 'PUT', cookie: parent, body: { announce_entity: ECHO } })).status).toBe(400);
    expect((await ask(app, '/api/m/map/timers/settings', { method: 'PUT', cookie: parent, body: { ring_seconds: 300 } })).status).toBe(200);
    expect(readTimerSettings(app.db)).toEqual({ announce_entity: null, ring_seconds: 300, echo_hidden: [] });
    expect(readQuickTimers(app.db)).toHaveLength(9);
  });

  test('export and restore carry the list and the settings; running timers are not exported', async () => {
    const { app, parent } = house();
    await ask(app, '/api/m/map/timers/quick', { method: 'PUT', cookie: parent, body: { quick: [{ id: 'tea', name: 'Tea', picture: 'mark/timer', seconds: 240 }] } });
    await ask(app, '/api/m/map/timers/settings', { method: 'PUT', cookie: parent, body: { ring_seconds: 60 } });
    const files = exportTimers(app.db);
    expect(files.map((file) => file.path)).toEqual([TIMERS_EXPORT_PATH]);
    const other = house().app;
    restoreTimers(other.db, files);
    expect(readQuickTimers(other.db)).toEqual([{ id: 'tea', name: 'Tea', picture: 'mark/timer', seconds: 240 }]);
    expect(readTimerSettings(other.db)).toEqual({ announce_entity: null, ring_seconds: 60, echo_hidden: [] });
    expect(exportTimers(other.db)).toEqual(files);
    expect(NOT_IN_THE_EXPORT.map_timers).toBeDefined();
    expect(() => restoreTimers(other.db, [{ path: TIMERS_EXPORT_PATH, content: '{"quick":[]}' }])).toThrow();
  });

  test('every picture a quick timer may wear is a kit file', () => {
    for (const picture of TIMER_PICTURES) expect(existsSync(join(ROOT, 'client/public/wall/kit', `${picture}.svg`)), picture).toBe(true);
    for (const quick of DEFAULT_QUICK_TIMERS) expect(TIMER_PICTURES as readonly string[]).toContain(quick.picture);
  });

  test('the page\'s words and new ids', () => {
    expect(ringWords(30)).toBe('30 seconds');
    expect(ringWords(60)).toBe('1 minute');
    expect(ringWords(300)).toBe('5 minutes');
    expect(quickId('Pizza night!', ['pizza-night'])).toBe('pizza-night-2');
    expect(quickId('🍕', [])).toBe('timer');
  });
});

// ---------------------------------------------------------------- the sheet

const QUICK: QuickTimer[] = [{ id: 'pizza', name: 'Pizza', picture: 'shop/pizza', seconds: 720 }, { id: 'bath', name: 'Bath', picture: 'task/bath', seconds: 1200 }];
const open = (): TimerSheetState => timerTap(CLOSED, { kind: 'open' }).state;

describe('the Timer sheet', () => {
  test('one tap on a quick timer starts it by its name and length', () => {
    expect(timerTap(open(), { kind: 'quick', name: 'Pizza', seconds: 720 }).start).toEqual({ seconds: 720, name: 'Pizza' });
  });

  test('a plain length or typed minutes start a timer with no name', () => {
    for (const minutes of TIMER_LENGTHS) expect(timerTap(open(), { kind: 'length', minutes }).start).toEqual({ seconds: minutes * 60, name: null });
    expect(timerTap(open(), { kind: 'length', minutes: 7 }).start).toBeUndefined();
    const typed = timerTap(open(), { kind: 'typed', value: '12' }).state;
    expect(timerTap(typed, { kind: 'start-typed' }).start).toEqual({ seconds: 720, name: null });
  });

  test('Custom: type a name on the keyboard, tap a length, and it starts', () => {
    let state = timerTap(open(), { kind: 'custom' }).state;
    expect(state.mode).toBe('custom');
    expect(timerTap(state, { kind: 'custom-length', minutes: 10 }).start).toBeUndefined();
    state = timerTap(state, { kind: 'name', value: 'pancakes flip' }).state;
    expect(timerTap(state, { kind: 'custom-length', minutes: 10 }).start).toEqual({ seconds: 600, name: 'Pancakes flip' });
    expect(timerTap(state, { kind: 'back' }).state.mode).toBe('pick');
    expect(keptName('a'.repeat(30))).toHaveLength(24);
    expect(keptName('Tea 🍵 now')).toBe('Tea now');
    expect(typedName('  tea   time ')).toBe('Tea time');
  });

  test('nothing starts while a start is on its way; the answer closes it or says why', () => {
    const sending = timerTap(open(), { kind: 'length', minutes: 5 }).state;
    expect(timerTap(sending, { kind: 'length', minutes: 5 }).start).toBeUndefined();
    expect(timerAnswer(sending, { kind: 'answer', ok: true })).toEqual(CLOSED);
    expect(timerAnswer(sending, { kind: 'answer', ok: false, problem: 'too_many' }).problem).toBe('too_many');
    expect(problemOf(404, undefined)).toBe('away');
    expect(problemOf(429, 'too_many')).toBe('too_many');
    expect(problemOf(500, undefined)).toBe('failed');
    for (const problem of ['away', 'too_many', 'failed'] as const) expect(problemWords(problem)).not.toContain('Hey');
  });

  test('the sheet draws the house\'s quick timers, Custom and the running count; Custom draws the keyboard', () => {
    const noop = () => {};
    const pick = renderToStaticMarkup(createElement(TimerSheetView, { state: open(), quick: QUICK, running: 3, onTap: noop, onRunning: noop, onTouch: noop }));
    expect(pick).toContain('data-quick="pizza"');
    expect(pick).toContain('12 min');
    expect(pick).toContain('data-timer-start="custom"');
    expect(pick).toContain('Running timers');
    expect(pick).toContain('>3<');
    const custom = renderToStaticMarkup(createElement(TimerSheetView, { state: { ...open(), mode: 'custom', name: 'Tea' }, quick: QUICK, running: 0, onTap: noop, onRunning: noop, onTouch: noop }));
    expect(custom).toContain('data-timer-start="keyboard"');
    expect(custom).toContain('data-key="Q"');
    expect(custom).toContain('“Tea” starts the moment you tap a length.');
    expect(lengthWords(120)).toBe('2 hours');
    expect(pictureOf('shop/pizza')).toEqual({ place: 'shop', name: 'pizza' });
    expect(pictureOf('../etc')).toBeNull();
  });
});

// ---------------------------------------------------------------- the wall's model and list

const step = (state: TimersState, input: Parameters<typeof timersStep>[1], now: number) => timersStep(state, input, now).state;
const server = (id: string, name: string | null, total: number, left: number): ServerTimer => ({ id, name, total_seconds: total, seconds_left: left });

describe('the wall reads the Burrow\'s timers', () => {
  test('a new one is added with its "Timer set" card; the ring length is the house\'s', () => {
    const state = step(initialTimersState(0), { kind: 'sync', timers: [server('t_a', 'pizza', 720, 720)], ringSeconds: 60 }, 1_000);
    expect(state.timers.map((t) => t.name)).toEqual(['Pizza']);
    expect(state.pop?.timer.id).toBe('t_a');
    expect(state.ringLimitMs).toBe(60_000);
  });

  test('at its zero a Burrow timer rings at once, with no feed to wait for', () => {
    let state = step(initialTimersState(0), { kind: 'sync', timers: [server('t_a', 'tea', 60, 60)], ringSeconds: 120 }, 0);
    state = step(state, { kind: 'tick' }, 60_000);
    expect(state.ringing?.timers.map((t) => t.id)).toEqual(['t_a']);
    expect(state.due).toEqual([]);
  });

  test('one dismissed elsewhere goes; one this wall stopped never comes back from a stale read', () => {
    let state = step(initialTimersState(0), { kind: 'sync', timers: [server('t_a', null, 600, 600), server('t_b', null, 900, 900)], ringSeconds: 120 }, 0);
    state = step(state, { kind: 'sync', timers: [server('t_b', null, 900, 890)], ringSeconds: 120 }, 10_000);
    expect(state.timers.map((t) => t.id)).toEqual(['t_b']);
    state = step(state, { kind: 'cancel', id: 't_b' }, 11_000);
    state = step(state, { kind: 'sync', timers: [server('t_b', null, 900, 889)], ringSeconds: 120 }, 11_500);
    expect(state.timers).toEqual([]);
  });

  test('the list opens with no timers and says so; Dismiss is for the Burrow\'s timers', () => {
    const noop = () => {};
    const empty = step(initialTimersState(0), { kind: 'open-list' }, 0);
    const none = renderToStaticMarkup(createElement(TimersLayerView, { state: empty, home: true, onStop: noop, onCloseList: noop, onPage: noop, onTouchList: noop, onNew: noop }));
    expect(none).toContain('No timers running');
    expect(none).toContain('data-timers="empty-start"');
    let full = step(initialTimersState(0), { kind: 'sync', timers: [server('t_a', 'pizza', 720, 500)], ringSeconds: 120 }, 0);
    full = step(full, { kind: 'frame', raw: JSON.stringify({ event: 'timer_ticking', data: { id: 'voice1', name: 'eggs', total_seconds: 300, seconds_left: 300 } }) }, 0);
    full = step(full, { kind: 'open-list' }, 0);
    const html = renderToStaticMarkup(createElement(TimersLayerView, { state: full, home: true, onStop: noop, onCloseList: noop, onPage: noop, onTouchList: noop, onNew: noop }));
    expect(html).toContain('Running timers · 2');
    expect(html.match(/data-timers="cancel"/g)).toHaveLength(1);
    expect(html).toContain('Dismiss Pizza timer');
    expect(html).toContain('>Pizza timer<');
    expect(html).toContain('set by voice');
    expect(html).toContain('+ New timer');
  });
});
