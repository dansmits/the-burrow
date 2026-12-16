/**
 * The dinner board (approved mockup var/mockup-dinner-board.html v1, Dan
 * 2026-12-15), server half: who cooks a dinner, what its dish needs, and
 * putting what is missing on the grocery list from the kitchen wall, for one
 * day or the whole board; and that all of it exports and restores exactly.
 * Every dish and item here is made up.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { openDb, type DB } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { COOKIE } from '../server/auth.ts';
import { allMigrations } from '../server/modules/index.ts';
import { grocery } from '../server/modules/grocery/index.ts';
import { addDays, boughtBefore, readDinners, setDinnerClock } from '../server/modules/grocery/dinner.ts';
import { restore } from '../server/restore-drill.ts';
import { seedUsers } from '../server/seed.ts';

type App = ReturnType<typeof createApp>;

const NOW = new Date('2026-11-22T18:00:00-06:00');
const TODAY = '2026-11-22';
const W = '/api/panel/m/grocery/dinner';
const WALL = '127.0.0.1';

let tmp: string;
let nets: string | undefined;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-dinner-board-')); nets = process.env.BURROW_WALL_NETS; process.env.BURROW_WALL_NETS = '127.0.0.1/32'; });
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
  if (nets === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = nets;
});
afterEach(() => setDinnerClock());

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('board')}.sqlite`));
  seedUsers(app.db);
  setDinnerClock(() => NOW);
  return app;
}

async function send(app: App, path: string, init: { method?: string; body?: unknown; ip?: string; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: 'burrow.local' };
  if (init.cookie) headers.cookie = init.cookie;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const response = await app.fetch(new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }), init.ip ?? WALL);
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
}

const family = (db: DB) => db.query<{ id: string; name: string }, []>("SELECT id, name FROM users WHERE role IN ('admin', 'member') AND disabled_at IS NULL ORDER BY sort, id").all();
const audits = (db: DB) => db.query<{ action: string; target: string | null; meta: string }, []>(
  "SELECT action, target, meta FROM audit_log WHERE action LIKE 'grocery.%' ORDER BY rowid",
).all();
const active = (db: DB) => db.query<{ name: string; added_by: string | null }, []>("SELECT name, added_by FROM grocery_items WHERE state = 'active' ORDER BY lower(name)").all();

async function dinner(app: App, day: string, dish: string) {
  expect((await send(app, `${W}/${day}`, { method: 'PUT', body: { dish } })).status).toBe(200);
}

describe('who cooks', () => {
  test('a family member, everyone, out, or no one; the dish may change and the cook stays; clearing the dinner clears the cook', async () => {
    const app = freshApp();
    const [cook] = family(app.db);
    await dinner(app, TODAY, 'Spaghetti and meatballs');
    const set = await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: 'person', person: cook!.id } });
    expect(set.status).toBe(200);
    expect(set.body.days[0].cook).toEqual({ kind: 'person', id: cook!.id, name: cook!.name });
    await dinner(app, TODAY, 'Spaghetti and garlic bread');
    expect((await send(app, W)).body.days[0].cook).toEqual({ kind: 'person', id: cook!.id, name: cook!.name });
    for (const kind of ['together', 'out'] as const) {
      expect((await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: kind } })).body.days[0].cook).toEqual({ kind });
    }
    expect((await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: null } })).body.days[0].cook).toBeNull();
    await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: 'together' } });
    await send(app, `${W}/${TODAY}`, { method: 'DELETE' });
    await dinner(app, TODAY, 'Soup');
    expect((await send(app, W)).body.days[0].cook).toBeNull();
    const cooks = audits(app.db).filter(({ action }) => action === 'grocery.dinner.cook').map(({ meta }) => JSON.parse(meta));
    expect(cooks).toEqual([{ via: 'wall', cook: 'person' }, { via: 'wall', cook: 'together' }, { via: 'wall', cook: 'out' }, { via: 'wall', cook: null }, { via: 'wall', cook: 'together' }]);
    expect(JSON.stringify(audits(app.db))).not.toContain('Spaghetti');
  });

  test('a cook is one of the family, and a day needs its dinner first', async () => {
    const app = freshApp();
    expect((await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: 'together' } })).status).toBe(400);
    await dinner(app, TODAY, 'Tacos');
    expect((await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: 'person', person: 'usr_nobody' } })).status).toBe(400);
    expect((await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: 'person' } })).status).toBe(400);
    expect((await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: 'chef' } })).status).toBe(400);
    expect((await send(app, W)).body.days[0].cook).toBeNull();
  });
});

describe('what a dinner needs, and the grocery list', () => {
  test('a dish remembers its things by name, whatever the case, once each, and forgets one', async () => {
    const app = freshApp();
    await dinner(app, TODAY, 'Tacos');
    for (const name of ['Tortillas', ' ground   beef ', 'Salsa', 'TORTILLAS']) {
      expect((await send(app, `${W}/${TODAY}/needs`, { method: 'POST', body: { name } })).status).toBe(200);
    }
    const read = await send(app, W);
    expect(read.body.days[0].needs.map(({ name }: { name: string }) => name)).toEqual(['Tortillas', 'ground beef', 'Salsa']);
    // The same dinner on another day knows them too.
    await dinner(app, addDays(TODAY, 3), 'tacos');
    expect((await send(app, W)).body.days[3].needs).toHaveLength(3);
    const forgot = await send(app, `${W}/${TODAY}/needs/remove`, { method: 'POST', body: { name: 'salsa' } });
    expect(forgot.body.days[0].needs.map(({ name }: { name: string }) => name)).toEqual(['Tortillas', 'ground beef']);
    expect((await send(app, `${W}/${TODAY}/needs`, { method: 'POST', body: { name: '🌮' } })).status).toBe(400);
    expect((await send(app, `${W}/${TODAY}/needs`, { method: 'POST', body: { name: '' } })).status).toBe(400);
    expect((await send(app, `${W}/${addDays(TODAY, 1)}/needs`, { method: 'POST', body: { name: 'Rice' } })).status).toBe(400);
  });

  test('a day\'s missing things go on the list from the wall, naming no one; what is on it or at home is left; nothing twice', async () => {
    const app = freshApp();
    await dinner(app, TODAY, 'Spaghetti');
    for (const name of ['Spaghetti', 'Parmesan', 'Eggs', 'Marinara sauce']) await send(app, `${W}/${TODAY}/needs`, { method: 'POST', body: { name } });
    // Parmesan is on the list already, by way of the wall's own + item.
    expect((await send(app, '/api/panel/m/grocery/items', { method: 'POST', body: { name: 'parmesan' } })).status).toBe(200);
    const read = await send(app, W);
    expect(read.body.days[0].needs.map(({ name, listed }: { name: string; listed: boolean }) => [name, listed])).toEqual([
      ['Spaghetti', false], ['Parmesan', true], ['Eggs', false], ['Marinara sauce', false],
    ]);
    const shop = await send(app, `${W}/${TODAY}/shop`, { method: 'POST', body: { have: ['eggs'] } });
    expect(shop.status).toBe(200);
    expect(shop.body.added).toBe(2);
    expect(active(app.db)).toEqual([
      { name: 'Marinara sauce', added_by: null }, { name: 'parmesan', added_by: null }, { name: 'Spaghetti', added_by: null },
    ]);
    expect(shop.body.days[0].needs.filter(({ listed }: { listed: boolean }) => !listed).map(({ name }: { name: string }) => name)).toEqual(['Eggs']);
    const again = await send(app, `${W}/${TODAY}/shop`, { method: 'POST', body: { have: ['eggs'] } });
    expect(again.body.added).toBe(0);
    expect(active(app.db)).toHaveLength(3);
    const shopped = audits(app.db).filter(({ action }) => action === 'grocery.dinner.shop').map(({ target, meta }) => [target, JSON.parse(meta)]);
    expect(shopped).toEqual([[TODAY, { via: 'wall', days: 1, added: 2 }], [TODAY, { via: 'wall', days: 1, added: 0 }]]);
    expect(audits(app.db).filter(({ action }) => action === 'grocery.panel.item.add')).toHaveLength(3);
  });

  test('the whole board at once: every dinner\'s missing things, each once, and none from past the board', async () => {
    const app = freshApp();
    await dinner(app, TODAY, 'Tacos');
    await dinner(app, addDays(TODAY, 2), 'Burritos');
    await dinner(app, addDays(TODAY, 7), 'Pot pie');
    for (const name of ['Tortillas', 'Beans']) await send(app, `${W}/${TODAY}/needs`, { method: 'POST', body: { name } });
    for (const name of ['tortillas', 'Rice']) await send(app, `${W}/${addDays(TODAY, 2)}/needs`, { method: 'POST', body: { name } });
    await send(app, `${W}/${addDays(TODAY, 7)}/needs`, { method: 'POST', body: { name: 'Pie crust' } });
    const all = await send(app, `${W}/shop`, { method: 'POST' });
    expect(all.status).toBe(200);
    expect(all.body.added).toBe(3);
    expect(active(app.db).map(({ name }) => name)).toEqual(['Beans', 'Rice', 'Tortillas']);
  });

  test('away from the house network the board\'s routes do not exist, and nothing is written', async () => {
    const app = freshApp();
    await dinner(app, TODAY, 'Tacos');
    const away = '198.51.100.7';
    expect((await send(app, `${W}/${TODAY}/cook`, { method: 'PUT', body: { cook: 'out' }, ip: away })).status).toBe(404);
    expect((await send(app, `${W}/${TODAY}/needs`, { method: 'POST', body: { name: 'Salsa' }, ip: away })).status).toBe(404);
    expect((await send(app, `${W}/${TODAY}/shop`, { method: 'POST', body: {}, ip: away })).status).toBe(404);
    expect((await send(app, `${W}/shop`, { method: 'POST', ip: away })).status).toBe(404);
    expect(app.db.query('SELECT COUNT(*) AS n FROM grocery_dish_needs').get()).toEqual({ n: 0 });
    expect((await send(app, W)).body.days[0].cook).toBeNull();
  });
});

describe('the board is the family\'s and durable', () => {
  test('cooks and remembered lists export, restore exactly, and export again byte for byte; an older export still reads', () => {
    const live = openDb(join(tmp, `${rid('board-live')}.sqlite`), allMigrations());
    seedUsers(live);
    const [cook] = family(live);
    const add = live.query('INSERT INTO grocery_dinners (day, dish, via, set_by, set_at, cook, cook_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
    add.run(TODAY, 'Tacos', 'wall', null, '2026-11-22T22:00:00.000Z', 'person', cook!.id);
    add.run(addDays(TODAY, 1), 'Eating out', 'wall', null, '2026-11-22T22:01:00.000Z', 'out', null);
    add.run(addDays(TODAY, 2), 'Soup', 'wall', null, '2026-11-22T22:02:00.000Z', null, null);
    // Only a person names an id.
    expect(() => add.run(addDays(TODAY, 3), 'Soup', 'wall', null, '2026-11-22T22:03:00.000Z', 'together', cook!.id)).toThrow();
    expect(() => add.run(addDays(TODAY, 3), 'Soup', 'wall', null, '2026-11-22T22:03:00.000Z', 'person', null)).toThrow();
    const need = live.query('INSERT INTO grocery_dish_needs (dish_key, norm_name, name, position, created_at) VALUES (?, ?, ?, ?, ?)');
    need.run('tacos', 'tortillas', 'Tortillas', 0, '2026-11-22T22:00:00.000Z');
    need.run('tacos', 'salsa', 'Salsa', 1, '2026-11-22T22:00:01.000Z');
    need.run('chili', 'beans', 'Beans', 0, '2026-11-22T22:00:02.000Z');
    const md = grocery.exportContent(live).find(({ path }) => path === 'grocery/dinner.md')!.content!;
    expect(md).toContain(`- Cooks: ${cook!.name}\n`);
    expect(md).toContain('- Cooks: no one: eating out\n');
    expect(md).toContain('# What each dinner needs\n\n## chili\n\n- Beans\n');
    const dir = join(tmp, rid('board-export'));
    writeExport(live, dir);
    const target = join(tmp, `${rid('board-restored')}.sqlite`);
    const counts = restore(dir, target);
    expect(counts.grocery_dinners).toBe(3);
    expect(counts.grocery_dish_needs).toBe(3);
    const restored = openDb(target, allMigrations());
    const all = (db: DB) => [
      db.query('SELECT day, dish, via, set_by, set_at, cook, cook_id FROM grocery_dinners ORDER BY day').all(),
      db.query('SELECT * FROM grocery_dish_needs ORDER BY dish_key, position').all(),
    ];
    expect(all(restored)).toEqual(all(live));
    expect(grocery.exportContent(restored).find(({ path }) => path === 'grocery/dinner.md')!.content).toBe(md);
    restored.close();
    live.close();
    // A dinner marker from before the board (no cook) still reads, with no cook.
    const older = '<!-- grocery-dinner:' + Buffer.from(JSON.stringify({ day: TODAY, dish: 'Tacos', via: 'wall', set_by: null, set_at: '2026-11-22T22:00:00.000Z' })).toString('base64url') + ' -->';
    expect(readDinners(older, { byName: new Map(), byId: new Map() } as never)).toEqual([
      { day: TODAY, dish: 'Tacos', via: 'wall', set_by: null, set_at: '2026-11-22T22:00:00.000Z', cook: null, cook_id: null },
    ]);
  });
});

/** A signed-in phone for `user`: a session row, as the sign-in writes it. */
function sessionFor(app: App, user: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), user, new Date().toISOString(), '2099-01-01T00:00:00Z', 'dinner-board-test');
  return `${COOKIE}=${raw}`;
}
const byRole = (db: DB, role: 'admin' | 'member') =>
  db.query<{ id: string; name: string }, [string]>('SELECT id, name FROM users WHERE role = ? AND disabled_at IS NULL ORDER BY sort, id').get(role)!;

describe('the board on a parent\'s phone (approved mockup dinner-phone v1)', () => {
  const P = '/api/m/grocery/dinner';
  const AWAY = '198.51.100.7';

  test('a parent sets the cook, remembers and forgets things, and shops a day and the week from anywhere; the items are theirs; each write is audited as the phone without the dish', async () => {
    const app = freshApp();
    const parent = byRole(app.db, 'admin');
    const cookie = sessionFor(app, parent.id);
    const phone = (path: string, init: { method?: string; body?: unknown } = {}) => send(app, `${P}${path}`, { ...init, cookie, ip: AWAY });
    expect((await phone(`/${TODAY}`, { method: 'PUT', body: { dish: 'Chicken tacos' } })).status).toBe(200);
    expect((await phone(`/${addDays(TODAY, 1)}`, { method: 'PUT', body: { dish: 'Salmon and rice' } })).status).toBe(200);

    const cook = await phone(`/${TODAY}/cook`, { method: 'PUT', body: { cook: 'person', person: parent.id } });
    expect(cook.status).toBe(200);
    expect(cook.body.days[0].cook).toEqual({ kind: 'person', id: parent.id, name: expect.any(String) });
    expect(cook.body.people.length).toBeGreaterThan(0);
    expect((await phone(`/${TODAY}/cook`, { method: 'PUT', body: { cook: null } })).body.days[0].cook).toBeNull();

    for (const name of ['Tortillas', 'Salsa', 'Cheddar']) expect((await phone(`/${TODAY}/needs`, { method: 'POST', body: { name } })).status).toBe(200);
    await phone(`/${addDays(TODAY, 1)}/needs`, { method: 'POST', body: { name: 'salsa' } });
    await phone(`/${addDays(TODAY, 1)}/needs`, { method: 'POST', body: { name: 'Lemons' } });
    const forgot = await phone(`/${TODAY}/needs/remove`, { method: 'POST', body: { name: 'CHEDDAR' } });
    expect(forgot.body.days[0].needs.map(({ name }: { name: string }) => name)).toEqual(['Tortillas', 'Salsa']);

    const day = await phone(`/${TODAY}/shop`, { method: 'POST', body: {} });
    expect(day.status).toBe(200);
    expect(day.body.added).toBe(2);
    expect(day.body.days[0].needs.every(({ listed }: { listed: boolean }) => listed)).toBe(true);
    const week = await phone('/shop', { method: 'POST', body: {} });
    expect(week.body.added).toBe(1);
    expect(active(app.db)).toEqual([
      { name: 'Lemons', added_by: parent.id }, { name: 'Salsa', added_by: parent.id }, { name: 'Tortillas', added_by: parent.id },
    ]);

    const board = audits(app.db).filter(({ action }) => action.startsWith('grocery.dinner.') && action !== 'grocery.dinner.set');
    expect(board.length).toBeGreaterThan(0);
    for (const row of board) expect(JSON.parse(row.meta).via).toBe('phone');
    const all = JSON.stringify(audits(app.db));
    for (const word of ['tacos', 'Salmon', 'Tortillas', 'Lemons', 'Cheddar']) expect(all).not.toContain(word);
    expect(audits(app.db).filter(({ action }) => action === 'grocery.item.add')).toHaveLength(3);
  });

  test('the board\'s phone writes are a parent\'s: a member is refused and nothing is written; a day needs its dinner first', async () => {
    const app = freshApp();
    const parent = sessionFor(app, byRole(app.db, 'admin').id);
    const member = sessionFor(app, byRole(app.db, 'member').id);
    await send(app, `${P}/${TODAY}`, { method: 'PUT', body: { dish: 'Chili' }, cookie: parent });
    const before = audits(app.db).length;
    for (const [path, method, body] of [
      [`/${TODAY}/cook`, 'PUT', { cook: 'out' }],
      [`/${TODAY}/needs`, 'POST', { name: 'Beans' }],
      [`/${TODAY}/needs/remove`, 'POST', { name: 'Beans' }],
      [`/${TODAY}/shop`, 'POST', {}],
      ['/shop', 'POST', {}],
    ] as const) {
      expect((await send(app, `${P}${path}`, { method, body, cookie: member })).status, path).toBe(403);
    }
    expect(audits(app.db)).toHaveLength(before);
    const none = await send(app, `${P}/${addDays(TODAY, 2)}/needs`, { method: 'POST', body: { name: 'Beans' }, cookie: parent });
    expect(none.status).toBe(400);
    expect(JSON.stringify(none.body)).toContain('save one first');
    expect((await send(app, `${P}/${addDays(TODAY, -1)}/cook`, { method: 'PUT', body: { cook: 'out' }, cookie: parent })).status).toBe(400);
  });
});

describe('names bought before, for the wall keyboard (approved mockup dinner-suggest)', () => {
  test('every item ever listed and every dish\'s needs, each name once in its latest spelling, most used first', async () => {
    const app = freshApp();
    const item = (name: string, state: 'active' | 'done', at: string) => app.db
      .query('INSERT INTO grocery_items (id, name, norm_name, state, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(rid('item'), name, name.toLowerCase().trim().replace(/\s+/g, ' '), state, at);
    item('bananas', 'done', '2026-10-01T10:00:00Z');
    item('Bananas', 'done', '2026-11-01T10:00:00Z');
    item('Bananas', 'active', '2026-11-20T10:00:00Z');
    item('Bacon', 'done', '2026-10-02T10:00:00Z');
    item('Baking soda', 'done', '2026-10-03T10:00:00Z');
    await dinner(app, TODAY, 'Tacos');
    for (const name of ['Bacon', 'Basil']) {
      expect((await send(app, `${W}/${TODAY}/needs`, { method: 'POST', body: { name } })).status).toBe(200);
    }
    expect(boughtBefore(app.db)).toEqual(['Bananas', 'Bacon', 'Baking soda', 'Basil']);
    expect(boughtBefore(app.db, 2)).toEqual(['Bananas', 'Bacon']);
    // The board's answer carries them, on the wall and the phone alike.
    expect((await send(app, W)).body.bought).toEqual(['Bananas', 'Bacon', 'Baking soda', 'Basil']);
  });

  test('a house that has bought nothing yet suggests nothing', async () => {
    const app = freshApp();
    expect((await send(app, W)).body.bought).toEqual([]);
  });
});
