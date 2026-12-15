/**
 * The house's theme (Wall settings → Theme): shared/themes.ts reads the
 * schedule, server/modules/map/look.ts keeps the parents' choice and answers
 * the season hook, so the wall, the session and the served document all wear
 * the same theme; the one row round-trips through map/look.json.
 *
 * The seed's made-up house only.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, houseSeason } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { restoreLook, writeLook } from '../server/modules/map/look.ts';
import { contentDifferences, restore as drillRestore } from '../server/restore-drill.ts';
import { seedContent, seedUsers } from '../server/seed.ts';
import { THEME_NAMES, seasonOfTheme } from '../shared/christmas.ts';
import { HOUSE_THEME_CHOICES, HOUSE_THEME_OPTIONS, houseSeasonOn, seasonOfDay } from '../shared/themes.ts';
import { isolatedKey } from './fixtures/isolated-env.ts';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});

function isolateEnv(): void {
  const saved = Object.entries(process.env).filter(([key]) => isolatedKey(key));
  for (const [key] of saved) delete process.env[key];
  process.env.BURROW_TZ = 'America/Chicago';
  cleanups.push(() => {
    for (const key of Object.keys(process.env)) if (isolatedKey(key)) delete process.env[key];
    for (const [key, value] of saved) process.env[key] = value;
  });
}

function house() {
  isolateEnv();
  const app = createApp(':memory:');
  cleanups.push(() => app.db.close());
  seedUsers(app.db);
  const rows = app.db.query<{ id: string; role: string }, []>('SELECT id, role FROM users WHERE disabled_at IS NULL ORDER BY id').all();
  const ids: Record<string, string> = { parent: rows.find((row) => row.role === 'admin')!.id, child: rows.find((row) => row.role === 'member')!.id };
  const cookies = new Map<string, string>();
  const cookie = (who: string) => {
    if (!cookies.has(who)) {
      const raw = rid('session');
      app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)')
        .run(sha256(raw), ids[who]!, new Date().toISOString(), '2100-01-01T00:00:00Z');
      cookies.set(who, `${COOKIE}=${raw}`);
    }
    return cookies.get(who)!;
  };
  async function call(path: string, who: string | null, init: { method?: string; body?: unknown } = {}) {
    const res = await app.fetch(new Request(`http://burrow.local${path}`, {
      method: init.method ?? 'GET',
      headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json', ...(who ? { cookie: cookie(who) } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }));
    const text = await res.text();
    let body: any = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { status: res.status, body };
  }
  return { db: app.db, call };
}

describe('the schedule Automatic follows, by the house day', () => {
  test('each season starts and ends on its day', () => {
    const cases: [string, string][] = [
      ['2027-01-01', 'base'], ['2027-02-28', 'base'],
      ['2027-03-01', 'spring'], ['2027-05-31', 'spring'],
      ['2027-06-01', 'summer'], ['2027-08-31', 'summer'],
      ['2027-09-01', 'fall'], ['2027-10-14', 'fall'],
      ['2027-10-15', 'halloween'], ['2027-10-31', 'halloween'],
      ['2027-11-01', 'fall'], ['2027-11-30', 'fall'],
      ['2027-12-01', 'christmas'], ['2027-12-31', 'christmas'],
    ];
    for (const [day, season] of cases) expect(seasonOfDay(day), day).toBe(season as ReturnType<typeof seasonOfDay>);
  });

  test('Christmas wears the house\'s look; a fixed choice holds all year', () => {
    expect(houseSeasonOn({ choice: 'auto', christmasLook: 'evergreen' }, '2026-12-13')).toEqual({ name: 'christmas', theme: 'christmas-evergreen' });
    expect(houseSeasonOn({ choice: 'auto', christmasLook: 'evergreen' }, '2026-07-04')).toEqual({ name: 'summer', theme: 'summer' });
    expect(houseSeasonOn({ choice: 'workshop', christmasLook: 'fireside' }, '2026-12-25')).toEqual({ name: 'workshop', theme: 'workshop' });
    expect(houseSeasonOn({ choice: 'christmas', christmasLook: 'gingerbread' }, '2026-04-01')).toEqual({ name: 'christmas', theme: 'christmas-gingerbread' });
  });

  test('every choice the picker offers is a theme the tokens paint', () => {
    expect(HOUSE_THEME_OPTIONS.map((option) => option.id)).toEqual([...HOUSE_THEME_CHOICES]);
    const tokens = readFileSync(join(import.meta.dir, '..', 'design', 'tokens.css'), 'utf8');
    for (const theme of THEME_NAMES) {
      expect(tokens, theme).toContain(`:root[data-theme="${theme}"]`);
      expect(tokens, theme).toContain(`[data-theme-preview="${theme}"]`);
      expect(seasonOfTheme(theme)?.theme).toBe(theme);
    }
    expect(seasonOfTheme('christmas-evergreen')).toEqual({ name: 'christmas', theme: 'christmas-evergreen' });
    expect(seasonOfTheme('nope')).toBeNull();
  });
});

describe('a parent picks the house\'s theme', () => {
  test('a house that never chose wears Everyday', async () => {
    const h = house();
    const page = await h.call('/api/m/map/look', 'parent');
    expect(page.status).toBe(200);
    expect(page.body.choice).toBe('base');
    expect(page.body.christmas_look).toBe('fireside');
    expect(houseSeason(h.db, { userId: null, family: true, today: new Date('2026-12-13T18:00:00Z') })).toEqual({ name: 'base', theme: 'base' });
  });

  test('the choice reaches the wall, the session and the served page alike, and is audited', async () => {
    const h = house();
    const set = await h.call('/api/m/map/look', 'parent', { method: 'PUT', body: { choice: 'auto', christmas_look: 'gingerbread' } });
    expect(set.status).toBe(200);
    expect(set.body.choice).toBe('auto');
    const december = new Date('2026-12-13T18:00:00Z');
    expect(houseSeason(h.db, { userId: null, family: true, today: december })).toEqual({ name: 'christmas', theme: 'christmas-gingerbread' });
    expect(houseSeason(h.db, { userId: 'anyone', family: true, today: new Date('2027-04-10T18:00:00Z') })).toEqual({ name: 'spring', theme: 'spring' });
    await h.call('/api/m/map/look', 'parent', { method: 'PUT', body: { choice: 'workshop', christmas_look: 'gingerbread' } });
    expect(houseSeason(h.db, { userId: null, family: false, today: december })).toEqual({ name: 'workshop', theme: 'workshop' });
    const audit = h.db.query<{ action: string; target: string }, []>("SELECT action, target FROM audit_log WHERE action = 'map.look' ORDER BY rowid").all();
    expect(audit).toEqual([{ action: 'map.look', target: 'auto' }, { action: 'map.look', target: 'workshop' }]);
  });

  test('the house day decides, not the server\'s: New Year\'s Eve evening in Chicago is still Christmas', () => {
    const h = house();
    writeLook(h.db, { choice: 'auto', christmasLook: 'fireside' });
    // 2027-01-01T03:00Z is 9 PM on 31 December in Chicago.
    expect(houseSeason(h.db, { userId: null, family: true, today: new Date('2027-01-01T03:00:00Z') }).name).toBe('christmas');
  });

  test('a child cannot change it, and a word the house cannot wear is refused', async () => {
    const h = house();
    expect((await h.call('/api/m/map/look', 'child', { method: 'PUT', body: { choice: 'workshop', christmas_look: 'fireside' } })).status).toBe(403);
    expect((await h.call('/api/m/map/look', 'child')).status).toBe(403);
    expect((await h.call('/api/m/map/look', 'parent', { method: 'PUT', body: { choice: 'disco', christmas_look: 'fireside' } })).status).toBe(400);
    expect((await h.call('/api/m/map/look', 'parent', { method: 'PUT', body: { choice: 'spring', christmas_look: 'tinsel' } })).status).toBe(400);
    expect((await h.call('/api/m/map/look', 'parent')).body.choice).toBe('base');
  });
});

describe('the look survives an export and a restore', () => {
  test('a restored copy matches; a malformed file is refused', () => {
    isolateEnv();
    const dir = mkdtempSync(join(tmpdir(), 'look-drill-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const live = openDb(join(dir, 'live.sqlite'), allMigrations());
    cleanups.push(() => live.close());
    seedUsers(live);
    seedContent(live);
    writeLook(live, { choice: 'summer', christmasLook: 'evergreen' });
    const out = join(dir, 'export');
    writeExport(live, out);
    expect(JSON.parse(readFileSync(join(out, 'map', 'look.json'), 'utf8')).choice).toBe('summer');
    const target = join(dir, 'restored.sqlite');
    drillRestore(out, target);
    const restored = openDb(target, allMigrations());
    cleanups.push(() => restored.close());
    expect(contentDifferences(live, restored)).toEqual([]);
    restored.query("UPDATE map_look SET choice = 'fall'").run();
    expect(contentDifferences(live, restored).filter((line) => line.startsWith('map_look'))).toHaveLength(1);

    const file = (content: unknown) => [{ path: 'map/look.json', content: JSON.stringify(content) }];
    const at = '2026-12-13T00:00:00.000Z';
    expect(() => restoreLook(restored, file({ choice: 'disco', christmas_look: 'fireside', updated_at: at }))).toThrow(/choice/);
    expect(() => restoreLook(restored, file({ choice: 'spring', christmas_look: 'fireside' }))).toThrow(/exactly/);
    expect(() => restoreLook(restored, file({ choice: 'spring', christmas_look: 'fireside', updated_at: 'soon' }))).toThrow(/time/);
  });
});

describe('Briar Rose', () => {
  test('a parent can choose it, and it holds all year as the fairytale theme', () => {
    expect(HOUSE_THEME_OPTIONS.find((option) => option.id === 'fairytale')?.name).toBe('Briar Rose');
    expect(houseSeasonOn({ choice: 'fairytale', christmasLook: 'fireside' }, '2026-12-25')).toEqual({ name: 'fairytale', theme: 'fairytale' });
    expect(houseSeasonOn({ choice: 'fairytale', christmasLook: 'fireside' }, '2026-07-04')).toEqual({ name: 'fairytale', theme: 'fairytale' });
  });

  test('its ink reads on its cards, and its ground words on its ground', () => {
    const tokens = readFileSync(join(import.meta.dir, '..', 'design', 'tokens.css'), 'utf8');
    const block = tokens.slice(tokens.indexOf(':root[data-theme="fairytale"]'));
    const hex = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(block)![1]!;
    const lum = (h: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(hex(a)), lum(hex(b))].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };
    for (const ink of ['--ink', '--ink-2', '--accent-ink', '--gold-ink']) for (const card of ['--surface', '--surface-2']) expect(ratio(ink, card), `${ink} on ${card}`).toBeGreaterThanOrEqual(4.5);
    for (const words of ['--on-bg', '--on-bg-2', '--on-accent']) expect(ratio(words, '--bg'), words).toBeGreaterThanOrEqual(4.5);
  });
});
