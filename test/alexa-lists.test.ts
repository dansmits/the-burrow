/**
 * ALEXA LISTS (Dan, 2026-12-17): the house's Alexa lists kept the same as the
 * Burrow's Groceries and family lists, both ways, through Home Assistant's
 * to-do lists. A fake Alexa stands in for Home Assistant; every list and item
 * here is made up.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import type { DB } from '../server/db.ts';
import { HomeAssistantClient, todoItems, type HATodoChange, type HATodoItem, type HATodoList } from '../server/ha.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { PENDING_MS, syncAll, type TodoPort } from '../server/modules/alexa/sync.ts';
import { addItem, checkItem, clearChecked } from '../server/modules/lists/store.ts';
import { seedUsers } from '../server/seed.ts';
import { groceryChoices, inStep, whereShown, type AlexaListsPage } from '../client/src/screens/settings/AlexaListsSection.tsx';
import { SETTINGS_SECTIONS } from '../client/src/screens/settings/sections.tsx';

type App = ReturnType<typeof createApp>;

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-alexa-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('alexa')}.sqlite`));
  seedUsers(app.db);
  return app;
}

/** Alexa, as Home Assistant shows it: lists of items, each with a uid. `shape` is how Alexa writes what it is sent. */
class FakeAlexa implements TodoPort {
  readonly items_ = new Map<string, HATodoItem[]>();
  readonly sent: { entity: string; change: HATodoChange }[] = [];
  private n = 0;
  hidden = new Set<string>();
  constructor(public found: HATodoList[], public shape: (text: string) => string = (text) => text) {
    for (const list of found) this.items_.set(list.entity_id, []);
  }
  async lists() { return this.found.filter((list) => !this.hidden.has(list.entity_id)); }
  async items(entity: string) { return (this.items_.get(entity) ?? []).map((item) => ({ ...item })); }
  async change(entity: string, change: HATodoChange) {
    this.sent.push({ entity, change });
    const items = this.items_.get(entity)!;
    if (change.service === 'add_item') this.put(entity, change.item);
    else if (change.service === 'remove_item') this.items_.set(entity, items.filter((item) => !change.item.includes(item.uid)));
    else {
      const item = items.find((one) => one.uid === change.item)!;
      if (change.rename) item.summary = this.shape(change.rename);
      if (change.status) item.status = change.status;
    }
  }
  /** Someone talking to an Echo, or using the Alexa app. */
  put(entity: string, summary: string, status: HATodoItem['status'] = 'needs_action'): string {
    const uid = `uid-${++this.n}`;
    this.items_.get(entity)!.push({ uid, summary: this.shape(summary), status });
    return uid;
  }
  find(entity: string, summary: string) { return this.items_.get(entity)!.find((item) => item.summary === summary); }
}

const GROCERY = 'todo.fake_account_grocery';
const SHOPPING = 'todo.fake_account_shopping_list';
const BEACH = 'todo.fake_account_beach';
const ALEXA_LISTS: HATodoList[] = [
  { entity_id: SHOPPING, name: 'Shopping list' },
  { entity_id: GROCERY, name: 'Grocery' },
  { entity_id: BEACH, name: 'Beach' },
];

let clock = Date.parse('2026-12-17T20:00:00Z');
const sync = (db: DB, alexa: FakeAlexa) => syncAll(db, alexa, (clock += 1_000));
const groceries = (db: DB) => db.query<{ id: string; name: string; state: string }, []>(
  'SELECT id, name, state FROM grocery_items ORDER BY created_at, rowid',
).all();
const listId = (db: DB, name: string) => db.query<{ id: string }, [string]>('SELECT id FROM lists_lists WHERE name = ?').get(name)?.id;
const listItems = (db: DB, name: string) => db.query<{ id: string; name: string; done: number }, [string]>(
  'SELECT i.id, i.name, i.done_at IS NOT NULL AS done FROM lists_items i JOIN lists_lists l ON l.id = i.list_id WHERE l.name = ? ORDER BY i.created_at, i.rowid',
).all(name);
const log = () => () => undefined;
const open = (alexa: FakeAlexa, entity: string) => alexa.items_.get(entity)!.filter((item) => item.status === 'needs_action').map((item) => item.summary);

describe('Alexa lists, kept the same both ways', () => {
  test('every Alexa list comes in: Grocery is the Groceries, the rest are family lists Alexa owns; checked-off history stays in Alexa', async () => {
    const { db } = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    alexa.put(GROCERY, 'Milk');
    alexa.put(GROCERY, 'Old bread', 'completed');
    alexa.put(BEACH, 'Sunscreen');
    alexa.put(SHOPPING, 'Batteries');

    const report = await sync(db, alexa);
    expect(report.error).toBeNull();
    expect(report.lists.find((list) => list.entity_id === GROCERY)?.burrow).toBe('groceries');
    expect(groceries(db).map((row) => [row.name, row.state])).toEqual([['Milk', 'active']]);
    expect(listItems(db, 'Beach').map((row) => row.name)).toEqual(['Sunscreen']);
    expect(listItems(db, 'Shopping list').map((row) => row.name)).toEqual(['Batteries']);
    expect(listId(db, 'Grocery')).toBeUndefined();
    // Nothing came back the other way, and a second sync changes nothing.
    expect(alexa.sent).toEqual([]);
    await sync(db, alexa);
    expect(alexa.sent).toEqual([]);
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE actor LIKE '%alexa%'").get()).toMatchObject({ n: expect.any(Number) });
  });

  test('an add here goes to Alexa and links once Alexa shows it, even when Alexa writes it its own way', async () => {
    const { db } = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS, (text) => text.charAt(0).toUpperCase() + text.slice(1));
    await sync(db, alexa);
    db.query("INSERT INTO grocery_items (id, name, norm_name, state, created_at) VALUES ('gri_eggs', 'eggs', 'eggs', 'active', '2026-12-17T20:00:00Z')").run();
    addItem(db, listId(db, 'Beach')!, 'towels', null, log());

    await sync(db, alexa);
    expect(open(alexa, GROCERY)).toEqual(['Eggs']);
    expect(open(alexa, BEACH)).toEqual(['Towels']);
    // Alexa's capital comes back once, and then the two sides agree: nothing more is sent.
    await sync(db, alexa);
    expect(groceries(db).map((row) => row.name)).toEqual(['Eggs']);
    expect(listItems(db, 'Beach').map((row) => row.name)).toEqual(['Towels']);
    const sent = alexa.sent.length;
    await sync(db, alexa);
    await sync(db, alexa);
    expect(alexa.sent.length).toBe(sent);
    expect(open(alexa, GROCERY)).toEqual(['Eggs']);
  });

  test('checking off either side checks off both, and unchecking comes back', async () => {
    const { db } = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    alexa.put(GROCERY, 'Milk');
    alexa.put(BEACH, 'Sunscreen');
    alexa.put(BEACH, 'Hat');
    await sync(db, alexa);

    // Bought at the wall: completed in Alexa.
    db.query("UPDATE grocery_items SET state = 'done', resolved_at = '2026-12-17T21:00:00Z' WHERE name = 'Milk'").run();
    checkItem(db, listItems(db, 'Beach')[0]!.id, true, log());
    await sync(db, alexa);
    expect(alexa.find(GROCERY, 'Milk')?.status).toBe('completed');
    expect(alexa.find(BEACH, 'Sunscreen')?.status).toBe('completed');

    // Checked in the Alexa app: checked here; unchecked there, unchecked here.
    alexa.find(BEACH, 'Hat')!.status = 'completed';
    alexa.find(BEACH, 'Sunscreen')!.status = 'needs_action';
    await sync(db, alexa);
    expect(listItems(db, 'Beach').map((row) => [row.name, row.done])).toEqual([['Sunscreen', 0], ['Hat', 1]]);

    // A bought grocery wanted again in Alexa is on the list again.
    alexa.find(GROCERY, 'Milk')!.status = 'needs_action';
    await sync(db, alexa);
    expect(groceries(db).map((row) => [row.name, row.state])).toEqual([['Milk', 'active']]);
  });

  test('when both sides moved the same line since the last sync, the Burrow wins', async () => {
    const { db } = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    alexa.put(BEACH, 'Hat');
    await sync(db, alexa);
    checkItem(db, listItems(db, 'Beach')[0]!.id, true, log());
    // Meanwhile, in the Alexa app: renamed, and still unchecked.
    alexa.find(BEACH, 'Hat')!.summary = 'Sun hat';
    await sync(db, alexa);
    expect(listItems(db, 'Beach').map((row) => [row.name, row.done])).toEqual([['Sun hat', 1]]);
    expect(alexa.find(BEACH, 'Sun hat')?.status).toBe('completed');
  });

  test('cleared here is deleted in Alexa; deleted in Alexa is off the list here (a grocery is bought)', async () => {
    const { db } = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    alexa.put(GROCERY, 'Milk');
    alexa.put(BEACH, 'Sunscreen');
    alexa.put(BEACH, 'Hat');
    await sync(db, alexa);

    checkItem(db, listItems(db, 'Beach')[0]!.id, true, log());
    await sync(db, alexa);
    clearChecked(db, listId(db, 'Beach')!, log());
    await sync(db, alexa);
    expect(alexa.items_.get(BEACH)!.map((item) => item.summary)).toEqual(['Hat']);

    alexa.items_.set(BEACH, []);
    alexa.items_.set(GROCERY, []);
    await sync(db, alexa);
    expect(listItems(db, 'Beach')).toEqual([]);
    expect(groceries(db).map((row) => [row.name, row.state])).toEqual([['Milk', 'done']]);
  });

  test('a rename in Alexa renames here, a list renamed in the Alexa app is renamed here', async () => {
    const { db } = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    alexa.put(BEACH, 'Sunscreen');
    await sync(db, alexa);
    alexa.find(BEACH, 'Sunscreen')!.summary = 'SPF 50 sunscreen';
    alexa.found = alexa.found.map((list) => list.entity_id === BEACH ? { ...list, name: 'Beach trip' } : list);
    await sync(db, alexa);
    expect(listItems(db, 'Beach trip').map((row) => row.name)).toEqual(['SPF 50 sunscreen']);
    expect(listId(db, 'Beach')).toBeUndefined();
  });

  test('a line both sides already had is linked, not doubled; a second open copy in Alexa is deleted from Alexa', async () => {
    const { db } = freshApp();
    db.query("INSERT INTO grocery_items (id, name, norm_name, state, created_at) VALUES ('gri_milk', 'milk', 'milk', 'active', '2026-12-17T20:00:00Z')").run();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    alexa.put(GROCERY, 'Milk');
    await sync(db, alexa);
    expect(groceries(db).length).toBe(1);
    expect(open(alexa, GROCERY)).toEqual(['Milk']);

    alexa.put(GROCERY, 'milk');
    await sync(db, alexa);
    expect(open(alexa, GROCERY)).toEqual(['Milk']);
    expect(groceries(db).length).toBe(1);
  });

  test('a family list of the same name is adopted; an add Alexa never shows is sent again', async () => {
    const { db } = freshApp();
    const made = db.query("INSERT INTO lists_lists (id, name, norm_name, mark, created_at, used_at) VALUES ('lst_beach', 'beach', 'beach', '🧳', '2026-12-17T20:00:00Z', '2026-12-17T20:00:00Z')");
    made.run();
    addItem(db, 'lst_beach', 'Towels', null, log());
    const alexa = new FakeAlexa(ALEXA_LISTS);
    const swallowed: string[] = [];
    const real = alexa.change.bind(alexa);
    alexa.change = async (entity, change) => {
      if (change.service === 'add_item' && swallowed.length === 0) { swallowed.push(change.item); alexa.sent.push({ entity, change }); return; }
      return real(entity, change);
    };
    await sync(db, alexa);
    expect(listId(db, 'beach')).toBe('lst_beach');
    expect(open(alexa, BEACH)).toEqual([]);
    clock += PENDING_MS + 1;
    await sync(db, alexa);
    expect(open(alexa, BEACH)).toEqual(['Towels']);
  });

  test('a list Home Assistant no longer has is the house\'s own again', async () => {
    const { db } = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    alexa.put(BEACH, 'Hat');
    await sync(db, alexa);
    expect(db.query('SELECT COUNT(*) AS n FROM alexa_lists').get()).toEqual({ n: 2 });
    alexa.hidden.add(BEACH);
    await sync(db, alexa);
    expect(db.query('SELECT entity_id FROM alexa_lists').all()).toEqual([{ entity_id: SHOPPING }]);
    expect(listItems(db, 'Beach').map((row) => row.name)).toEqual(['Hat']);
  });
});

describe('Alexa lists in the Burrow', () => {
  const sessionFor = (app: App, user: string) => {
    const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
    app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(raw), user, new Date().toISOString(), '2099-01-01T00:00:00Z', 'alexa-test');
    return `${COOKIE}=${raw}`;
  };
  const byRole = (db: DB, role: 'admin' | 'member') =>
    db.query<{ id: string }, [string]>('SELECT id FROM users WHERE role = ? AND disabled_at IS NULL ORDER BY sort, id').get(role)!;
  async function send(app: App, path: string, cookie: string, init: { method?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { host: 'burrow.local', cookie };
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    const response = await app.fetch(new Request(`http://burrow.local${path}`, {
      method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }), '198.51.100.7');
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
  }

  test("Alexa's lists wear its name and refuse a rename or delete here; their mark and items are the family's", async () => {
    const app = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    await sync(app.db, alexa);
    const cookie = sessionFor(app, byRole(app.db, 'member').id);
    const state = await send(app, '/api/m/lists/state', cookie);
    const beach = state.body.lists.find((list: { name: string }) => list.name === 'Beach');
    expect(beach.owner).toBe('Alexa');
    expect((await send(app, `/api/m/lists/lists/${beach.id}`, cookie, { method: 'PATCH', body: { name: 'Lake' } })).status).toBe(400);
    expect((await send(app, `/api/m/lists/lists/${beach.id}`, cookie, { method: 'DELETE' })).status).toBe(400);
    expect((await send(app, `/api/m/lists/lists/${beach.id}`, cookie, { method: 'PATCH', body: { mark: '🧳' } })).status).toBe(200);
    expect((await send(app, `/api/m/lists/lists/${beach.id}/items`, cookie, { method: 'POST', body: { name: 'Towels' } })).status).toBe(200);
    // The Groceries are Alexa's too while an Alexa list is them.
    expect(state.body.groceries_owner).toBe('Alexa');
    expect((await send(app, '/api/m/alexa/settings', sessionFor(app, byRole(app.db, 'admin').id), { method: 'PUT', body: { grocery: 'none' } })).status).toBe(200);
    await sync(app.db, alexa);
    expect((await send(app, '/api/m/lists/state', cookie)).body.groceries_owner).toBeNull();
  });

  test('a parent turns the sync off and picks the Groceries list; a member may not; turned off, the lists are the house\'s', async () => {
    const app = freshApp();
    const alexa = new FakeAlexa(ALEXA_LISTS);
    await sync(app.db, alexa);
    const parent = sessionFor(app, byRole(app.db, 'admin').id);
    const member = sessionFor(app, byRole(app.db, 'member').id);
    expect((await send(app, '/api/m/alexa/settings', member, { method: 'PUT', body: { enabled: false } })).status).toBe(403);
    expect((await send(app, '/api/m/alexa/settings', parent, { method: 'PUT', body: { grocery: 'nope' } })).status).toBe(400);

    const picked = await send(app, '/api/m/alexa/settings', parent, { method: 'PUT', body: { grocery: SHOPPING } });
    expect(picked.status).toBe(200);
    expect(picked.body).toMatchObject({ enabled: true, grocery: SHOPPING });
    alexa.put(SHOPPING, 'Bananas');
    const report = await sync(app.db, alexa);
    expect(report.lists.find((list) => list.entity_id === SHOPPING)?.burrow).toBe('groceries');
    expect(report.lists.find((list) => list.entity_id === GROCERY)?.burrow).toEqual(expect.stringMatching(/^lst/));
    expect(groceries(app.db).map((row) => row.name)).toEqual(['Bananas']);

    expect((await send(app, '/api/m/alexa/settings', parent, { method: 'PUT', body: { enabled: false } })).body.enabled).toBe(false);
    const state = await send(app, '/api/m/lists/state', member);
    expect(state.body.lists.every((list: { owner: string | null }) => list.owner === null)).toBe(true);
    alexa.put(BEACH, 'Ignored while off');
    await sync(app.db, alexa);
    expect(listItems(app.db, 'Beach')).toEqual([]);
    expect(app.db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'alexa.settings'").get()).toEqual({ n: 2 });
  });
});

describe("the house client's to-do door", () => {
  test('reads a get_items answer and keeps only well-formed items', () => {
    expect(todoItems(BEACH, { service_response: { [BEACH]: { items: [
      { uid: 'a', summary: 'Hat', status: 'needs_action' },
      { uid: 'b', summary: 'Towel', status: 'completed', description: 'blue' },
      { uid: '', summary: 'No uid', status: 'needs_action' },
      { uid: 'c', summary: 'Odd', status: 'maybe' },
    ] } } })).toEqual([
      { uid: 'a', summary: 'Hat', status: 'needs_action' },
      { uid: 'b', summary: 'Towel', status: 'completed' },
    ]);
    expect(todoItems(BEACH, { service_response: {} })).toBeNull();
  });

  test('sends only add, update and remove, on a todo entity, with bounded plain text', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const client = new HomeAssistantClient('http://ha.local:8123', 'token', {
      fetch: (async (url: URL | string, init?: RequestInit) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return new Response('[]', { status: 200 });
      }) as typeof fetch,
    });
    await client.todoChange(BEACH, { service: 'add_item', item: 'Hat' });
    await client.todoChange(BEACH, { service: 'update_item', item: 'uid-1', status: 'completed' });
    await client.todoChange(BEACH, { service: 'remove_item', item: ['uid-1'] });
    expect(calls).toEqual([
      { url: 'http://ha.local:8123/api/services/todo/add_item', body: { item: 'Hat', entity_id: BEACH } },
      { url: 'http://ha.local:8123/api/services/todo/update_item', body: { item: 'uid-1', status: 'completed', entity_id: BEACH } },
      { url: 'http://ha.local:8123/api/services/todo/remove_item', body: { item: ['uid-1'], entity_id: BEACH } },
    ]);
    for (const [entity, change] of [
      ['light.kitchen', { service: 'add_item', item: 'Hat' }],
      [BEACH, { service: 'add_item', item: '' }],
      [BEACH, { service: 'add_item', item: 'x'.repeat(256) }],
      [BEACH, { service: 'add_item', item: 'bell\u0007' }],
      [BEACH, { service: 'update_item', item: 'uid-1' }],
      [BEACH, { service: 'remove_item', item: [] }],
      [BEACH, { service: 'remove_all', item: 'x' }],
    ] as [string, HATodoChange][]) {
      await expect(client.todoChange(entity, change)).rejects.toThrow('not available');
    }
    expect(calls.length).toBe(3);
  });
});

describe('Settings › The House › Alexa lists', () => {
  const page = (over: Partial<AlexaListsPage> = {}): AlexaListsPage => ({
    connected: true, checked: true, enabled: true, grocery: 'auto', last_sync: null, error: null,
    lists: [
      { entity_id: SHOPPING, name: 'Shopping list', burrow: 'lst_a', burrow_name: 'Shopping list', open: 4 },
      { entity_id: GROCERY, name: 'Grocery', burrow: 'groceries', burrow_name: 'Groceries', open: 10 },
    ],
    ...over,
  });

  test('sits in The House, after the intercom', () => {
    const house = SETTINGS_SECTIONS.filter((section) => section.group === 'house').map((section) => section.id);
    expect(house.indexOf('alexa-lists')).toBe(house.indexOf('intercom') + 1);
  });

  test('says when the lists last matched, where each lives, and what the Groceries picker offers', () => {
    const now = Date.parse('2026-12-17T20:00:00Z');
    expect(inStep(null, now)).toBeNull();
    expect(inStep('2026-12-17T19:59:52Z', now)).toBe('In step 8 seconds ago.');
    expect(inStep('2026-12-17T19:56:00Z', now, 'Last in step')).toBe('Last in step 4 minutes ago.');
    expect(whereShown(page().lists[1]!)).toEqual({ where: 'Groceries', count: '10 to get' });
    expect(whereShown(page().lists[0]!)).toEqual({ where: 'a family list', count: '4 to go' });
    expect(whereShown({ ...page().lists[0]!, burrow: null })).toEqual({ where: 'not on the wall', count: 'the Burrow is full of lists' });
    expect(groceryChoices(page())).toEqual([
      { value: 'auto', words: 'Grocery (found by its name)' },
      { value: SHOPPING, words: 'Shopping list' },
      { value: 'none', words: 'None: keep Groceries apart' },
    ]);
    expect(groceryChoices(page({ grocery: 'todo.gone', lists: [page().lists[0]!] })).map((choice) => choice.words)).toEqual([
      'The list called Grocery (none yet)', 'Shopping list', 'A list Alexa no longer has', 'None: keep Groceries apart',
    ]);
  });
});
