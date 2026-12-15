/**
 * Look packs (docs/LOOK-PACKS.md): a household's own pictures, colours and
 * assistant on a built-in look, installed from a zip and kept on the server.
 * Every picture and name here is made up; the pictures are a few bytes with a
 * PNG's or a GIF's own first bytes.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { referencedMedia } from '../server/media.ts';
import { allMigrations } from '../server/modules/index.ts';
import { installPack, parsePackSpec, readPackZip, restorePacks, wearPack, wornPackView } from '../server/modules/map/look-pack.ts';
import { contentDifferences, restore as drillRestore } from '../server/restore-drill.ts';
import { seedContent, seedUsers } from '../server/seed.ts';
import { isolatedKey } from './fixtures/isolated-env.ts';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
const PNG_2 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

/** A zip of stored (uncompressed) files, written by hand: the reader must take any zip tool's output. */
function zip(files: Record<string, Uint8Array | string>): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const dirs: Uint8Array[] = [];
  let offset = 0;
  for (const [name, raw] of Object.entries(files)) {
    const data = typeof raw === 'string' ? enc.encode(raw) : raw;
    const n = enc.encode(name);
    const crc = Bun.hash.crc32(data);
    const local = new Uint8Array(30 + n.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, n.length, true);
    local.set(n, 30); local.set(data, 30 + n.length);
    const dir = new Uint8Array(46 + n.length);
    const dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 20, true); dv.setUint32(16, crc, true);
    dv.setUint32(20, data.length, true); dv.setUint32(24, data.length, true); dv.setUint16(28, n.length, true); dv.setUint32(42, offset, true);
    dir.set(n, 46);
    locals.push(local); dirs.push(dir);
    offset += local.length;
  }
  const dirSize = dirs.reduce((sum, d) => sum + d.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, dirs.length, true); ev.setUint16(10, dirs.length, true);
  ev.setUint32(12, dirSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirSize + 22);
  let at = 0;
  for (const part of [...locals, ...dirs, end]) { out.set(part, at); at += part.length; }
  return out;
}

const LOOK = {
  id: 'rose-evening',
  name: 'Rose evening',
  base: 'fairytale',
  tokens: { '--accent': '#a8285e' },
  assistant: { name: 'Merry', orb: 'fairies' },
  images: { 'background.wall': 'bg.png', 'assistant.fairy1': 'f1.png', 'icons.house': 'castle.png' },
};
const PACK = () => zip({ 'look.json': JSON.stringify(LOOK), 'bg.png': PNG, 'f1.png': PNG_2, 'castle.png': PNG });

describe('what a pack may say', () => {
  test('a good pack reads: its colours, assistant and the bytes for each slot', () => {
    const { spec, pictures } = readPackZip(PACK());
    expect(spec).toEqual({ id: 'rose-evening', name: 'Rose evening', base: 'fairytale', tokens: { '--accent': '#a8285e' }, assistant: { name: 'Merry', orb: 'fairies' } });
    expect([...pictures.keys()].sort()).toEqual(['assistant.fairy1', 'background.wall', 'icons.house']);
  });

  test('anything else is refused in words, before anything is stored', () => {
    const files = new Set(['bg.png']);
    const refuse = (look: Record<string, unknown>) => () => parsePackSpec({ ...LOOK, images: {}, ...look }, files);
    expect(refuse({ id: '../etc' })).toThrow(/id must be/);
    expect(refuse({ base: 'disco' })).toThrow(/base must be a built-in look/);
    expect(refuse({ tokens: { '--radius': '#fff' } })).toThrow(/--radius is not a colour a pack can set/);
    expect(refuse({ tokens: { '--accent': 'url(https://example.com/x)' } })).toThrow(/must be a colour/);
    expect(refuse({ tokens: { '--ink': '#fff7fa' } })).toThrow(/--ink on --surface is 1\.0:1/);
    expect(refuse({ assistant: { name: '<b>Hi</b>' } })).toThrow(/assistant.name/);
    expect(refuse({ assistant: { orb: 'disco' } })).toThrow(/assistant.orb/);
    expect(refuse({ images: { 'background.kitchen': 'bg.png' } })).toThrow(/not a picture slot/);
    expect(refuse({ images: { 'background.wall': 'missing.png' } })).toThrow(/not in the zip/);
    expect(refuse({ css: 'body{}' })).toThrow(/"css" is not something a pack can set/);
  });

  test('a picture is judged by its bytes: SVG, a renamed script, a folder or no look.json are refused', () => {
    expect(() => readPackZip(zip({ 'look.json': JSON.stringify({ ...LOOK, images: { 'icons.house': 'castle.svg' } }), 'castle.svg': SVG }))).toThrow(/not a PNG, JPEG, GIF or WebP/);
    expect(() => readPackZip(zip({ 'look.json': JSON.stringify({ ...LOOK, images: { 'icons.house': 'castle.png' } }), 'castle.png': '#!/bin/sh\necho hi' }))).toThrow(/not a PNG/);
    expect(() => readPackZip(zip({ 'pack/look.json': '{}' }))).toThrow(/no folders/);
    expect(() => readPackZip(zip({ 'bg.png': PNG }))).toThrow(/no look.json/);
    expect(() => readPackZip(new Uint8Array([1, 2, 3]))).toThrow(/not a zip/);
    expect(() => readPackZip(zip({ 'look.json': '{nope' }))).toThrow(/not readable JSON/);
  });
});

function house() {
  const saved = Object.entries(process.env).filter(([key]) => isolatedKey(key));
  for (const [key] of saved) delete process.env[key];
  process.env.BURROW_TZ = 'America/Chicago';
  cleanups.push(() => {
    for (const key of Object.keys(process.env)) if (isolatedKey(key)) delete process.env[key];
    for (const [key, value] of saved) process.env[key] = value;
  });
  const app = createApp(':memory:');
  cleanups.push(() => app.db.close());
  seedUsers(app.db);
  const rows = app.db.query<{ id: string; role: string }, []>('SELECT id, role FROM users WHERE disabled_at IS NULL ORDER BY id').all();
  const ids: Record<string, string> = { parent: rows.find((row) => row.role === 'admin')!.id, child: rows.find((row) => row.role === 'member')!.id };
  const cookie = (who: string) => {
    const raw = rid('session');
    app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(sha256(raw), ids[who]!, new Date().toISOString(), '2100-01-01T00:00:00Z');
    return `${COOKIE}=${raw}`;
  };
  const send = (path: string, init: { method?: string; who?: string | null; json?: unknown; bytes?: Uint8Array; ip?: string } = {}) => app.fetch(new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET',
    headers: {
      host: 'burrow.local', origin: 'http://burrow.local',
      ...(init.bytes ? { 'content-type': 'application/zip' } : init.json !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init.who ? { cookie: cookie(init.who) } : {}),
    },
    body: init.bytes ? init.bytes as Uint8Array<ArrayBuffer> : init.json === undefined ? undefined : JSON.stringify(init.json),
  }), init.ip);
  return { app, send };
}

describe('a parent installs, wears and removes a pack', () => {
  test('install, wear: the wall wears its base, its colours, its assistant and its pictures; every change is audited', async () => {
    const { app, send } = house();
    const installed = await send('/api/m/map/look/packs', { method: 'POST', who: 'parent', bytes: PACK() });
    expect(installed.status).toBe(200);
    const listed = (await installed.json() as { packs: { id: string; slots: string[]; worn: boolean }[] }).packs;
    expect(listed.map((pack) => [pack.id, pack.slots.length, pack.worn])).toEqual([['rose-evening', 3, false]]);
    // A child may not install, and a refused pack says why.
    expect((await send('/api/m/map/look/packs', { method: 'POST', who: 'child', bytes: PACK() })).status).toBe(403);
    const bad = await send('/api/m/map/look/packs', { method: 'POST', who: 'parent', bytes: zip({ 'look.json': JSON.stringify({ ...LOOK, base: 'disco' }) }) });
    expect(bad.status).toBe(400);
    expect((await bad.json() as { message: string }).message).toMatch(/base must be a built-in look/);

    expect((await send('/api/m/map/look/pack', { method: 'PUT', who: 'parent', json: { pack: 'rose-evening' } })).status).toBe(200);
    const panel = await (await send('/api/panel')).json() as { season: { theme: string }; blocks: { map: { look_pack?: { assistant: unknown; tokens: unknown; pictures: Record<string, string> } } } };
    expect(panel.season.theme).toBe('fairytale');
    const pack = panel.blocks.map.look_pack!;
    expect(pack.assistant).toEqual({ name: 'Merry', orb: 'fairies' });
    expect(pack.tokens).toEqual({ '--accent': '#a8285e' });
    expect(Object.keys(pack.pictures).sort()).toEqual(['assistant.fairy1', 'background.wall', 'icons.house']);

    // The wall reads a picture at its own address; away from the wall, and for a slot the pack leaves empty, nothing.
    const picture = await send(pack.pictures['background.wall']!);
    expect(picture.status).toBe(200);
    expect(picture.headers.get('content-type')).toBe('image/png');
    expect(picture.headers.get('content-security-policy')).toContain('sandbox');
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PNG);
    expect((await send(pack.pictures['background.wall']!, { ip: '203.0.113.9' })).status).toBe(404);
    expect((await send('/api/panel/m/map/look-pack/character.dock')).status).toBe(404);

    // The media door keeps a pack's pictures to the parents.
    const id = wornPackViewIds(app.db)[0]!;
    expect((await send(`/api/media/${id}`, { who: 'child' })).status).toBe(403);
    expect((await send(`/api/media/${id}`, { who: 'parent' })).status).toBe(200);

    // Taking it off gives the house its own choice back; removing it leaves no pack.
    expect((await send('/api/m/map/look/pack', { method: 'PUT', who: 'parent', json: { pack: null } })).status).toBe(200);
    expect((await (await send('/api/panel')).json() as { blocks: { map: { look_pack?: unknown } } }).blocks.map.look_pack).toBeUndefined();
    expect((await send('/api/m/map/look/packs/rose-evening', { method: 'DELETE', who: 'parent' })).status).toBe(200);
    expect((await send('/api/m/map/look/packs/rose-evening', { method: 'DELETE', who: 'parent' })).status).toBe(404);

    const audits = app.db.query<{ action: string; target: string }, []>("SELECT action, target FROM audit_log WHERE action LIKE 'map.look.pack%' ORDER BY id").all();
    expect(audits).toEqual([
      { action: 'map.look.pack.install', target: 'rose-evening' },
      { action: 'map.look.pack.wear', target: 'rose-evening' },
      { action: 'map.look.pack.wear', target: 'none' },
      { action: 'map.look.pack.remove', target: 'rose-evening' },
    ]);
  });
});

function wornPackViewIds(db: ReturnType<typeof createApp>['db']): string[] {
  const row = db.query<{ images: string }, []>('SELECT images FROM map_look_packs').get();
  return row ? Object.values(JSON.parse(row.images) as Record<string, string>) : [];
}

describe('a pack survives an export and a restore', () => {
  test('its row and its pictures come back, worn as it was; the pictures stay referenced', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'look-pack-drill-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const live = openDb(join(dir, 'live.sqlite'), allMigrations());
    cleanups.push(() => live.close());
    seedUsers(live);
    seedContent(live);
    await installPack(live, PACK(), null);
    wearPack(live, 'rose-evening');
    const ids = wornPackViewIds(live);
    for (const id of ids) expect(referencedMedia(live)).toContain(id);
    const out = join(dir, 'export');
    writeExport(live, out);
    expect(JSON.parse(readFileSync(join(out, 'map', 'look-packs.json'), 'utf8'))[0].worn).toBe(true);
    const target = join(dir, 'restored.sqlite');
    drillRestore(out, target);
    const restored = openDb(target, allMigrations());
    cleanups.push(() => restored.close());
    expect(contentDifferences(live, restored)).toEqual([]);
    expect(wornPackView(restored)?.id).toBe('rose-evening');

    const file = (content: unknown) => [{ path: 'map/look-packs.json', content: JSON.stringify(content) }];
    const row = JSON.parse(readFileSync(join(out, 'map', 'look-packs.json'), 'utf8'))[0];
    expect(() => restorePacks(restored, file([{ ...row, base: 'disco' }]))).toThrow(/base/);
    expect(() => restorePacks(restored, file([{ ...row, images: { 'icons.house': '../../etc/passwd' } }]))).toThrow(/media id/);
    expect(() => restorePacks(restored, file([row, { ...row, id: 'two' }]))).toThrow(/one pack at most/);
  });
});

describe('the pack on the page and on the wall', () => {
  test('the settings card lists a pack in words, and the wall draws its picture for a graphic', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { LookPacksView, packWords } = await import('../client/src/screens/wall-settings/LookPacks.tsx');
    const { LookGlyph } = await import('../client/src/wall/look/LookGlyph.tsx');
    const { LookPackContext } = await import('../client/src/wall/look/pack.ts');
    const pack = { id: 'rose-evening', name: 'Rose evening', base: 'fairytale', tokens: 1, assistant: { name: 'Merry', orb: 'fairies' as const }, slots: ['background.wall', 'icons.house'] as never, worn: true, installed_at: '2026-12-15T00:00:00.000Z' };
    expect(packWords(pack)).toBe('2 pictures · 1 colour · Merry with the fairy orb');
    const page = renderToStaticMarkup(createElement(LookPacksView, { packs: [pack], problem: '', busy: false, onInstall: () => {}, onWear: () => {}, onRemove: () => {} }));
    expect(page).toContain('Rose evening');
    expect(page).toContain('on Briar Rose');
    expect(page).toContain('Stop wearing');
    expect(renderToStaticMarkup(createElement(LookPacksView, { packs: [], problem: 'base must be a built-in look', busy: false, onInstall: () => {}, onWear: () => {}, onRemove: () => {} }))).toContain('role="alert"');

    const glyph = (pictures: Record<string, string>) => renderToStaticMarkup(createElement(LookPackContext.Provider, { value: pictures }, createElement(LookGlyph, { name: 'house', on: 'ground' })));
    expect(glyph({ 'icons.house': '/api/panel/m/map/look-pack/icons.house?v=1' })).toContain('<img');
    expect(glyph({ 'icons.day': '/x' })).toContain('<svg');
  });
});
