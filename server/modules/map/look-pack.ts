/**
 * Look packs (docs/LOOK-PACKS.md): a household's own pictures, colours and
 * assistant on top of a built-in look, installed from a zip on Wall settings →
 * Theme and kept on this server only. The pictures go into the media store
 * (server/media.ts), so their type is read from their bytes, the same picture
 * is kept once, and the export carries them; this table keeps the rest.
 *
 * A pack can never carry CSS, script, a font or a layout: only colours from
 * PACK_TOKENS (and only colour values), pictures in PACK_SLOTS (PNG, JPEG, GIF
 * or WebP by their bytes; never SVG, which is a document that can carry
 * script), and an assistant name and orb. Its colours must keep the look's
 * text readable. At most one pack is worn; wearing it wears its base look.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { DB } from '../../db.ts';
import type { Actor } from '../../auth.ts';
import type { ExportFile, PanelApiCtx, Route } from '../../module.ts';
import { audit } from '../../audit.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys, fileText, validIso } from '../../lib/restore.ts';
import { readRequestBody } from '../../lib/request-body.ts';
import { classifyMedia, getMedia, storeMedia } from '../../media.ts';
import { THEME_NAMES, seasonOfTheme } from '../../../shared/christmas.ts';
import {
  PACK_CONTRAST, PACK_MAX_BYTES, PACK_MAX_FILES, PACK_ORBS, PACK_PICTURE_MAX_BYTES, PACK_SLOTS, PACK_TOKENS,
  isPackSlot, type PackListing, type PackOrb, type PackSlot, type PackToken, type WornPack,
} from '../../../shared/look-packs.ts';

export const PACKS_EXPORT_PATH = 'map/look-packs.json';

type PackRow = { id: string; name: string; base: string; tokens: string; assistant: string; images: string; worn: number; installed_at: string };

/** A pack as the house keeps it: its pictures named by their media ids. */
export type Pack = {
  id: string;
  name: string;
  base: string;
  tokens: Partial<Record<PackToken, string>>;
  assistant: { name?: string; orb?: PackOrb };
  images: Partial<Record<PackSlot, string>>;
};

export class PackError extends Error {}

/**
 * The house's assistant-name rule (server/seed.ts cleanAssistantName), kept here
 * because seed.ts loads every module and this file is one of them: one to 8
 * letters, spaces, apostrophes and hyphens, starting with a letter.
 */
function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name || Array.from(name).length > 8) return null;
  return /^\p{L}[\p{L}\p{M} '’-]*$/u.test(name) ? name : null;
}

// ── what a look.json may say ────────────────────────────────────────────────

const PACK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/i;
const MEDIA_ID = /^[0-9a-f]{64}$/;

/** A colour value a pack may set, as its red, green and blue; null for anything else. */
export function packColour(value: unknown): [number, number, number] | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (HEX.test(text)) {
    const hex = text.length === 4 ? [...text.slice(1)].map((c) => c + c).join('') : text.slice(1);
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = RGB.exec(text);
  if (!rgb) return null;
  const parts = [rgb[1], rgb[2], rgb[3]].map(Number);
  return parts.every((n) => n <= 255) ? parts as [number, number, number] : null;
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** A built-in look's own colours, read from design/tokens.css, for the pairs a pack leaves alone. */
export function baseColours(base: string, tokens = readFileSync(join(import.meta.dir, '..', '..', '..', 'design', 'tokens.css'), 'utf8')): Map<string, string> {
  const out = new Map<string, string>();
  const read = (block: string) => {
    for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out.set(m[1]!, m[2]!.replace(/\/\*.*?\*\//g, '').trim());
  };
  const root = tokens.indexOf(':root {');
  if (root >= 0) read(tokens.slice(root, tokens.indexOf('}', root)));
  const at = tokens.indexOf(`:root[data-theme="${base}"]`);
  if (at >= 0) read(tokens.slice(at, tokens.indexOf('}', at)));
  return out;
}

/** Hold a look.json to the rules, against the pictures the zip carries; the error names the first thing wrong. */
export function parsePackSpec(raw: unknown, files: ReadonlySet<string>, tokensCss?: string): Omit<Pack, 'images'> & { images: Partial<Record<PackSlot, string>> } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PackError('look.json must be an object');
  const spec = raw as Record<string, unknown>;
  const unknownKey = Object.keys(spec).find((key) => !['id', 'name', 'base', 'tokens', 'assistant', 'images'].includes(key));
  if (unknownKey) throw new PackError(`look.json: "${unknownKey}" is not something a pack can set`);
  if (typeof spec.id !== 'string' || !PACK_ID.test(spec.id)) throw new PackError('look.json: id must be lower-case letters, digits and hyphens, at most 40');
  const name = typeof spec.name === 'string' ? spec.name.replace(/\s+/g, ' ').trim() : '';
  if (!name || Array.from(name).length > 40 || /[\u0000-\u001f<>]/.test(name)) throw new PackError('look.json: name must be a short line of words, at most 40 characters');
  if (typeof spec.base !== 'string' || !(THEME_NAMES as readonly string[]).includes(spec.base)) {
    throw new PackError(`look.json: base must be a built-in look (${THEME_NAMES.join(', ')})`);
  }

  const tokens: Partial<Record<PackToken, string>> = {};
  if (spec.tokens !== undefined) {
    if (!spec.tokens || typeof spec.tokens !== 'object' || Array.isArray(spec.tokens)) throw new PackError('look.json: tokens must be an object');
    for (const [token, value] of Object.entries(spec.tokens)) {
      if (!(PACK_TOKENS as readonly string[]).includes(token)) throw new PackError(`look.json: ${token} is not a colour a pack can set`);
      if (!packColour(value)) throw new PackError(`look.json: ${token} must be a colour like #b0306a or rgb(176, 48, 106)`);
      tokens[token as PackToken] = (value as string).trim();
    }
  }
  if (Object.keys(tokens).length) {
    const base = baseColours(spec.base, tokensCss);
    for (const [ink, ground] of PACK_CONTRAST) {
      if (!(ink in tokens) && !(ground in tokens)) continue;
      const a = packColour(tokens[ink] ?? base.get(ink));
      const b = packColour(tokens[ground] ?? base.get(ground));
      if (!a || !b) continue;
      const ratio = contrast(a, b);
      if (ratio < 4.5) throw new PackError(`look.json: ${ink} on ${ground} is ${ratio.toFixed(1)}:1; words need at least 4.5:1 to read`);
    }
  }

  const assistant: Pack['assistant'] = {};
  if (spec.assistant !== undefined) {
    const a = spec.assistant as Record<string, unknown>;
    if (!a || typeof a !== 'object' || Array.isArray(a)) throw new PackError('look.json: assistant must be an object');
    const stray = Object.keys(a).find((key) => key !== 'name' && key !== 'orb');
    if (stray) throw new PackError(`look.json: assistant.${stray} is not something a pack can set`);
    if (a.name !== undefined) {
      const clean = cleanName(a.name);
      if (!clean) throw new PackError('look.json: assistant.name must be a name of one to 8 letters');
      assistant.name = clean;
    }
    if (a.orb !== undefined) {
      if (!(PACK_ORBS as readonly unknown[]).includes(a.orb)) throw new PackError(`look.json: assistant.orb must be one of ${PACK_ORBS.join(', ')}`);
      assistant.orb = a.orb as PackOrb;
    }
  }

  const images: Partial<Record<PackSlot, string>> = {};
  if (spec.images !== undefined) {
    if (!spec.images || typeof spec.images !== 'object' || Array.isArray(spec.images)) throw new PackError('look.json: images must be an object');
    for (const [slot, file] of Object.entries(spec.images)) {
      if (!isPackSlot(slot)) throw new PackError(`look.json: "${slot}" is not a picture slot (${PACK_SLOTS.join(', ')})`);
      if (typeof file !== 'string' || !files.has(file)) throw new PackError(`look.json: images.${slot} names "${String(file)}", which is not in the zip`);
      images[slot] = file;
    }
  }
  return { id: spec.id, name, base: spec.base, tokens, assistant, images };
}

// ── reading the zip ─────────────────────────────────────────────────────────

type ZipEntry = { name: string; method: number; compressed: number; size: number; offset: number };

/**
 * The zip's files, from its central directory. A pack's own small reader: the
 * Remembrall's deck reader stays the one file that opens a deck (ISC-78 in
 * test/burrow.test.ts). Refuses zip64, encryption and any compression but
 * stored and deflate.
 */
function zipEntries(zip: Uint8Array): ZipEntry[] {
  const u16 = (at: number) => zip[at]! | (zip[at + 1]! << 8);
  const u32 = (at: number) => (zip[at]! | (zip[at + 1]! << 8) | (zip[at + 2]! << 16)) + zip[at + 3]! * 0x1000000;
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (u32(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new PackError('no zip directory');
  const count = u16(end + 10);
  const dirSize = u32(end + 12);
  const dirOffset = u32(end + 16);
  if (count === 0xffff || dirOffset === 0xffffffff || dirOffset + dirSize > zip.length || count > 1000) throw new PackError('a zip this reader does not know');
  const out: ZipEntry[] = [];
  let at = dirOffset;
  for (let k = 0; k < count; k++) {
    if (at + 46 > zip.length || u32(at) !== 0x02014b50) throw new PackError('a broken zip directory');
    const flags = u16(at + 8);
    const method = u16(at + 10);
    const compressed = u32(at + 20);
    const size = u32(at + 24);
    const nameLen = u16(at + 28);
    const offset = u32(at + 42);
    const name = new TextDecoder('utf-8', { fatal: true }).decode(zip.subarray(at + 46, at + 46 + nameLen));
    if (flags & 1 || (method !== 0 && method !== 8) || compressed === 0xffffffff || size === 0xffffffff) throw new PackError(`${name} is stored in a way this reader does not know`);
    out.push({ name, method, compressed, size, offset });
    at += 46 + nameLen + u16(at + 30) + u16(at + 32);
  }
  return out;
}

/** One file's bytes, inflated in memory to at most `most`: a file that would grow past it is refused. */
function entryBytes(zip: Uint8Array, entry: ZipEntry, most: number): Uint8Array {
  const u16 = (at: number) => zip[at]! | (zip[at + 1]! << 8);
  const at = entry.offset;
  if (at + 30 > zip.length || zip[at] !== 0x50 || zip[at + 1] !== 0x4b || zip[at + 2] !== 0x03 || zip[at + 3] !== 0x04) {
    throw new PackError(`${entry.name} is broken in the zip`);
  }
  const start = at + 30 + u16(at + 26) + u16(at + 28);
  if (start + entry.compressed > zip.length) throw new PackError(`${entry.name} runs past the end of the zip`);
  const raw = zip.subarray(start, start + entry.compressed);
  let bytes: Uint8Array;
  try {
    bytes = entry.method === 0 ? new Uint8Array(raw) : new Uint8Array(inflateRawSync(raw, { maxOutputLength: most }));
  } catch {
    throw new PackError(`${entry.name} is too big or broken`);
  }
  if (bytes.length !== entry.size) throw new PackError(`${entry.name} is not the size the zip says`);
  return bytes;
}

/** The pack in a zip: its look.json, held to the rules, and the bytes of each picture it names. */
export function readPackZip(zip: Uint8Array, tokensCss?: string): { spec: Omit<Pack, 'images'>; pictures: Map<PackSlot, { name: string; bytes: Uint8Array }> } {
  if (zip.length > PACK_MAX_BYTES) throw new PackError('the pack is bigger than 25 MB');
  let entries: ZipEntry[];
  try {
    entries = zipEntries(zip);
  } catch {
    throw new PackError('that is not a zip this reader knows');
  }
  // A folder the zip tool added is not a file; a pack is flat, so nothing else may carry a path.
  const files = entries.filter((entry) => !entry.name.endsWith('/') && !entry.name.startsWith('__MACOSX/') && !/(^|\/)\.DS_Store$/.test(entry.name));
  if (files.length > PACK_MAX_FILES) throw new PackError(`a pack holds at most ${PACK_MAX_FILES} files`);
  for (const entry of files) {
    if (entry.name.includes('/') || entry.name.includes('\\') || entry.name.startsWith('.')) {
      throw new PackError(`${entry.name}: put look.json and its pictures at the top of the zip, with no folders`);
    }
  }
  const named = new Map(files.map((entry) => [entry.name, entry]));
  const look = named.get('look.json');
  if (!look) throw new PackError('the zip has no look.json at its top');
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(entryBytes(zip, look, 64 * 1024)));
  } catch (error) {
    throw error instanceof PackError ? error : new PackError('look.json is not readable JSON');
  }
  const spec = parsePackSpec(raw, new Set(named.keys()), tokensCss);
  const pictures = new Map<PackSlot, { name: string; bytes: Uint8Array }>();
  for (const [slot, name] of Object.entries(spec.images) as [PackSlot, string][]) {
    const entry = named.get(name)!;
    if (entry.size > PACK_PICTURE_MAX_BYTES) throw new PackError(`${name} is bigger than 8 MB`);
    const bytes = entryBytes(zip, entry, PACK_PICTURE_MAX_BYTES);
    // The bytes decide, never the name: PNG, JPEG, GIF or WebP. SVG is refused, because it can carry script.
    if (classifyMedia(bytes.subarray(0, 32))?.kind !== 'image') throw new PackError(`${name} is not a PNG, JPEG, GIF or WebP picture`);
    pictures.set(slot, { name, bytes });
  }
  const { images: _images, ...rest } = spec;
  return { spec: rest, pictures };
}

// ── the table ───────────────────────────────────────────────────────────────

function packOf(row: PackRow): Pack {
  return {
    id: row.id,
    name: row.name,
    base: row.base,
    tokens: JSON.parse(row.tokens) as Pack['tokens'],
    assistant: JSON.parse(row.assistant) as Pack['assistant'],
    images: JSON.parse(row.images) as Pack['images'],
  };
}

export function readPacks(db: DB): (Pack & { worn: boolean; installed_at: string })[] {
  return db.query<PackRow, []>('SELECT * FROM map_look_packs ORDER BY name, id').all()
    .map((row) => ({ ...packOf(row), worn: row.worn === 1, installed_at: row.installed_at }));
}

/** The pack the house wears, if any (and only while its base is a look this build paints). */
export function wornPack(db: DB): Pack | null {
  const row = db.query<PackRow, []>('SELECT * FROM map_look_packs WHERE worn = 1').get();
  if (!row || !seasonOfTheme(row.base)) return null;
  return packOf(row);
}

function writePack(db: DB, pack: Pack, worn: boolean, at: string): void {
  db.run(
    `INSERT INTO map_look_packs (id, name, base, tokens, assistant, images, worn, installed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, base = excluded.base, tokens = excluded.tokens,
       assistant = excluded.assistant, images = excluded.images, installed_at = excluded.installed_at`,
    [pack.id, pack.name, pack.base, JSON.stringify(pack.tokens), JSON.stringify(pack.assistant), JSON.stringify(pack.images), worn ? 1 : 0, at],
  );
}

/** Wear one pack, or none: wearing is one row at a time. */
export function wearPack(db: DB, id: string | null): void {
  db.transaction(() => {
    db.run('UPDATE map_look_packs SET worn = 0 WHERE worn = 1');
    if (id !== null && db.query('UPDATE map_look_packs SET worn = 1 WHERE id = ?').run(id).changes === 0) throw notFound('no such look pack');
  })();
}

/** Every picture the packs hold, for the media store's references (export and the nightly sweep). */
export function packMediaIds(db: DB): string[] {
  const has = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'map_look_packs'").get()!.n;
  if (!has) return [];
  const ids = new Set<string>();
  for (const { images } of db.query<{ images: string }, []>('SELECT images FROM map_look_packs').all()) {
    try {
      for (const id of Object.values(JSON.parse(images) as Record<string, string>)) if (MEDIA_ID.test(id)) ids.add(id);
    } catch { /* a malformed row must not take the export down */ }
  }
  return [...ids];
}

/** The media store's gate: a pack's pictures are the parents' and the wall's, never a guest's or a child's. */
export function maySeePackMedia(db: DB, actor: Actor, mediaId: string): boolean | null {
  if (!packMediaIds(db).includes(mediaId)) return null;
  return actor.kind === 'user' && actor.user.role === 'admin';
}

// ── what the wall and Wall settings read ────────────────────────────────────

/** The worn pack as the wall draws it: its pictures at the wall's own address, named by their bytes so a new picture is fetched anew. */
export function wornPackView(db: DB): WornPack | null {
  const pack = wornPack(db);
  if (!pack) return null;
  const pictures: WornPack['pictures'] = {};
  for (const [slot, id] of Object.entries(pack.images) as [PackSlot, string][]) {
    pictures[slot] = `/api/panel/m/map/look-pack/${slot}?v=${id.slice(0, 12)}`;
  }
  return { id: pack.id, name: pack.name, base: pack.base, tokens: pack.tokens, assistant: pack.assistant, pictures };
}

function listing(db: DB): PackListing[] {
  return readPacks(db).map((pack) => ({
    id: pack.id,
    name: pack.name,
    base: pack.base,
    tokens: Object.keys(pack.tokens).length,
    assistant: pack.assistant,
    slots: Object.keys(pack.images) as PackSlot[],
    worn: pack.worn,
    installed_at: pack.installed_at,
  }));
}

async function zipBody(req: Request): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of await readRequestBody(req, { format: 'binary', maxBytes: PACK_MAX_BYTES })) {
    total += chunk.length;
    chunks.push(chunk);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}

/** Install (or replace) a pack from a zip's bytes; its pictures go into the media store first. */
export async function installPack(db: DB, zip: Uint8Array, by: string | null, tokensCss?: string): Promise<Pack> {
  const { spec, pictures } = readPackZip(zip, tokensCss);
  const images: Pack['images'] = {};
  for (const [slot, picture] of pictures) {
    const row = await storeMedia(db, new File([picture.bytes as Uint8Array<ArrayBuffer>], picture.name), by);
    images[slot] = row.id;
  }
  const pack: Pack = { ...spec, images };
  const worn = db.query<{ worn: number }, [string]>('SELECT worn FROM map_look_packs WHERE id = ?').get(pack.id)?.worn === 1;
  writePack(db, pack, worn, now());
  return pack;
}

export const lookPackRoutes: Route[] = [
  {
    method: 'GET',
    path: '/look/packs',
    scope: 'map:read',
    admin: true,
    handler: (ctx) => ({ packs: listing(ctx.db) }),
  },
  {
    method: 'POST',
    path: '/look/packs',
    scope: 'map:write',
    admin: true,
    handler: async (ctx) => {
      const zip = await zipBody(ctx.req);
      let pack: Pack;
      try {
        pack = await installPack(ctx.db, zip, ctx.actor.kind === 'user' ? ctx.actor.user.id : null);
      } catch (error) {
        if (error instanceof PackError) throw badRequest(error.message);
        throw error;
      }
      audit(ctx.db, ctx.actor, 'map.look.pack.install', pack.id, { base: pack.base, pictures: Object.keys(pack.images).length, tokens: Object.keys(pack.tokens).length });
      return { packs: listing(ctx.db) };
    },
  },
  {
    method: 'PUT',
    path: '/look/pack',
    scope: 'map:write',
    admin: true,
    handler: async (ctx) => {
      const body = await ctx.body<Record<string, unknown>>();
      const id = body?.pack;
      if (id !== null && (typeof id !== 'string' || !PACK_ID.test(id))) throw badRequest('pack must be a pack id or null');
      wearPack(ctx.db, id);
      audit(ctx.db, ctx.actor, 'map.look.pack.wear', id ?? 'none', {});
      return { packs: listing(ctx.db) };
    },
  },
  {
    method: 'DELETE',
    path: '/look/packs/:id',
    scope: 'map:write',
    admin: true,
    handler: (ctx) => {
      const id = ctx.params.id ?? '';
      if (ctx.db.query('DELETE FROM map_look_packs WHERE id = ?').run(id).changes === 0) throw notFound('no such look pack');
      audit(ctx.db, ctx.actor, 'map.look.pack.remove', id, {});
      return { packs: listing(ctx.db) };
    },
  },
  {
    method: 'GET',
    path: '/look/packs/:id/:slot',
    scope: 'map:read',
    admin: true,
    handler: (ctx) => {
      const row = ctx.db.query<{ images: string }, [string]>('SELECT images FROM map_look_packs WHERE id = ?').get(ctx.params.id ?? '');
      const slot = ctx.params.slot;
      if (!row || !isPackSlot(slot)) throw notFound('no such picture');
      const id = (JSON.parse(row.images) as Pack['images'])[slot];
      if (!id) throw notFound('no such picture');
      return pictureResponse(ctx.db, id, 'private, max-age=300');
    },
  },
];

function pictureResponse(db: DB, id: string, cache: string): Response {
  const { row, bytes } = getMedia(db, id);
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      'content-type': row.mime,
      'cache-control': cache,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}

/** The wall's own door to the worn pack's pictures: the wall's addresses only, like the photo album. */
export function lookPackPanelApi(ctx: PanelApiCtx, wallAllowed: (ctx: PanelApiCtx) => boolean): Response | null {
  if (ctx.method !== 'GET' || !ctx.subPath.startsWith('/look-pack/')) return null;
  if (!wallAllowed(ctx)) throw notFound();
  const slot = ctx.subPath.slice('/look-pack/'.length);
  const pack = wornPack(ctx.db);
  const id = pack && isPackSlot(slot) ? pack.images[slot] : undefined;
  if (!id) throw notFound();
  return pictureResponse(ctx.db, id, 'private, max-age=86400');
}

// ── the export ──────────────────────────────────────────────────────────────

const PACK_KEYS = ['id', 'name', 'base', 'tokens', 'assistant', 'images', 'worn', 'installed_at'];

/** Every pack, its pictures by media id (the media folder of the export carries their bytes). */
export function exportPacks(db: DB): ExportFile[] {
  const packs = readPacks(db);
  if (!packs.length) return [];
  const rows = packs.map((pack) => ({ id: pack.id, name: pack.name, base: pack.base, tokens: pack.tokens, assistant: pack.assistant, images: pack.images, worn: pack.worn, installed_at: pack.installed_at }));
  return [{ path: PACKS_EXPORT_PATH, content: JSON.stringify(rows, null, 2) + '\n' }];
}

/** Bring the packs back; each is held to the same rules as an install, its pictures to media ids. */
export function restorePacks(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === PACKS_EXPORT_PATH)) return;
  const content = fileText(files, PACKS_EXPORT_PATH);
  if (content === undefined) throw new Error(`${PACKS_EXPORT_PATH} is not a plain file`);
  const parsed: unknown = JSON.parse(content);
  if (!Array.isArray(parsed)) throw new Error(`${PACKS_EXPORT_PATH} must be a list`);
  let worn = 0;
  for (const [index, raw] of parsed.entries()) {
    const where = `${PACKS_EXPORT_PATH} #${index + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !exactKeys(raw as Record<string, unknown>, PACK_KEYS)) {
      throw new Error(`${where} must hold exactly ${PACK_KEYS.join(', ')}`);
    }
    const row = raw as Record<string, unknown>;
    const images = row.images as Record<string, unknown>;
    if (!images || typeof images !== 'object' || Array.isArray(images)) throw new Error(`${where}: images must be an object`);
    const named = new Set(Object.keys(images));
    let spec: ReturnType<typeof parsePackSpec>;
    try {
      // The images name media ids here, not zip files; each id is held to the hash's shape below.
      spec = parsePackSpec({ id: row.id, name: row.name, base: row.base, tokens: row.tokens, assistant: row.assistant, images: Object.fromEntries([...named].map((slot) => [slot, slot])) }, named);
    } catch (error) {
      throw new Error(`${where}: ${(error as Error).message}`);
    }
    for (const value of Object.values(images)) if (typeof value !== 'string' || !MEDIA_ID.test(value)) throw new Error(`${where}: an image is not a media id`);
    if (typeof row.worn !== 'boolean') throw new Error(`${where}: worn must be true or false`);
    if (row.worn) worn += 1;
    if (worn > 1) throw new Error(`${PACKS_EXPORT_PATH}: the house wears one pack at most`);
    if (!validIso(row.installed_at)) throw new Error(`${where}: installed_at is not a time`);
    writePack(db, { ...spec, images: images as Pack['images'] }, false, row.installed_at as string);
    if (row.worn) wearPack(db, spec.id);
  }
}
