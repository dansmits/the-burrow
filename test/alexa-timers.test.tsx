/**
 * Alexa's timers on the wall (approved mockup var/mockup-alexa-timers.html):
 * server/modules/map/echo-timers.ts, the wall's timers model and list, the
 * repeating alarm on the parents' Echo, and Settings › Timers' Alexa timers.
 *
 * No Home Assistant is reached: every house here is a fake.
 */
import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import type { HAState, HomeAssistantClient } from '../server/ha.ts';
import { sha256 } from '../server/lib/ids.ts';
import { echoTimers, echoTimerSources } from '../server/modules/map/echo-timers.ts';
import {
  ANNOUNCE_REPEAT_MS, announceDone, createTimersPanelApi, doneLine, exportTimers, readTimerSettings, restoreTimers, startTimer,
  stopTimers, TIMERS_EXPORT_PATH, wallTimers,
} from '../server/modules/map/timers.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { initialTimersState, shownTimers, timersHoldReload, timersStep, type ServerTimer, type TimersState } from '../client/src/wall/timers/model.ts';
import { timersFront } from '../client/src/wall/timers/front.ts';
import { TimerPillsView, TimersLayerView } from '../client/src/wall/timers/Timers.tsx';
import { hiddenAfter } from '../client/src/screens/settings/TimersSection.tsx';

const T0 = Date.parse('2026-12-17T19:38:00.000Z');
const ECHO = 'notify.kitchen_announce';

function state(entity_id: string, value: string, name: string, changed = new Date(T0).toISOString()): HAState {
  return { entity_id, state: value, attributes: { device_class: 'timestamp', friendly_name: name }, last_changed: changed };
}

/** A house with the given states, and a log of every Alexa command and announcement sent to it. */
function fakeHouse(states: HAState[], refuse = false) {
  const sent: string[] = [];
  const ha = {
    getStates: () => states,
    alexaCommand: async (_actor: string, entity: string, command: string) => {
      sent.push(`${command} ${entity}`);
      return refuse ? { ok: false, reason: 'not_allowed', message: 'no' } : { ok: true };
    },
    announce: async (_actor: string, ids: string[], line: string) => { sent.push(`say ${ids.join(',')} ${line}`); return { ok: true }; },
  } as unknown as HomeAssistantClient;
  return { ha, sent };
}

const kitchen = (endsIn: number) => state('sensor.kitchen_next_timer', new Date(T0 + endsIn).toISOString(), 'Kitchen Next timer');

function house() {
  delete process.env.BURROW_WALL_NETS;
  const app = createApp(':memory:');
  seedUsers(app.db);
  const raw = `alexa_timers_${crypto.randomUUID().replaceAll('-', '')}`;
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), userId('Alex'), new Date().toISOString(), new Date(Date.now() + 60_000).toISOString(), 'alexa-timers-test');
  return { app, parent: `${COOKIE}=${raw}` };
}

describe('an Echo\'s timer, read from its next-timer sensor', () => {
  test('named for its room, its length from when the sensor took that end; none when unavailable or done', () => {
    const { ha } = fakeHouse([
      kitchen(272_000),
      state('sensor.living_room_next_timer', 'unavailable', 'Living Room Next timer'),
      state('sensor.guest_room_next_timer', new Date(T0 - 1_000).toISOString(), 'Guest Room Next timer'),
      state('sensor.kitchen_next_alarm', new Date(T0 + 60_000).toISOString(), 'Kitchen Next alarm'),
    ]);
    expect(echoTimers(ha, [], T0 + 12_000)).toEqual([
      { id: 'echo:kitchen', name: 'Kitchen', total_seconds: 272, seconds_left: 260, ends_at: T0 + 272_000 },
    ]);
    expect(echoTimers(ha, ['kitchen'], T0)).toEqual([]);
    expect(echoTimers(undefined, [], T0)).toEqual([]);
    expect(echoTimerSources(ha).map((one) => one.name)).toEqual(['Guest Room', 'Kitchen', 'Living Room']);
  });

  test('the wall reads them beside its own timers', () => {
    const { app } = house();
    const { ha } = fakeHouse([kitchen(272_000)]);
    startTimer(app.db, 'echo_test_0001', 720, 'Pizza', T0);
    const read = wallTimers(app.db, T0, ha);
    expect(read.timers.map((t) => t.name)).toEqual(['Pizza']);
    expect(read.echo_timers.map((t) => t.id)).toEqual(['echo:kitchen']);
  });
});

describe('Dismiss on an Echo\'s timer asks that Echo to cancel it', () => {
  async function cancel(ha: HomeAssistantClient, timerId: string, at = T0) {
    const { app } = house();
    const api = createTimersPanelApi({ wallAllowed: () => true, now: () => at, homeAssistant: async () => ha });
    const req = new Request('http://burrow.local/api/panel/m/map/timer-cancel', { method: 'POST' });
    const body = { id: 'req_echo_00000001', timer_id: timerId };
    const answer = await api({ db: app.db, req, ip: '127.0.0.1', method: 'POST', subPath: '/timer-cancel', body: (async () => body) as never });
    const audited = app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'map.panel.timer.cancel'").get()!.n;
    return { answer: answer!, audited, app };
  }

  test('it says "cancel the timer" to that Echo, and the wall leaves the timer out while the Echo answers', async () => {
    const states = [kitchen(272_000)];
    const { ha, sent } = fakeHouse(states);
    const { answer, audited, app } = await cancel(ha, 'echo:kitchen');
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: true, stopped: 1 });
    expect(sent).toEqual(['cancel_timer sensor.kitchen_next_timer']);
    expect(audited).toBe(1);
    expect(wallTimers(app.db, T0 + 1_000, ha).echo_timers).toEqual([]);
    // The Echo kept it (two timers: Alexa asked which): it is back once the wait is over.
    expect(wallTimers(app.db, T0 + 16_000, ha).echo_timers.map((t) => t.id)).toEqual(['echo:kitchen']);
  });

  test('an Echo that does not answer says so; a timer already gone stops nothing; a bad id is refused', async () => {
    expect((await cancel(fakeHouse([kitchen(300_000)], true).ha, 'echo:kitchen')).answer.status).toBe(502);
    const gone = fakeHouse([]);
    expect(await (await cancel(gone.ha, 'echo:kitchen')).answer.json()).toEqual({ ok: true, stopped: 0 });
    expect(gone.sent).toEqual([]);
    await expect(cancel(gone.ha, 'echo:Kitchen!')).rejects.toThrow();
  });
});

describe('a done wall timer rings on the parents\' Echo until it is stopped', () => {
  function picked(app: ReturnType<typeof createApp>, ring = 120) {
    app.db.run(`INSERT INTO map_timer_settings (id, announce_entity, ring_seconds, updated_at) VALUES (1, '${ECHO}', ${ring}, '2026-12-17T00:00:00.000Z')`);
  }
  const noWait = async () => undefined;

  test('the alarm sound, then its line, again every 20 seconds while it rings', async () => {
    const { app } = house();
    picked(app);
    const { ha, sent } = fakeHouse([]);
    startTimer(app.db, 'ring_echo_0001', 60, 'Pizza', 0);
    expect(await announceDone(app.db, ha, 60_000, noWait)).toBe(1);
    expect(await announceDone(app.db, ha, 70_000, noWait)).toBe(0);
    expect(await announceDone(app.db, ha, 60_000 + ANNOUNCE_REPEAT_MS, noWait)).toBe(1);
    expect(sent).toEqual([`alarm ${ECHO}`, `say ${ECHO} ${doneLine('Pizza')}`, `alarm ${ECHO}`, `say ${ECHO} ${doneLine('Pizza')}`]);
    const audits = app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'map.timer.announce'").get()!.n;
    expect(audits).toBe(1);
  });

  test('Stop on the wall ends it, and so does the ring length', async () => {
    const { app } = house();
    picked(app, 30);
    const { ha, sent } = fakeHouse([]);
    startTimer(app.db, 'ring_echo_0002', 60, 'Tea', 0);
    startTimer(app.db, 'ring_echo_0003', 60, 'Bath', 1);
    await announceDone(app.db, ha, 60_001, noWait);
    stopTimers(app.db, ['t_ring_echo_0002'], 70_000);
    await announceDone(app.db, ha, 80_001, noWait);
    expect(sent.filter((one) => one.startsWith('say'))).toEqual([`say ${ECHO} ${doneLine('Tea')}`, `say ${ECHO} ${doneLine('Bath')}`, `say ${ECHO} ${doneLine('Bath')}`]);
    // 30 seconds of ringing: no third ring at 100 s.
    expect(await announceDone(app.db, ha, 100_001, noWait)).toBe(0);
  });
});

describe('Settings › Timers: which Echos show their timers', () => {
  test('every Echo shows at first; a parent unticks one; bad lists are refused', async () => {
    const { app, parent } = house();
    expect(readTimerSettings(app.db).echo_hidden).toEqual([]);
    const put = (body: unknown) => app.fetch(new Request('http://burrow.local/api/m/map/timers/settings', {
      method: 'PUT', headers: { origin: 'http://burrow.local', host: 'burrow.local', 'content-type': 'application/json', cookie: parent }, body: JSON.stringify(body),
    }), '127.0.0.1');
    expect((await put({ echo_hidden: ['abby_s_room'] })).status).toBe(200);
    expect(readTimerSettings(app.db).echo_hidden).toEqual(['abby_s_room']);
    for (const bad of [['Abby'], ['a', 'a'], 'abby_s_room', Array.from({ length: 51 }, (_, i) => `e${i}`)]) {
      expect((await put({ echo_hidden: bad })).status).toBe(400);
    }
    const { ha } = fakeHouse([state('sensor.abby_s_room_next_timer', new Date(T0 + 60_000).toISOString(), "Abby's Room Next timer")]);
    expect(wallTimers(app.db, T0, ha).echo_timers).toEqual([]);
  });

  test('the choice is exported and restored; an export from before it restores with every Echo showing', async () => {
    const { app, parent } = house();
    await app.fetch(new Request('http://burrow.local/api/m/map/timers/settings', {
      method: 'PUT', headers: { origin: 'http://burrow.local', host: 'burrow.local', 'content-type': 'application/json', cookie: parent }, body: JSON.stringify({ echo_hidden: ['guest_room'] }),
    }), '127.0.0.1');
    const files = exportTimers(app.db);
    const other = house().app;
    restoreTimers(other.db, files);
    expect(readTimerSettings(other.db).echo_hidden).toEqual(['guest_room']);
    const old = JSON.parse(files[0]!.content as string) as Record<string, unknown>;
    delete old.echo_hidden;
    const older = house().app;
    restoreTimers(older.db, [{ path: TIMERS_EXPORT_PATH, content: JSON.stringify(old) }]);
    expect(readTimerSettings(older.db).echo_hidden).toEqual([]);
    expect(() => restoreTimers(older.db, [{ path: TIMERS_EXPORT_PATH, content: JSON.stringify({ ...old, echo_hidden: ['Bad!'] }) }])).toThrow();
  });

  test('ticking one Echo keeps the others as they were', () => {
    const page = { echo_timers: [{ echo: 'kitchen', name: 'Kitchen', on: true }, { echo: 'abby_s_room', name: "Abby's Room", on: false }] };
    expect(hiddenAfter(page, 'kitchen', false)).toEqual(['abby_s_room', 'kitchen']);
    expect(hiddenAfter(page, 'abby_s_room', true)).toEqual([]);
  });
});

describe('the wall shows an Echo\'s timer and never rings it', () => {
  const echo: ServerTimer = { id: 'echo:kitchen', name: 'Kitchen', total_seconds: 300, seconds_left: 272 };
  const pizza: ServerTimer = { id: 't_pizza_000001', name: 'Pizza', total_seconds: 720, seconds_left: 492 };
  const synced = (at: number, timers: ServerTimer[], echoes: ServerTimer[], from: TimersState = initialTimersState(at)) =>
    timersStep(from, { kind: 'sync', timers, ringSeconds: 120, echo: echoes }, at).state;

  test('with the wall\'s own, soonest first, in the pills, the list and the front', () => {
    const now = 1_000_000;
    const s = synced(now, [pizza], [echo]);
    expect(shownTimers(s).map((t) => t.id)).toEqual(['echo:kitchen', 't_pizza_000001']);
    expect(timersFront(s).running.map((t) => t.short)).toEqual(['Kitchen', 'Pizza']);
    const pills = renderToStaticMarkup(createElement(TimerPillsView, { state: s, onOpen: () => {}, onDismiss: () => {} }));
    expect(pills).toContain('data-echo="true"');
    expect(pills).toContain('wall-timer-alexa');
    const open = timersStep(s, { kind: 'open-list' }, now).state;
    const list = renderToStaticMarkup(createElement(TimersLayerView, {
      state: open, home: true, onStop: () => {}, onCloseList: () => {}, onPage: () => {}, onTouchList: () => {}, onCancel: () => {},
    }));
    expect(list).toContain('Running timers · 2');
    expect(list).toContain('on the Kitchen Echo');
    expect(list).toContain('Dismiss Kitchen timer');
    expect(list).toContain('An Alexa timer is asked to cancel on its own Echo.');
  });

  test('at zero it just goes: no done card, no hold on a reload', () => {
    const now = 1_000_000;
    const s = synced(now, [], [echo]);
    expect(timersHoldReload(s)).toBe(false);
    const after = timersStep(s, { kind: 'tick' }, now + 273_000).state;
    expect(after.ringing).toBeNull();
    expect(after.due).toEqual([]);
    expect(shownTimers(after)).toEqual([]);
  });

  test('a Dismiss takes it off at once; the next read brings it back if the Echo kept it', () => {
    const now = 1_000_000;
    const s = synced(now, [], [echo]);
    const off = timersStep(s, { kind: 'cancel', id: 'echo:kitchen' }, now).state;
    expect(shownTimers(off)).toEqual([]);
    expect(shownTimers(synced(now + 5_000, [], [{ ...echo, seconds_left: 267 }], off)).map((t) => t.id)).toEqual(['echo:kitchen']);
  });
});
