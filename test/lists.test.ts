/**
 * LISTS (approved mockup var/mockup-lists.html v1, Dan 2026-12-16): the
 * family's own lists on the phones and the kitchen wall, the wall's grocery
 * check-off, the export and restore, and the sheet's pure rules. Every list
 * and item here is made up.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListsButton } from '../client/src/wall/lists/ListsSheet.tsx';
import { cleanName, groceryFoot, groceryRows, listSub, newListPicks, pageOf, railCount, weekDinners } from '../client/src/wall/lists/lists.ts';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { openDb, type DB } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { setDinnerClock } from '../server/modules/grocery/dinner.ts';
import { allMigrations } from '../server/modules/index.ts';
import { lists } from '../server/modules/lists/index.ts';
import { ITEMS_MAX, LISTS_MAX, WALL_LISTS } from '../server/modules/lists/store.ts';
import { restore } from '../server/restore-drill.ts';
import { TextNormalization } from '../server/lib/text.ts';
import { seedUsers } from '../server/seed.ts';

type App = ReturnType<typeof createApp>;

const WALL = '127.0.0.1';
const AWAY = '198.51.100.7';
const P = '/api/m/lists';
const W = '/api/panel/m/lists';

let tmp: string;
let nets: string | undefined;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-lists-')); nets = process.env.BURROW_WALL_NETS; process.env.BURROW_WALL_NETS = '127.0.0.1/32'; });
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
  if (nets === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = nets;
});
afterEach(() => setDinnerClock());

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('lists')}.sqlite`));
  seedUsers(app.db);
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

function sessionFor(app: App, user: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), user, new Date().toISOString(), '2099-01-01T00:00:00Z', 'lists-test');
  return `${COOKIE}=${raw}`;
}
const byRole = (db: DB, role: 'admin' | 'member') =>
  db.query<{ id: string }, [string]>('SELECT id FROM users WHERE role = ? AND disabled_at IS NULL ORDER BY sort, id').get(role)!;
const audits = (db: DB) => db.query<{ action: string; actor: string }, []>("SELECT action, actor FROM audit_log WHERE action LIKE 'lists.%' OR action LIKE 'grocery.panel.%' ORDER BY rowid").all();

describe('the family\'s lists on a phone', () => {
  test('a member makes a list, adds to it without doubles, checks, unchecks, clears, renames and deletes it; each write is audited', async () => {
    const app = freshApp();
    const member = byRole(app.db, 'member');
    const cookie = sessionFor(app, member.id);
    const phone = (path: string, init: { method?: string; body?: unknown } = {}) => send(app, `${P}${path}`, { ...init, cookie, ip: AWAY });

    const made = await phone('/lists', { method: 'POST', body: { name: '  Lake   house packing ', mark: '🧳' } });
    expect(made.status).toBe(200);
    const list = made.body.lists[0];
    expect(list).toMatchObject({ name: 'Lake house packing', mark: '🧳', open: 0, done: 0, items: [] });
    expect((await phone('/lists', { method: 'POST', body: { name: 'lake HOUSE packing' } })).status).toBe(400);
    expect((await phone('/lists', { method: 'POST', body: { name: 'Gifts', mark: '💩' } })).status).toBe(400);

    for (const name of ['Swimsuits', 'Sunscreen', 'sunscreen']) await phone(`/lists/${list.id}/items`, { method: 'POST', body: { name } });
    let state = (await phone('/state')).body;
    expect(state.lists[0].items.map((item: { name: string }) => item.name)).toEqual(['Swimsuits', 'Sunscreen']);
    expect(app.db.query<{ added_by: string }, []>('SELECT added_by FROM lists_items LIMIT 1').get()!.added_by).toBe(member.id);

    const sunscreen = state.lists[0].items[1].id;
    state = (await phone(`/items/${sunscreen}/done`, { method: 'POST', body: { done: true } })).body;
    expect(state.lists[0]).toMatchObject({ open: 1, done: 1 });
    // Adding a checked thing again means it is needed again.
    state = (await phone(`/lists/${list.id}/items`, { method: 'POST', body: { name: 'SUNSCREEN' } })).body;
    expect(state.lists[0]).toMatchObject({ open: 2, done: 0 });
    await phone(`/items/${sunscreen}/done`, { method: 'POST', body: { done: true } });
    state = (await phone(`/lists/${list.id}/uncheck`, { method: 'POST' })).body;
    expect(state.lists[0].done).toBe(0);
    await phone(`/items/${sunscreen}/done`, { method: 'POST', body: { done: true } });
    state = (await phone(`/lists/${list.id}/clear`, { method: 'POST' })).body;
    expect(state.lists[0].items.map((item: { name: string }) => item.name)).toEqual(['Swimsuits']);
    expect((await phone(`/items/${sunscreen}/done`, { method: 'POST', body: { done: false } })).status).toBe(404);
    expect((await phone(`/items/${state.lists[0].items[0].id}/done`, { method: 'POST', body: { done: 'yes' } })).status).toBe(400);

    state = (await phone(`/lists/${list.id}`, { method: 'PATCH', body: { name: 'Cabin packing', mark: '🏕' } })).body;
    expect(state.lists[0]).toMatchObject({ name: 'Cabin packing', mark: '🏕' });
    state = (await phone(`/lists/${list.id}`, { method: 'DELETE' })).body;
    expect(state.lists).toEqual([]);
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM lists_items').get()!.n).toBe(0);

    const actions = audits(app.db).map(({ action }) => action);
    expect(actions).toContain('lists.list.create');
    expect(actions).toContain('lists.item.add');
    expect(actions).toContain('lists.item.bump');
    expect(actions).toContain('lists.list.delete');
  });

  test('no one signed in is refused; the lists are capped', async () => {
    const app = freshApp();
    expect((await send(app, `${P}/state`, { ip: AWAY })).status).toBe(401);
    const cookie = sessionFor(app, byRole(app.db, 'admin').id);
    for (let n = 0; n < LISTS_MAX; n += 1) await send(app, `${P}/lists`, { method: 'POST', body: { name: `List ${n}` }, cookie, ip: AWAY });
    expect((await send(app, `${P}/lists`, { method: 'POST', body: { name: 'One more' }, cookie, ip: AWAY })).status).toBe(400);
    const id = (await send(app, `${P}/state`, { cookie, ip: AWAY })).body.lists[0].id;
    for (let n = 0; n < ITEMS_MAX; n += 1) app.db.query("INSERT INTO lists_items (id, list_id, name, norm_name, created_at) VALUES (?, ?, ?, ?, '2026-12-16T00:00:00Z')").run(`i${n}`, id, `Thing ${n}`, `thing ${n}`);
    expect((await send(app, `${P}/lists/${id}/items`, { method: 'POST', body: { name: 'Too many' }, cookie, ip: AWAY })).status).toBe(400);
  });
});

describe('the family\'s lists at the kitchen wall', () => {
  test('the wall reads and writes from its own network only, names no person, and shows the most recently used lists', async () => {
    const app = freshApp();
    expect((await send(app, `${W}/state`, { ip: AWAY })).status).toBe(404);
    expect((await send(app, `${W}/lists`, { method: 'POST', body: { name: 'Hardware store' }, ip: AWAY })).status).toBe(404);

    let state = (await send(app, `${W}/lists`, { method: 'POST', body: { name: 'Hardware store', mark: '🔨' } })).body;
    const id = state.lists[0].id;
    state = (await send(app, `${W}/lists/${id}/items`, { method: 'POST', body: { name: 'Wood glue' } })).body;
    expect(state.lists[0].items).toEqual([{ id: expect.any(String), name: 'Wood glue', done: false }]);
    expect(app.db.query<{ created_by: string | null }, []>('SELECT created_by FROM lists_lists').get()!.created_by).toBeNull();
    expect(app.db.query<{ added_by: string | null }, []>('SELECT added_by FROM lists_items').get()!.added_by).toBeNull();
    state = (await send(app, `${W}/items/${state.lists[0].items[0].id}/done`, { method: 'POST', body: { done: true } })).body;
    expect(state.lists[0].done).toBe(1);
    for (const row of audits(app.db)) expect(row.actor).toContain('panel');

    for (let n = 0; n < WALL_LISTS + 2; n += 1) await send(app, `${W}/lists`, { method: 'POST', body: { name: `Trip ${n}` } });
    state = (await send(app, `${W}/state`)).body;
    expect(state.lists).toHaveLength(WALL_LISTS);
    expect(state.hidden).toBe(3);
    // The newest first, and a list written to comes back to the top (the others made a while ago).
    app.db.query("UPDATE lists_lists SET used_at = '2026-01-01T00:00:00.000Z'").run();
    await send(app, `${W}/lists/${id}/uncheck`, { method: 'POST' });
    expect((await send(app, `${W}/state`)).body.lists[0].id).toBe(id);
  });

  test('a grocery checked off at the wall is done everywhere, and its undo puts it back once', async () => {
    const app = freshApp();
    const G = '/api/panel/m/grocery';
    const bread = (await send(app, `${G}/items`, { method: 'POST', body: { name: 'Bread' } })).body;
    expect((await send(app, `${G}/items/${bread.id}/done`, { method: 'POST', ip: AWAY })).status).toBe(404);
    const done = await send(app, `${G}/items/${bread.id}/done`, { method: 'POST' });
    expect(done.status).toBe(200);
    expect(done.body.items).toEqual([]);
    expect((await send(app, `${G}/items/${bread.id}/done`, { method: 'POST' })).status).toBe(404);
    const back = await send(app, `${G}/items/${bread.id}/undo`, { method: 'POST' });
    expect(back.body.items.map((item: { name: string }) => item.name)).toEqual(['Bread']);
    // Done again, and bread put on the list anew: the undo leaves the list with one bread.
    await send(app, `${G}/items/${bread.id}/done`, { method: 'POST' });
    await send(app, `${G}/items`, { method: 'POST', body: { name: 'bread' } });
    const once = await send(app, `${G}/items/${bread.id}/undo`, { method: 'POST' });
    expect(once.body.items).toHaveLength(1);
    expect(audits(app.db).map(({ action }) => action)).toContain('grocery.panel.item.done');
  });

  test('a grocery a planned dinner needs says which dinner', async () => {
    const app = freshApp();
    setDinnerClock(() => new Date('2026-12-16T18:00:00-06:00'));
    await send(app, '/api/panel/m/grocery/dinner/2026-12-17', { method: 'PUT', body: { dish: 'Tacos' } });
    await send(app, '/api/panel/m/grocery/dinner/2026-12-17/needs', { method: 'POST', body: { name: 'Salsa' } });
    await send(app, '/api/panel/m/grocery/items', { method: 'POST', body: { name: 'salsa' } });
    await send(app, '/api/panel/m/grocery/items', { method: 'POST', body: { name: 'Milk' } });
    const items = (await send(app, '/api/panel/m/grocery/state')).body.items
      .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
    expect(items).toEqual([
      { id: expect.any(String), name: 'Milk', qty_note: null },
      { id: expect.any(String), name: 'salsa', qty_note: null, for: 'Thu' },
    ]);
  });
});

describe('the durable export', () => {
  test('every list and item exports to lists/lists.md and comes back exactly; an export from before Lists restores none', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, byRole(app.db, 'admin').id);
    const made = (await send(app, `${P}/lists`, { method: 'POST', body: { name: 'Christmas gifts', mark: '🎁' }, cookie, ip: AWAY })).body;
    const id = made.lists[0].id;
    await send(app, `${P}/lists/${id}/items`, { method: 'POST', body: { name: 'Scarf' }, cookie, ip: AWAY });
    const state = (await send(app, `${W}/lists/${id}/items`, { method: 'POST', body: { name: 'Board game' } })).body;
    await send(app, `${W}/items/${state.lists[0].items[0].id}/done`, { method: 'POST', body: { done: true } });
    await send(app, `${W}/lists`, { method: 'POST', body: { name: 'Empty one' } });

    const md = lists.exportContent(app.db).find(({ path }) => path === 'lists/lists.md')!.content!;
    expect(md).toContain('## 🎁 Christmas gifts');
    expect(md).toContain('- [x] Scarf');
    expect(md).toContain('- [ ] Board game');
    const dir = join(tmp, rid('lists-export'));
    writeExport(app.db, dir);
    const target = join(tmp, `${rid('lists-restored')}.sqlite`);
    const counts = restore(dir, target);
    expect(counts.lists_lists).toBe(2);
    expect(counts.lists_items).toBe(2);
    const restored = openDb(target, allMigrations());
    const all = (db: DB) => [
      db.query('SELECT * FROM lists_lists ORDER BY id').all(),
      db.query('SELECT * FROM lists_items ORDER BY id').all(),
    ];
    expect(all(restored)).toEqual(all(app.db));
    expect(lists.exportContent(restored).find(({ path }) => path === 'lists/lists.md')!.content).toBe(md);
    restored.close();

    const empty = openDb(join(tmp, `${rid('lists-none')}.sqlite`), allMigrations());
    lists.restore!(empty, [], { list: [], byUsername: () => undefined, byName: () => undefined, hasId: (_: unknown): _ is string => false }, new TextNormalization());
    expect(empty.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM lists_lists').get()!.n).toBe(0);
    empty.close();
  });
});

describe('the sheet\'s rules', () => {
  test('a pane pages with a turn cell only when its rows do not fit', () => {
    const rows = Array.from({ length: 25 }, (_, n) => n);
    expect(pageOf(rows.slice(0, 12), 0)).toEqual({ rows: rows.slice(0, 12), page: 0, pages: 1, left: 0 });
    expect(pageOf(rows, 0)).toEqual({ rows: rows.slice(0, 11), page: 0, pages: 3, left: 14 });
    expect(pageOf(rows, 2)).toEqual({ rows: rows.slice(22), page: 2, pages: 3, left: 0 });
    expect(pageOf(rows, 9).page).toBe(2);
  });

  test('groceries checked here stay struck through after the open ones, and the foot counts them', () => {
    const milk = { id: 'a', name: 'Milk', qty_note: null };
    const salsa = { id: 'b', name: 'Salsa', qty_note: null, for: 'Thu' };
    const rows = groceryRows([salsa], [milk, salsa]);
    expect(rows.map(({ name, done }) => [name, done])).toEqual([['Salsa', false], ['Milk', true]]);
    expect(groceryFoot(rows)).toBe('1 from the dinner board · 1 checked off');
    expect(groceryFoot([])).toBe('Tap a thing when it’s in the cart.');
  });

  test('the words for a list, its count, the picks and a typed name', () => {
    expect(listSub({ open: 0, done: 0 })).toBe('Nothing on it yet');
    expect(listSub({ open: 6, done: 3 })).toBe('6 to go · 3 checked');
    expect(listSub({ open: 0, done: 2 })).toBe('All 2 checked');
    expect(railCount({ open: 0, done: 0 })).toBe('empty');
    expect(railCount({ open: 4, done: 1 })).toBe('4');
    expect(newListPicks(['packing', 'Costco '])).not.toContain('Packing');
    expect(newListPicks(['packing', 'Costco '])).not.toContain('Costco');
    expect(cleanName('  Camping   trip ')).toBe('Camping trip');
    expect(weekDinners([{ day: '2026-12-16' }, { day: '2026-12-22' }, { day: '2026-12-23' }, { day: '2026-12-15' }], '2026-12-16')).toBe(2);
  });

  test('the header button: words and a count when wide, the mark and count when timers run, no count at none', () => {
    const wide = renderToStaticMarkup(createElement(ListsButton, { counts: { needs: 4, dinners: 2 }, compact: false }));
    expect(wide).toContain('LISTS');
    expect(wide).toContain('aria-label="Lists: 4 on the grocery list"');
    expect(wide).toContain('>4</span>');
    const small = renderToStaticMarkup(createElement(ListsButton, { counts: { needs: 0, dinners: 0 }, compact: true }));
    expect(small).not.toContain('LISTS');
    expect(small).toContain('data-compact="true"');
    expect(small).not.toContain('wall-lists-count');
  });
});
