// Settings (2026-12-16): the Remembrall, the letters and owls, and the perch
// bell are retired, their tables dropped and their old export files left
// unread; and the family's surname is set by BURROW_FAMILY_NAME or by a
// parent, shown at the top of every page, and carried by the export.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { cleanFamilyName, familyName, FAMILY_NAME_ENV } from '../server/modules/map/family-name.ts';
import { RETIRED_OWLERY_EXPORT_PATHS } from '../server/modules/owlery/index.ts';
import { restore } from '../server/restore-drill.ts';
import { seedUsers, userId } from '../server/seed.ts';

let tmp: string;
const savedEnv = process.env[FAMILY_NAME_ENV];
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-retired-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });
afterEach(() => {
  if (savedEnv === undefined) delete process.env[FAMILY_NAME_ENV];
  else process.env[FAMILY_NAME_ENV] = savedEnv;
});

function house() {
  const app = createApp(join(tmp, `${rid('house')}.sqlite`));
  seedUsers(app.db);
  const cookieFor = (name: string) => {
    const raw = rid('session');
    app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)')
      .run(sha256(raw), userId(name), new Date().toISOString(), '2099-01-01T00:00:00Z');
    return `${COOKIE}=${raw}`;
  };
  const call = (path: string, cookie: string, body?: unknown, method = body === undefined ? 'GET' : 'PUT') =>
    app.fetch(new Request(`http://burrow.local${path}`, {
      method,
      headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
  return { app, alex: cookieFor('Alex'), nora: cookieFor('Nora'), call };
}

describe('the retired parts are gone', () => {
  test('a database at today\'s schema holds none of their tables', () => {
    const db = openDb(join(tmp, `${rid('fresh')}.sqlite`), allMigrations());
    const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
    const retired = tables.filter((name) =>
      /^(scriptorium_|guided_|verse_|review_|anki_)/.test(name)
      || ['notes', 'cards', 'decks', 'deck_members', 'ai_settings', 'draft_sets', 'bell_seen', 'owlery_letters', 'owlery_owls', 'owlery_care'].includes(name));
    expect(retired).toEqual([]);
    // The note board stays.
    expect(tables).toContain('owlery_note_sheets');
    expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
    db.close();
  });

  test('their addresses answer nothing', async () => {
    const { call, alex } = house();
    for (const path of ['/api/m/scriptorium/decks', '/api/m/owlery/mailbox', '/api/perch', '/api/admin/illuminator']) {
      expect((await call(path, alex)).status, path).toBe(404);
    }
  });

  test('an export written before the retirement still restores, its letter and verse files left unread', () => {
    const { app } = house();
    const dir = join(tmp, rid('export'));
    writeExport(app.db, dir);
    mkdirSync(join(dir, 'owlery'), { recursive: true });
    for (const path of RETIRED_OWLERY_EXPORT_PATHS) writeFileSync(join(dir, path), path.endsWith('.json') ? '[]\n' : '# Letters\n');
    mkdirSync(join(dir, 'scriptorium'), { recursive: true });
    writeFileSync(join(dir, 'scriptorium', 'family-verses.md'), '# Family Verses\n\n## Psalm 23:1\n\nThe LORD is my shepherd.\n');
    const counts = restore(dir, join(tmp, `${rid('restored')}.sqlite`));
    expect(counts.users).toBeGreaterThan(0);
    expect(Object.keys(counts).some((table) => table.startsWith('scriptorium') || table === 'owlery_letters')).toBe(false);
  });
});

describe('the family name', () => {
  test('a usable surname is one line of letters', () => {
    expect(cleanFamilyName('  Rivera ')).toBe('Rivera');
    expect(cleanFamilyName("O'Neill-Ramírez")).toBe("O'Neill-Ramírez");
    expect(cleanFamilyName('')).toBeNull();
    expect(cleanFamilyName('<script>')).toBeNull();
    expect(cleanFamilyName('x'.repeat(31))).toBeNull();
    expect(cleanFamilyName(7)).toBeNull();
  });

  test('unset, the session says so; a parent saves it, audited, and every page reads it', async () => {
    delete process.env[FAMILY_NAME_ENV];
    const { app, call, alex, nora } = house();
    const before = await (await call('/api/session', alex)).json() as { branding: { familyName: string | null } };
    expect(before.branding.familyName).toBeNull();

    expect((await call('/api/m/map/family-name', nora, { surname: 'Rivera' })).status).toBe(403);
    expect((await call('/api/m/map/family-name', alex, { surname: '<b>' })).status).toBe(400);
    const saved = await call('/api/m/map/family-name', alex, { surname: '  Rivera ' });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ surname: 'Rivera', from_env: false });
    const audit = app.db.query<{ action: string; target: string }, []>("SELECT action, target FROM audit_log WHERE action = 'map.family_name'").get();
    expect(audit).toEqual({ action: 'map.family_name', target: 'Rivera' });

    for (const cookie of [alex, nora]) {
      const session = await (await call('/api/session', cookie)).json() as { branding: { familyName: string | null } };
      expect(session.branding.familyName).toBe('Rivera');
    }
    const panel = await (await call('/api/panel', '')).json() as { branding: { familyName: string | null } };
    expect(panel.branding.familyName).toBe('Rivera');
  });

  test('BURROW_FAMILY_NAME wins, and the page cannot change it', async () => {
    process.env[FAMILY_NAME_ENV] = 'Wren';
    const { app, call, alex } = house();
    expect(familyName(app.db)).toBe('Wren');
    expect(await (await call('/api/m/map/family-name', alex)).json()).toEqual({ surname: 'Wren', from_env: true });
    expect((await call('/api/m/map/family-name', alex, { surname: 'Rivera' })).status).toBe(400);
  });

  test('a saved name travels in the export and comes back', () => {
    delete process.env[FAMILY_NAME_ENV];
    const { app } = house();
    app.db.query('INSERT INTO map_family_name (id, surname, updated_at) VALUES (1, ?, ?)').run('Rivera', '2026-12-16T12:00:00.000Z');
    const dir = join(tmp, rid('export'));
    writeExport(app.db, dir);
    const target = join(tmp, `${rid('restored')}.sqlite`);
    restore(dir, target);
    const restored = openDb(target, allMigrations());
    expect(familyName(restored)).toBe('Rivera');
    restored.close();
  });
});
