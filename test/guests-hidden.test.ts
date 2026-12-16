import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE, createUser, setGrants } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

function household() {
  const dir = mkdtempSync(join(tmpdir(), 'guests-hidden-'));
  const app = createApp(join(dir, 'db.sqlite'));
  cleanups.push(() => { app.db.close(); rmSync(dir, { recursive: true, force: true }); });
  seedUsers(app.db);
  const guest = createUser(app.db, { name: 'Visiting Nana', username: 'visiting.nana', role: 'guest', auth_kind: 'password', glyph: '🧪' });
  const other = createUser(app.db, { name: 'Guest fixture __other__', username: 'fixture.other', role: 'guest', auth_kind: 'password', glyph: 'O' });
  for (const person of [guest, other]) setGrants(app.db, person.id, ['grocery']);
  const cookies = new Map<string, string>();
  async function call(who: string, path: string, body?: unknown) {
    if (!cookies.has(who)) {
      const raw = rid('session');
      app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)')
        .run(sha256(raw), who, new Date().toISOString(), '2099-01-01T00:00:00Z');
      cookies.set(who, `${COOKIE}=${raw}`);
    }
    const response = await app.fetch(new Request(`http://burrow.local/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie: cookies.get(who)!, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    const value = await response.json();
    expect(response.status, `${path}: ${JSON.stringify(value)}`).toBe(200);
    return value as any;
  }
  return { app, guest, other, call, viewers: [userId('Nora'), userId('Alex'), other.id] };
}

function anonymous(value: unknown, guest: { id: string; name: string; glyph: string }) {
  const text = JSON.stringify(value);
  expect(text).not.toContain(guest.name);
  expect(text).not.toContain(guest.glyph);
  expect(text).not.toContain(guest.id);
}

test('ISC-6: grocery masks adders and filters requesters on reads and write responses, retaining self', async () => {
  const { guest, call, viewers } = household();
  const item = await call(guest.id, '/m/grocery/items', { name: '__privacy_fixture_grocery__' });
  expect(item.added_by_name).toBe(guest.name);
  expect((await call(guest.id, '/m/grocery/items', { name: item.name })).requesters).toContain(guest.name);
  for (const viewer of viewers) {
    const state = await call(viewer, '/m/grocery/state');
    anonymous(state, guest);
    expect(state.items).toHaveLength(1);
    expect(state.items[0].added_by_name).toBe('the house');
    anonymous(await call(viewer, '/m/grocery/items', { name: item.name }), guest);
  }
  anonymous(await call(userId('Nora'), `/m/grocery/items/${item.id}/done`, {}), guest);
});

test('ISC-377: guest helper documents the named-person Keeper carve-out', () => {
  const source = readFileSync(new URL('../server/lib/guests.ts', import.meta.url), 'utf8');
  const header = source.match(/\/\*\*([\s\S]*?)\*\//)?.[1];
  expect(header).toBeDefined();
  expect(header).not.toContain('including on Keeper views');
  expect(header).toContain('Named-person Keeper views (copywork ?user=)');
});

test('ISC-6: calendar family feed labels and pills hide a guest binding while self and Keeper settings retain it', async () => {
  const { app, guest, call, viewers } = household();
  setGrants(app.db, guest.id, ['calendar']);
  const previous = { person: process.env.BURROW_CAL_WORK_PERSON, label: process.env.BURROW_CAL_WORK_LABEL };
  process.env.BURROW_CAL_WORK_PERSON = guest.username!;
  delete process.env.BURROW_CAL_WORK_LABEL;
  try {
    const paths = ['/m/calendar/state','/m/calendar/today','/m/calendar/events?from=2026-09-29&to=2026-09-30','/home'];
    for (const viewer of viewers.slice(0,2)) for (const path of paths) anonymous(await call(viewer,path),guest);
    for (const path of paths) expect(JSON.stringify(await call(guest.id,path))).toContain(guest.name);
    const panel = await app.fetch(new Request('http://burrow.local/api/panel',{headers:{host:'burrow.local'}}));
    expect(panel.status).toBe(200); anonymous(await panel.json(),guest);
    expect(JSON.stringify(await call(userId('Alex'),'/m/calendar/keeper'))).toContain(guest.name);
  } finally {
    if (previous.person === undefined) delete process.env.BURROW_CAL_WORK_PERSON; else process.env.BURROW_CAL_WORK_PERSON = previous.person;
    if (previous.label === undefined) delete process.env.BURROW_CAL_WORK_LABEL; else process.env.BURROW_CAL_WORK_LABEL = previous.label;
  }
});
