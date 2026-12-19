/**
 * The wall's intercom (approved mockup wall-next, frame D, 2026-12-15): the
 * narrow Home Assistant door, the wall-only routes, and the sheet's words.
 * Its Echos are found in Home Assistant and picked in Wall settings → Intercom
 * (approved mockup var/mockup-intercom-settings.html). Every room and entity
 * here is made up; no real house is reached.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { HA_ANNOUNCE_MAX, HomeAssistantClient, type HAClientOptions, type HAState } from '../server/ha.ts';
import { sha256 } from '../server/lib/ids.ts';
import { configureMapHomeAssistant } from '../server/modules/map/index.ts';
import { announcement, exportIntercom, offlineWords, haName, INTERCOM_TEST_LINE, restoreIntercom, roomFromHaName } from '../server/modules/map/intercom.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { IntercomSheet } from '../client/src/wall/intercom/Intercom.tsx';
import { INTERCOM_LINES, forgetIntercomRooms, intercomRooms as readRooms, lineDraft, roomColumns, roomWords } from '../client/src/wall/intercom/intercom.ts';

const saved = { nets: process.env.BURROW_WALL_NETS };
afterEach(() => {
  if (saved.nets === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = saved.nets;
  configureMapHomeAssistant(null);
  forgetIntercomRooms();
});

const echo = (entity_id: string, name: string): HAState => ({ entity_id, state: 'unknown', attributes: { friendly_name: name } });
const ECHOS = [
  echo('notify.kitchen_echo_announce', 'Kitchen Echo Announce'),
  echo('notify.upstairs_echo_show_announce', 'Upstairs Echo Show Announce'),
  echo('notify.kitchen_echo_speak', 'Kitchen Echo Speak'),
  { entity_id: 'light.kitchen', state: 'on', attributes: { friendly_name: 'Kitchen' } },
];

function fakeHouse(status = 200, states: HAState[] = []) {
  const posts: { path: string; body: unknown }[] = [];
  const inert: Pick<HAClientOptions, 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'> = {
    setTimeout: () => 1, clearTimeout: () => undefined, setInterval: () => 2, clearInterval: () => undefined,
  };
  class Refusing { constructor() { throw new Error('no socket in this test'); } }
  const client = new HomeAssistantClient('http://ha.fixture.invalid', 'fixture-only', {
    WebSocket: Refusing as unknown as typeof WebSocket, now: () => 0, ...inert,
    fetch: (async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input));
      if ((init?.method ?? 'GET') === 'POST') {
        posts.push({ path: url.pathname, body: JSON.parse(String(init?.body)) });
        return new Response('[]', { status });
      }
      return Response.json(url.pathname === '/api/states' ? states : []);
    }) as typeof fetch,
  });
  return { client, posts };
}

function cookieFor(app: ReturnType<typeof createApp>, name: string): string {
  const raw = `intercom_${name.toLowerCase()}_${crypto.randomUUID().replaceAll('-', '')}`;
  const now = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), userId(name), now.toISOString(), new Date(now.getTime() + 60_000).toISOString(), 'intercom-test');
  return `${COOKIE}=${raw}`;
}

const ask = (app: ReturnType<typeof createApp>, path: string, init: { method?: string; body?: unknown; cookie?: string; ip?: string } = {}) => {
  const headers: Record<string, string> = { origin: 'http://burrow.local', host: 'burrow.local' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  return app.fetch(new Request(`http://burrow.local${path}`, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }), init.ip);
};

async function houseWith(states: HAState[], status = 200) {
  const house = fakeHouse(status, states);
  await house.client.start();
  configureMapHomeAssistant(house.client);
  return house;
}

type Page = { connected: boolean; set_up: boolean; echos: { entity_id: string; name: string; ha_name: string; on: boolean; new: boolean; gone: boolean }[] };

describe('the narrow door: only notify.send_message, only notify entities, only a short line', () => {
  test('it says one line on the named Echos and nothing else', async () => {
    const house = fakeHouse();
    expect(await house.client.announce('panel', ['notify.kitchen_echo_announce', 'notify.upstairs_echo_announce'], "Dinner's ready")).toEqual({ ok: true });
    expect(house.posts).toEqual([{ path: '/api/services/notify/send_message', body: { entity_id: ['notify.kitchen_echo_announce', 'notify.upstairs_echo_announce'], message: "Dinner's ready" } }]);
  });

  test('another domain, an empty or long line, a control character, or no room: refused before the house hears it', async () => {
    const house = fakeHouse();
    for (const [ids, line] of [
      [['light.kitchen'], 'Hi'], [['notify.kitchen_echo_announce'], ''], [['notify.kitchen_echo_announce'], 'x'.repeat(HA_ANNOUNCE_MAX + 1)],
      [['notify.kitchen_echo_announce'], 'Hi\u0007'], [[], 'Hi'], [['notify.kitchen_echo_announce', 'notify.kitchen_echo_announce'], 'Hi'],
    ] as [string[], string][]) {
      expect((await house.client.announce('panel', ids, line)).ok).toBe(false);
    }
    expect(house.posts).toEqual([]);
  });
});

describe('the rooms and the line', () => {
  test('a room name starts as Home Assistant\'s without "Echo" and "Announce"', () => {
    expect(roomFromHaName('Kitchen Echo Announce')).toBe('Kitchen');
    expect(roomFromHaName('Upstairs Echo Show Announce')).toBe('Upstairs');
    expect(roomFromHaName("Sam's Echo Dot Announce")).toBe('Sam');
    expect(roomFromHaName('Echo Announce')).toBe('Echo Announce');
    expect(haName('notify.living_room_echo_announce')).toBe('Living Room Echo Announce');
    expect(haName('notify.x_announce', echo('notify.x_announce', '  Den \n Echo  '))).toBe('Den Echo');
  });

  test('the line: words only, one line, spaces folded', () => {
    expect(announcement('  Dinner   is\nready ')).toBe('Dinner is ready');
    for (const bad of ['', '   ', '🍕 time', 42, 'x'.repeat(HA_ANNOUNCE_MAX + 1)]) expect(() => announcement(bad)).toThrow();
  });
});

describe('found, not typed in', () => {
  test('before a parent looks every Echo is on; the first look keeps them on, and an Echo found later comes in off and new', async () => {
    delete process.env.BURROW_WALL_NETS;
    const app = createApp(':memory:');
    seedUsers(app.db);
    const states = [...ECHOS];
    await houseWith(states);
    const parent = cookieFor(app, 'Alex');

    // The wall: both Echos, by room, no setup; the speak entity and the light are not Echos to call.
    const wall = await ask(app, '/api/panel/m/map/intercom');
    expect((await wall.json() as { rooms: unknown[] }).rooms).toEqual([
      { id: 'notify.kitchen_echo_announce', name: 'Kitchen' },
      { id: 'notify.upstairs_echo_show_announce', name: 'Upstairs' },
    ]);
    expect(app.db.query('SELECT COUNT(*) AS n FROM map_intercom').get()).toEqual({ n: 0 });

    // The first look: every Echo ticked, none new; seen keeps that.
    const first = await (await ask(app, '/api/m/map/intercom', { cookie: parent })).json() as Page;
    expect(first.set_up).toBe(false);
    expect(first.echos.map((e) => [e.name, e.on, e.new])).toEqual([['Kitchen', true, false], ['Upstairs', true, false]]);
    expect((await (await ask(app, '/api/m/map/intercom/seen', { method: 'POST', cookie: parent, body: {} })).json())).toEqual({ added: 2 });

    // Home Assistant gains a garage Echo: it comes first, off and new, and the wall does not call it.
    states.push(echo('notify.garage_echo_announce', 'Garage Echo Announce'));
    await houseWith(states);
    const later = await (await ask(app, '/api/m/map/intercom', { cookie: parent })).json() as Page;
    expect(later.echos.map((e) => [e.name, e.on, e.new])).toEqual([['Garage', false, true], ['Kitchen', true, false], ['Upstairs', true, false]]);
    forgetIntercomRooms();
    expect((await (await ask(app, '/api/panel/m/map/intercom')).json() as { rooms: { name: string }[] }).rooms.map((r) => r.name)).toEqual(['Kitchen', 'Upstairs']);
    await ask(app, '/api/m/map/intercom/seen', { method: 'POST', cookie: parent, body: {} });
    const looked = await (await ask(app, '/api/m/map/intercom', { cookie: parent })).json() as Page;
    expect(looked.echos.find((e) => e.name === 'Garage')).toMatchObject({ on: false, new: false });

    // Tick the garage, untick upstairs, rename the kitchen; clearing a name goes back to Home Assistant's.
    expect((await ask(app, '/api/m/map/intercom/notify.garage_echo_announce', { method: 'PUT', cookie: parent, body: { on: true } })).status).toBe(200);
    await ask(app, '/api/m/map/intercom/notify.upstairs_echo_show_announce', { method: 'PUT', cookie: parent, body: { on: false } });
    await ask(app, '/api/m/map/intercom/notify.kitchen_echo_announce', { method: 'PUT', cookie: parent, body: { name: '  Big   kitchen ' } });
    expect((await (await ask(app, '/api/panel/m/map/intercom')).json() as { rooms: unknown[] }).rooms).toEqual([
      { id: 'notify.kitchen_echo_announce', name: 'Big kitchen' },
      { id: 'notify.garage_echo_announce', name: 'Garage' },
    ]);
    await ask(app, '/api/m/map/intercom/notify.kitchen_echo_announce', { method: 'PUT', cookie: parent, body: { name: '' } });
    expect(app.db.query("SELECT name FROM map_intercom WHERE entity_id = 'notify.kitchen_echo_announce'").get()).toEqual({ name: null });

    // Home Assistant loses the garage Echo: it stays, gone, the wall cannot call it, and a parent takes it off.
    await houseWith(states.filter((s) => s.entity_id !== 'notify.garage_echo_announce'));
    const gone = await (await ask(app, '/api/m/map/intercom', { cookie: parent })).json() as Page;
    expect(gone.echos.at(-1)).toMatchObject({ entity_id: 'notify.garage_echo_announce', gone: true, on: true });
    expect((await (await ask(app, '/api/panel/m/map/intercom')).json() as { rooms: unknown[] }).rooms).toHaveLength(1);
    expect((await ask(app, '/api/m/map/intercom/notify.garage_echo_announce', { method: 'DELETE', cookie: parent })).status).toBe(200);
    expect((await ask(app, '/api/m/map/intercom/notify.garage_echo_announce', { method: 'PUT', cookie: parent, body: { on: true } })).status).toBe(404);

    const audits = app.db.query<{ action: string }, []>("SELECT action FROM audit_log WHERE action LIKE 'map.intercom.%' ORDER BY rowid").all().map((row) => row.action);
    expect(audits).toEqual(['map.intercom.seen', 'map.intercom.seen', 'map.intercom.put', 'map.intercom.put', 'map.intercom.put', 'map.intercom.put', 'map.intercom.remove']);
  });

  test('a child cannot change it, nothing changes an Echo Home Assistant never had, and Test says one line on one Echo', async () => {
    const app = createApp(':memory:');
    seedUsers(app.db);
    const house = await houseWith(ECHOS);
    const parent = cookieFor(app, 'Alex');
    const child = cookieFor(app, 'Maya');
    expect((await ask(app, '/api/m/map/intercom', { cookie: child })).status).toBeGreaterThanOrEqual(400);
    expect((await ask(app, '/api/m/map/intercom/notify.kitchen_echo_announce', { method: 'PUT', cookie: child, body: { on: false } })).status).toBeGreaterThanOrEqual(400);
    expect((await ask(app, '/api/m/map/intercom/notify.made_up_announce', { method: 'PUT', cookie: parent, body: { on: true } })).status).toBe(404);
    expect((await ask(app, '/api/m/map/intercom/notify.kitchen_echo_announce', { method: 'PUT', cookie: parent, body: { on: 'yes' } })).status).toBe(400);

    const tested = await ask(app, '/api/m/map/intercom/test', { method: 'POST', cookie: parent, body: { entity_id: 'notify.upstairs_echo_show_announce' } });
    expect(await tested.json()).toEqual({ ok: true, line: INTERCOM_TEST_LINE, name: 'Upstairs' });
    expect(house.posts).toEqual([{ path: '/api/services/notify/send_message', body: { entity_id: ['notify.upstairs_echo_show_announce'], message: INTERCOM_TEST_LINE } }]);
    expect((await ask(app, '/api/m/map/intercom/test', { method: 'POST', cookie: parent, body: { entity_id: 'light.kitchen' } })).status).toBe(404);
    expect(house.posts).toHaveLength(1);
  });

  test('not connected: the page says so, and the wall keeps the Echos a parent ticked', async () => {
    const app = createApp(':memory:');
    seedUsers(app.db);
    configureMapHomeAssistant(null);
    const parent = cookieFor(app, 'Alex');
    const page = await (await ask(app, '/api/m/map/intercom', { cookie: parent })).json() as Page;
    expect(page).toMatchObject({ connected: false, echos: [] });
    expect((await ask(app, '/api/panel/m/map/intercom')).status).toBe(404);
    app.db.query("INSERT INTO map_intercom (entity_id, name, on_wall, updated_at) VALUES ('notify.kitchen_echo_announce', NULL, 1, '2026-12-15T12:00:00.000Z'), ('notify.den_echo_announce', 'Den', 0, '2026-12-15T12:00:00.000Z')").run();
    forgetIntercomRooms();
    expect((await (await ask(app, '/api/panel/m/map/intercom')).json() as { rooms: unknown[] }).rooms).toEqual([{ id: 'notify.kitchen_echo_announce', name: 'Kitchen' }]);
  });

  test('the choices go out in the export and come back in a restore', () => {
    const from = createApp(':memory:');
    from.db.query("INSERT INTO map_intercom (entity_id, name, on_wall, updated_at) VALUES ('notify.kitchen_echo_announce', 'Big kitchen', 1, '2026-12-15T12:00:00.000Z'), ('notify.den_echo_announce', NULL, 0, '2026-12-15T12:00:00.000Z')").run();
    from.db.query("INSERT INTO map_intercom_setup (id, set_up_at) VALUES (1, '2026-12-15T11:00:00.000Z')").run();
    const files = exportIntercom(from.db);
    expect(files.map((f) => f.path)).toEqual(['map/intercom.json']);
    const to = createApp(':memory:');
    restoreIntercom(to.db, files);
    expect(exportIntercom(to.db)).toEqual(files);
    expect(() => restoreIntercom(to.db, [{ path: 'map/intercom.json', content: JSON.stringify({ set_up_at: null, echos: [{ entity_id: 'light.kitchen', name: null, on: true, updated_at: '2026-12-15T12:00:00.000Z' }] }) }])).toThrow();
    expect(exportIntercom(createApp(':memory:').db)).toEqual([]);
  });
});

describe('the wall routes', () => {
  test('the wall reads its rooms and announces to some; the house hears only that, and it is audited without the words', async () => {
    delete process.env.BURROW_WALL_NETS;
    const app = createApp(':memory:');
    seedUsers(app.db);
    const house = await houseWith(ECHOS);
    const say = (method: string, body?: unknown, ip?: string) => ask(app, '/api/panel/m/map/intercom', { method, body, ip });
    const read = await say('GET');
    expect(read.status).toBe(200);
    expect((await read.json() as { rooms: unknown[] }).rooms).toHaveLength(2);
    const said = await say('POST', { rooms: ['notify.upstairs_echo_show_announce'], message: 'Bedtime in 10 minutes' });
    expect(said.status).toBe(200);
    expect(house.posts).toEqual([{ path: '/api/services/notify/send_message', body: { entity_id: ['notify.upstairs_echo_show_announce'], message: 'Bedtime in 10 minutes' } }]);
    // A room not on the intercom, or the request from away from the wall: the house hears nothing.
    expect((await say('POST', { rooms: ['notify.garage_echo_announce'], message: 'Hi' })).status).toBe(400);
    expect((await say('POST', { rooms: ['notify.upstairs_echo_show_announce'], message: 'Hi' }, '203.0.113.9')).status).toBe(404);
    expect((await say('GET', undefined, '203.0.113.9')).status).toBe(404);
    expect(house.posts).toHaveLength(1);
    const audits = app.db.query<{ action: string; target: string; meta: string }, []>("SELECT action, target, meta FROM audit_log WHERE action = 'map.panel.intercom'").all();
    expect(audits.map((row) => [row.target, JSON.parse(row.meta)])).toEqual([['notify.upstairs_echo_show_announce', { rooms: 1, ok: true }]]);
    expect(JSON.stringify(audits)).not.toContain('Bedtime');
  });

  test('an Echo Home Assistant reports offline: refused before the house hears it, naming the room, and audited', async () => {
    delete process.env.BURROW_WALL_NETS;
    const app = createApp(':memory:');
    seedUsers(app.db);
    const offline = { ...echo('notify.upstairs_echo_show_announce', 'Upstairs Echo Show Announce'), state: 'unavailable' };
    const house = await houseWith([ECHOS[0]!, offline]);
    const say = (body: unknown) => ask(app, '/api/panel/m/map/intercom', { method: 'POST', body });
    const refused = await say({ rooms: ['notify.kitchen_echo_announce', 'notify.upstairs_echo_show_announce'], message: 'Dinner' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ ok: false, reason: 'offline', message: 'Upstairs is offline. Nothing was said.' });
    expect(house.posts).toHaveLength(0);
    expect((await say({ rooms: ['notify.kitchen_echo_announce'], message: 'Dinner' })).status).toBe(200);
    expect(house.posts).toHaveLength(1);
    const audits = app.db.query<{ meta: string }, []>("SELECT meta FROM audit_log WHERE action = 'map.panel.intercom' ORDER BY id").all();
    expect(audits.map((row) => JSON.parse(row.meta))).toEqual([{ rooms: 2, ok: false, offline: 1 }, { rooms: 1, ok: true }]);

    const parent = cookieFor(app, 'Alex');
    const tested = await ask(app, '/api/m/map/intercom/test', { method: 'POST', cookie: parent, body: { entity_id: 'notify.upstairs_echo_show_announce' } });
    expect(tested.status).toBe(409);
    expect(house.posts).toHaveLength(1);
  });

  test('the words name every offline room', () => {
    expect(offlineWords([{ id: 'a', name: 'Kitchen' }, { id: 'b', name: 'Den' }, { id: 'c', name: "Amelia's Dot!" }])).toBe("Kitchen, Den and Amelia's Dot! are offline. Nothing was said.");
  });

  test('with no Echo found the intercom does not exist', async () => {
    const app = createApp(':memory:');
    await houseWith([]);
    const answer = await ask(app, '/api/panel/m/map/intercom');
    expect(answer.status).toBe(404);
  });
});

describe('the sheet', () => {
  const INTERCOM = { rooms: [{ id: 'notify.a', name: 'Kitchen' }, { id: 'notify.b', name: 'Upstairs' }, { id: 'notify.c', name: 'Den' }], max: 150 };

  test('rooms with Everywhere first, the lines, and a disabled Announce until a room is picked', () => {
    const html = renderToStaticMarkup(createElement(IntercomSheet, { intercom: INTERCOM, onClose: () => {} }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('data-intercom="everywhere"');
    for (const line of INTERCOM_LINES) expect(html).toContain(line.replace("'", '&#x27;'));
    expect(html).toContain('Pick a room to call.');
    expect(html).toMatch(/data-intercom="announce" disabled=""/);
  });

  test('words: rooms in a sentence, columns by count, a line folded and cut', () => {
    expect(roomWords(['Kitchen'], true)).toBe('Kitchen');
    expect(roomWords(['Kitchen', 'Den'], false)).toBe('Kitchen and Den');
    expect(roomWords(['Kitchen', 'Den', 'Upstairs'], false)).toBe('Kitchen, Den and Upstairs');
    expect(roomWords(['Kitchen', 'Den'], true)).toBe('every room');
    expect([3, 7, 8, 12].map(roomColumns)).toEqual([4, 4, 5, 5]);
    expect(lineDraft('  hi   there ')).toBe('hi there');
    expect([...lineDraft('x'.repeat(200))]).toHaveLength(150);
  });

  test('the rooms are read once until forgotten; off or away from the wall is null', async () => {
    let reads = 0;
    const off = () => { reads += 1; return Promise.reject(new Error('404')); };
    expect(await readRooms(off)).toBeNull();
    expect(await readRooms(off)).toBeNull();
    expect(reads).toBe(1);
  });
});
