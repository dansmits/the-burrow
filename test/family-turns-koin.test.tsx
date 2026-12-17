/**
 * FAMILY's second page, TURNS · KOIN (approved mockup
 * var/mockup-family-page.html, frame A): whose turn it is for the shared
 * chores, and what each child is saving for. Every chore, thing and price here
 * is made up.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanupTasks } from './fixtures/tasks.ts';
import { koinHouse } from './fixtures/koin.ts';
import { userId } from '../server/seed.ts';
import { exportKoin, restoreKoin } from '../server/modules/tasks/koin-restore.ts';
import type { TasksBoard, TasksTurn } from '../client/src/api.ts';
import { FAMILY_PAGES } from '../client/src/wall/views/WallFamily.tsx';
import { FamilyKoin, FamilyTurns, goalPercent, goalWords, moreTurnsWords, TURN_ROWS } from '../client/src/wall/views/FamilyTurnsKoin.tsx';
import { KoinShopView } from '../client/src/wall/koin/KoinShop.tsx';
import type { WallShop } from '../client/src/wall/koin/koin-wall.ts';

const HOUSE = '192.0.2.150';
let saved: string | undefined;
beforeEach(() => { saved = process.env.BURROW_WALL_NETS; process.env.BURROW_WALL_NETS = '192.0.2.0/24'; });
afterEach(() => { if (saved === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = saved; cleanupTasks(); });

type House = ReturnType<typeof koinHouse>;
const wallFrom = (h: House, path: string, method = 'GET', body?: unknown, session?: string) =>
  h.app.fetch(new Request(`http://burrow.local/api/panel/m/tasks${path}`, { method, headers: { host: 'burrow.local', 'content-type': 'application/json', ...(session ? { 'x-burrow-wall-session': session } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), HOUSE);
const item = async (h: House, name: string, price: number, picture = 'kite') => {
  const res = await h.call('Sam', '/api/m/tasks/koin/items', 'POST', { name, picture, price });
  if (res.status !== 200) throw new Error(`item ${res.status} ${await res.text()}`);
  return (await res.json() as { id: string }).id;
};
const give = async (h: House, name: string, amount: number) => {
  const res = await h.call('Sam', '/api/m/tasks/koin/hand', 'POST', { user_id: userId(name), amount, reason: 'A made-up reason', request_key: crypto.randomUUID() });
  if (res.status !== 200) throw new Error(`give ${res.status}`);
};
const board = async (h: House) => (await (await wallFrom(h, '/today')).json()) as TasksBoard;

describe('whose turn', () => {
  test('a chore that takes turns lists who has it next and who after; a chore everyone does is not listed', async () => {
    const h = koinHouse();
    const turns = await h.task({ name: 'Empty the made-up bin', who: [userId('Nora'), userId('Eli')], mode: 'turns', start_person: userId('Nora') });
    const each = await h.task({ name: 'Feed the made-up fish', who: [userId('Nora'), userId('Eli')] });
    const rows = (await board(h)).turns ?? [];
    const bin = rows.find((row) => row.task_id === turns);
    expect(bin).toMatchObject({ name: 'Empty the made-up bin', now: { id: userId('Nora'), name: 'Nora' }, next: { id: userId('Eli'), name: 'Eli' } });
    expect(bin?.repeat).toBeTruthy();
    expect(rows.some((row) => row.task_id === each)).toBe(false);
  });

  test('an archived chore is gone from the card', async () => {
    const h = koinHouse();
    const turns = await h.task({ name: 'Sweep the made-up porch', who: [userId('Nora'), userId('Eli')], mode: 'turns' });
    expect((await h.call('Sam', `/api/m/tasks/tasks/${turns}/archive`, 'POST')).status).toBe(200);
    expect(((await board(h)).turns ?? []).some((row) => row.task_id === turns)).toBe(false);
  });

  test('the card holds five rows and says what else is coming', () => {
    const person = (name: string) => ({ id: `u-${name}`, name, glyph: name[0]! });
    const rows: TasksTurn[] = ['Dishes', 'Trash', 'Dogs', 'Bath', 'Table', 'Plants', 'Laundry'].map((name, i) => ({ task_id: `t${i}`, name, picture: 'any', repeat: 'every day', day: '2026-12-15', now: person('Nora'), next: person('Eli') }));
    expect(moreTurnsWords(rows, TURN_ROWS)).toBe('+2 more turns · Plants: Nora');
    expect(moreTurnsWords(rows.slice(0, 6), TURN_ROWS)).toBe('+1 more turn · Plants: Nora');
    expect(moreTurnsWords(rows.slice(0, 5), TURN_ROWS)).toBeNull();
    const html = renderToStaticMarkup(createElement(FamilyTurns, { turns: rows }));
    expect(html.match(/data-turn=/g)?.length).toBe(5);
    expect(html).toContain('then Eli');
    expect(renderToStaticMarkup(createElement(FamilyTurns, { turns: [] }))).toContain('No chores take turns yet');
  });
});

describe('what each child is saving for', () => {
  test('she picks a thing in her shop with her own PIN; the family page shows it, her Koin and how far', async () => {
    const h = koinHouse();
    const kite = await item(h, 'A made-up kite', 20);
    h.switchOn('Nora');
    await give(h, 'Nora', 5);
    const session = await h.wall('Nora');
    const shop = await (await wallFrom(h, '/koin/goal', 'POST', { item_id: kite }, session)).json() as WallShop;
    expect(shop.goal).toBe(kite);
    const nora = (await board(h)).lists.find((list) => list.id === userId('Nora'));
    expect(nora?.goal).toEqual({ item: { id: kite, name: 'A made-up kite', picture: 'kite', price: 20 }, have: 5, more: 15 });
    expect((await board(h)).shop?.map((entry) => entry.id)).toEqual([kite]);
    const audits = h.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'tasks.koin.goal'").get();
    expect(audits?.n).toBe(1);
  });

  test('a parent\'s PIN, another address or a thing not in the shop sets nothing', async () => {
    const h = koinHouse();
    const kite = await item(h, 'A made-up kite', 20);
    h.switchOn('Nora');
    const parentAtWall = await h.wall('Nora', 'Sam');
    expect((await wallFrom(h, '/koin/goal', 'POST', { item_id: kite }, parentAtWall)).status).toBe(403);
    const session = await h.wall('Nora');
    const away = await h.app.fetch(new Request('http://burrow.local/api/panel/m/tasks/koin/goal', { method: 'POST', headers: { host: 'burrow.local', 'content-type': 'application/json', 'x-burrow-wall-session': session }, body: JSON.stringify({ item_id: kite }) }), '198.51.100.204');
    expect(away.status).toBe(404);
    expect((await wallFrom(h, '/koin/goal', 'POST', { item_id: 'item_made_up' }, session)).status).toBe(409);
    expect((await wallFrom(h, '/koin/goal', 'POST', { item_id: kite, extra: 1 }, session)).status).toBe(400);
    expect(h.db.query('SELECT * FROM tasks_koin_goals').all()).toEqual([]);
  });

  test('asking for the thing reaches the goal; a thing taken out of the shop is no goal', async () => {
    const h = koinHouse();
    const kite = await item(h, 'A made-up kite', 4);
    const fort = await item(h, 'A made-up fort', 50, 'fort');
    h.switchOn('Nora');
    await give(h, 'Nora', 10);
    const session = await h.wall('Nora');
    await wallFrom(h, '/koin/goal', 'POST', { item_id: kite }, session);
    expect((await board(h)).lists.find((list) => list.id === userId('Nora'))?.goal?.more).toBe(0);
    const asked = await (await wallFrom(h, '/koin/requests', 'POST', { item_id: kite, request_key: crypto.randomUUID(), price: 4 }, session)).json() as { state: string; shop: WallShop };
    expect(asked.state).toBe('asked');
    expect(asked.shop.goal).toBeNull();
    await wallFrom(h, '/koin/goal', 'POST', { item_id: fort }, session);
    expect((await h.call('Sam', `/api/m/tasks/koin/items/${fort}/archive`, 'POST')).status).toBe(200);
    expect((await board(h)).lists.find((list) => list.id === userId('Nora'))?.goal).toBeNull();
  });

  test('goals go out in tasks/koin.json and come back; a house with none exports as before', async () => {
    const h = koinHouse();
    const kite = await item(h, 'A made-up kite', 20);
    h.switchOn('Nora');
    const names = (id: string) => (id === userId('Nora') ? 'Nora' : id === userId('Sam') ? 'Sam' : id);
    expect(JSON.parse(exportKoin(h.db, names)!.content)).not.toHaveProperty('goals');
    await wallFrom(h, '/koin/goal', 'POST', { item_id: kite }, await h.wall('Nora'));
    const file = exportKoin(h.db, names)!;
    expect(JSON.parse(file.content).goals).toEqual([{ user_id: 'Nora', item_id: kite, set_at: expect.any(String) }]);
    const other = koinHouse();
    other.db.transaction(() => restoreKoin(other.db, file.content, (value) => (value === 'Nora' ? userId('Nora') : value === 'Sam' ? userId('Sam') : null)))();
    expect(other.db.query('SELECT user_id, item_id FROM tasks_koin_goals').all()).toEqual([{ user_id: userId('Nora'), item_id: kite }]);
  });
});

describe('the page on the wall', () => {
  test('the second page is Turns · Credits', () => {
    expect(FAMILY_PAGES.map((page) => page.label)).toEqual(['Tasks', 'Turns · Credits']);
  });

  test('a goal\'s words and bar', () => {
    expect(goalWords(15)).toBe('15 more to go');
    expect(goalWords(0)).toBe('Ready to ask for!');
    expect(goalPercent(5, 20)).toBe(25);
    expect(goalPercent(30, 20)).toBe(100);
    expect(goalPercent(-3, 20)).toBe(0);
  });

  test('each child who earns gets a row she can tap; one who does not earn is not listed', () => {
    const list = (id: string, name: string, koin: number | null, goal: TasksBoard['lists'][number]['goal'] = null) =>
      ({ id, name, glyph: name[0]!, items: [], koin: koin === null ? null : { balance: koin, waiting: 0, newest: null }, goal });
    const kite = { id: 'i1', name: 'A made-up kite', picture: 'kite', price: 20 };
    const board: TasksBoard = { day: '2026-12-15', current_part: 'evening', lists: [list('u1', 'Nora', 5, { item: kite, have: 5, more: 15 }), list('u2', 'Eli', 9), list('u3', 'Cora', null)], shop: [kite] };
    const taps: string[] = [];
    const html = renderToStaticMarkup(createElement(FamilyKoin, { board, coinName: 'Made-up Koin', onPerson: (id: string) => taps.push(id) }));
    expect(html.match(/data-saver=/g)?.length).toBe(2);
    expect(html).toContain('A made-up kite');
    expect(html).toContain('15 more to go');
    expect(html).toContain('width:25%');
    expect(html).toContain('No goal yet');
    expect(html).not.toContain('Cora');
    expect(html).toContain('Made-up Koin');
  });

  test('her shop offers Save for this on what she cannot get yet, and marks her goal', () => {
    const shop: WallShop = {
      user_id: 'u1', balance: 5, most_waiting: 3, waiting: [], answered: [], goal: 'i2',
      items: [
        { id: 'i1', name: 'A made-up sticker', picture: 'gift', price: 3, can: true, more: 0, asked: false },
        { id: 'i2', name: 'A made-up kite', picture: 'kite', price: 20, can: false, more: 15, asked: false },
        { id: 'i3', name: 'A made-up fort', picture: 'fort', price: 50, can: false, more: 45, asked: false },
      ],
    };
    const view = (canAsk: boolean) => renderToStaticMarkup(createElement(KoinShopView, { shop, page: 0, line: '', sheet: null, asking: null, canAsk, onAsk: () => {}, onGoal: () => {}, onPage: () => {}, onSheet: () => {} }));
    const html = view(true);
    expect(html.match(/>Ask for it</g)?.length).toBe(1);
    expect(html.match(/Saving for this/g)?.length).toBe(1);
    expect(html.match(/>Save for this</g)?.length).toBe(1);
    expect(html).toContain('data-goal="true"');
    // A parent's PIN opened her list: nothing to pick.
    expect(view(false)).not.toContain('>Save for this<');
  });
});
