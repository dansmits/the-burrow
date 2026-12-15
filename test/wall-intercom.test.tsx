/**
 * The wall's intercom (approved mockup wall-next, frame D, 2026-12-15): the
 * narrow Home Assistant door, the wall-only routes, and the sheet's words.
 * Every room and entity here is made up.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server/app.ts';
import { HA_ANNOUNCE_MAX, HomeAssistantClient, type HAClientOptions } from '../server/ha.ts';
import { configureMapHomeAssistant } from '../server/modules/map/index.ts';
import { announcement, intercomRooms } from '../server/modules/map/intercom.ts';
import { seedUsers } from '../server/seed.ts';
import { IntercomSheet } from '../client/src/wall/intercom/Intercom.tsx';
import { INTERCOM_LINES, forgetIntercomRooms, intercomRooms as readRooms, lineDraft, roomColumns, roomWords } from '../client/src/wall/intercom/intercom.ts';

const ROOMS = 'Kitchen=notify.kitchen_echo_announce, Upstairs = notify.upstairs_echo_announce,Bad=light.kitchen,=notify.nameless,Kitchen again=notify.kitchen_echo_announce';
const saved = { rooms: process.env.BURROW_INTERCOM_ROOMS, nets: process.env.BURROW_WALL_NETS };
afterEach(() => {
  for (const [key, value] of [['BURROW_INTERCOM_ROOMS', saved.rooms], ['BURROW_WALL_NETS', saved.nets]] as const) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  forgetIntercomRooms();
});

function fakeHouse(status = 200) {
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
      return Response.json([]);
    }) as typeof fetch,
  });
  return { client, posts };
}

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
  test('BURROW_INTERCOM_ROOMS: Name=notify.entity in order; malformed and repeated entries are skipped', () => {
    expect(intercomRooms(ROOMS)).toEqual([
      { id: 'notify.kitchen_echo_announce', name: 'Kitchen' },
      { id: 'notify.upstairs_echo_announce', name: 'Upstairs' },
    ]);
    expect(intercomRooms('')).toEqual([]);
  });

  test('the line: words only, one line, spaces folded', () => {
    expect(announcement('  Dinner   is\nready ')).toBe('Dinner is ready');
    for (const bad of ['', '   ', '🍕 time', 42, 'x'.repeat(HA_ANNOUNCE_MAX + 1)]) expect(() => announcement(bad)).toThrow();
  });
});

describe('the wall routes', () => {
  test('the wall reads its rooms and announces to some; the house hears only that, and it is audited without the words', async () => {
    process.env.BURROW_INTERCOM_ROOMS = ROOMS;
    delete process.env.BURROW_WALL_NETS;
    const app = createApp(':memory:');
    seedUsers(app.db);
    const house = fakeHouse();
    configureMapHomeAssistant(house.client);
    const ask = (method: string, body?: unknown, ip?: string) => app.fetch(new Request('http://burrow.local/api/panel/m/map/intercom', {
      method, headers: { host: 'burrow.local', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body),
    }), ip);
    const read = await ask('GET');
    expect(read.status).toBe(200);
    expect((await read.json() as { rooms: unknown[] }).rooms).toHaveLength(2);
    const said = await ask('POST', { rooms: ['notify.upstairs_echo_announce'], message: 'Bedtime in 10 minutes' });
    expect(said.status).toBe(200);
    expect(house.posts).toEqual([{ path: '/api/services/notify/send_message', body: { entity_id: ['notify.upstairs_echo_announce'], message: 'Bedtime in 10 minutes' } }]);
    // A room not on the intercom, or the request from away from the wall: the house hears nothing.
    expect((await ask('POST', { rooms: ['notify.garage_echo_announce'], message: 'Hi' })).status).toBe(400);
    expect((await ask('POST', { rooms: ['notify.upstairs_echo_announce'], message: 'Hi' }, '203.0.113.9')).status).toBe(404);
    expect((await ask('GET', undefined, '203.0.113.9')).status).toBe(404);
    expect(house.posts).toHaveLength(1);
    const audits = app.db.query<{ action: string; target: string; meta: string }, []>("SELECT action, target, meta FROM audit_log WHERE action = 'map.panel.intercom'").all();
    expect(audits.map((row) => [row.target, JSON.parse(row.meta)])).toEqual([['notify.upstairs_echo_announce', { rooms: 1, ok: true }]]);
    expect(JSON.stringify(audits)).not.toContain('Bedtime');
  });

  test('with no rooms named the intercom does not exist', async () => {
    process.env.BURROW_INTERCOM_ROOMS = '';
    const app = createApp(':memory:');
    const answer = await app.fetch(new Request('http://burrow.local/api/panel/m/map/intercom', { headers: { host: 'burrow.local' } }));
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

  test('the rooms are read once a page; off or away from the wall is null', async () => {
    let reads = 0;
    const off = () => { reads += 1; return Promise.reject(new Error('404')); };
    expect(await readRooms(off)).toBeNull();
    expect(await readRooms(off)).toBeNull();
    expect(reads).toBe(1);
  });
});
