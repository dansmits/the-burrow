/**
 * THE FAMILY'S NOTE BOARD (run ISA wall-kit F6: ISC-52 to
 * ISC-58, ISC-115, ISC-116; mockup beats-4-note).
 *
 * One shared note, written with a finger on the kitchen wall and kept until
 * someone clears it. It is the Owlery's ink (D7, `ink.ts`): each line is a
 * stroke of whole-number points from 0 to 1000 across and down the sheet, with
 * its pen beside it (`c`, the ink by name or the eraser; `w`, the width). The
 * note belongs to the house: no row, answer or audit says who wrote a line.
 *
 * - The wall saves each line the moment the finger lifts, under an id the wall
 *   chose, so a save sent twice (a retry after a lost answer, a reload with
 *   lines still owed) is one line. Undo takes back one named line; Clear puts
 *   the note aside as the last cleared note and starts a clean sheet; the
 *   wall's Undo of a clear brings that note back within `WALL_UNCLEAR_MS` of
 *   the clear landing. Each of those writes is idempotent by the ids it names.
 * - The wall's writes are login-free, so they answer only the wall's own
 *   networks (`BURROW_WALL_NETS`, through `inNets`), and refuse every address
 *   when that setting is unset. The public door's refusal (`cf-connecting-ip`)
 *   is the app's and comes first. Reading the note needs no such fence: it is
 *   on the wall panel every LAN client already reads.
 * - A parent brings back the last cleared note from a signed-in phone, for a
 *   day after it was cleared (`RESTORE_FOR_MS`).
 * - The note has a stated size: `MAX_NOTE_STROKES` lines, `MAX_STROKE_POINTS`
 *   points in one line, `MAX_NOTE_BYTES` of ink in all. A full note refuses
 *   another line in words, so nobody can fill the database from the wall; at
 *   most two sheets exist, the note and the last cleared one.
 * - It is durable: `owlery/note.json` exports both sheets and `restoreNote`
 *   reads them back exactly.
 */
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { isDemoMode } from '../../demo/index.ts';
import { badRequest, forbidden, json, notFound } from '../../lib/http.ts';
import { rid } from '../../lib/ids.ts';
import { inNets } from '../../lib/nets.ts';
import { exactKeys, fileText } from '../../lib/restore.ts';
import { hasLineBreak, normalizeLine } from '../../lib/text.ts';
import type { ExportFile, PanelApiCtx, Route } from '../../module.ts';
import { inkPoints } from './ink.ts';

/** The note's classic named inks, each told apart by its name as well as its colour (ISC-53). */
export const NOTE_INKS = ['black', 'blue', 'red', 'green', 'gold'] as const;
/** The eraser's stroke: it rubs out the ink drawn before it. */
export const NOTE_ERASER = 'erase';
/** Drawing tools: pen (default), marker, brush, crayon, and paint bucket fill. */
export const NOTE_TOOLS = ['pen', 'marker', 'brush', 'crayon', 'fill'] as const;
/** Fine, medium, bold, and wide. */
export const NOTE_WIDTHS = [1, 2, 3, 4] as const;

const HEX_COLOR = /^#[0-9a-f]{6}$/;

export type NoteTool = (typeof NOTE_TOOLS)[number];
export type NoteInk = (typeof NOTE_INKS)[number] | typeof NOTE_ERASER | `#${string}`;
export type NoteWidth = (typeof NOTE_WIDTHS)[number];
/** One stroke (or paint fill) of the note as the wall draws it. `t` is omitted for classic pen strokes. */
export type NoteStroke = { id: string; p: [number, number][]; c: NoteInk; w: NoteWidth; t?: NoteTool };
/** The note as the wall reads it: the Owlery ink type, plus its revision. */
export type NoteView = { ink: { strokes: NoteStroke[] }; updated_at: string; rev: number };
/** The last cleared note, while a parent may still bring it back. */
export type ClearedView = { sheet: string; cleared_at: string; until: string; ink: { strokes: NoteStroke[] } };
/** A saved drawing in the wall's gallery, kept durably in SQLite and exported in `owlery/saved.json`. */
export type SavedDrawing = { id: string; title: string; strokes: NoteStroke[]; created_at: string; updated_at: string };

/** The most lines one note holds. */
export const MAX_NOTE_STROKES = 400;
/** The most points one line holds. */
export const MAX_STROKE_POINTS = 2_000;
/** The most ink one note holds, in bytes of its stored lines. */
export const MAX_NOTE_BYTES = 160 * 1024;
/** The most saved drawings kept in the gallery at once. */
export const MAX_SAVED_DRAWINGS = 60;
/** How long after a clear lands the wall's Undo may still bring the note back (the wall offers 10 s; this covers a slow link). */
export const WALL_UNCLEAR_MS = 30_000;
/** How long a parent may bring back the last cleared note from a phone. */
export const RESTORE_FOR_MS = 24 * 60 * 60 * 1000;

const NOTE_FILE = 'owlery/note.json';
const SAVED_FILE = 'owlery/saved.json';
const OP_ID = /^[A-Za-z0-9_-]{8,64}$/;
const FULL = 'the note is full: clear it to write more';
const MAX_SEEN_OPS = 10_000;

type SeenOps = { strokes: Set<string>; clears: Set<string> };
const seenByDb = new WeakMap<DB, SeenOps>();

function seenOps(db: DB): SeenOps {
  let seen = seenByDb.get(db);
  if (!seen) {
    seen = { strokes: new Set(), clears: new Set() };
    seenByDb.set(db, seen);
  }
  return seen;
}

function rememberOp(set: Set<string>, id: string): void {
  if (set.has(id)) return;
  if (set.size >= MAX_SEEN_OPS) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  set.add(id);
}

/** Who the audit log names for a write from the wall: the wall itself, never a person. */
const WALL: Actor = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] };

type SheetRow = {
  id: string;
  state: 'current' | 'cleared';
  rev: number;
  started_at: string;
  updated_at: string;
  cleared_at: string | null;
  clear_op: string | null;
};
type StrokeRow = { id: string; sheet: string; seq: number; stroke: string; drawn_at: string };
type SavedRow = { id: string; title: string; strokes: string; created_at: string; updated_at: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function opId(value: unknown, what: string): string {
  if (typeof value !== 'string' || !OP_ID.test(value)) throw badRequest(`${what} must be 8 to 64 letters, digits, - or _`);
  return value;
}

function isValidInk(c: unknown): c is NoteInk {
  return typeof c === 'string' && (c === NOTE_ERASER || (NOTE_INKS as readonly string[]).includes(c) || HEX_COLOR.test(c));
}

function isValidTool(t: unknown): t is NoteTool {
  return typeof t === 'string' && (NOTE_TOOLS as readonly string[]).includes(t);
}

/** A line's pen, tool and points, checked; its stored text is always written by `strokeText`. */
function strokeBody(raw: Record<string, unknown>): Omit<NoteStroke, 'id'> {
  const c = raw.c;
  if (!isValidInk(c)) {
    throw badRequest(`a line's ink must be one of ${[...NOTE_INKS, NOTE_ERASER].join(', ')} or a #rrggbb color`);
  }
  const w = raw.w;
  if (typeof w !== 'number' || !(NOTE_WIDTHS as readonly number[]).includes(w)) throw badRequest("a line's width is 1, 2, 3 or 4");
  let t: NoteTool | undefined;
  if (raw.t !== undefined) {
    if (!isValidTool(raw.t)) throw badRequest(`a drawing tool must be one of ${NOTE_TOOLS.join(', ')}`);
    if (c === NOTE_ERASER && raw.t !== 'pen') throw badRequest('the eraser cannot use another brush tool');
    if (raw.t !== 'pen') t = raw.t;
  }
  if (Array.isArray(raw.p) && raw.p.length > MAX_STROKE_POINTS) throw badRequest(`one line holds at most ${MAX_STROKE_POINTS} points`);
  const p = inkPoints(raw.p);
  if (t === 'fill' && p.length !== 1) throw badRequest('a paint fill must have exactly one point');
  return t ? { p, c, w: w as NoteWidth, t } : { p, c, w: w as NoteWidth };
}

/** The one way a line is stored, so a restore writes the same text the wall did. */
function strokeText(stroke: Omit<NoteStroke, 'id'>): string {
  return stroke.t && stroke.t !== 'pen'
    ? JSON.stringify({ p: stroke.p, c: stroke.c, w: stroke.w, t: stroke.t })
    : JSON.stringify({ p: stroke.p, c: stroke.c, w: stroke.w });
}

function storedStroke(row: Pick<StrokeRow, 'id' | 'stroke'>): NoteStroke {
  const parsed = JSON.parse(row.stroke) as Omit<NoteStroke, 'id'>;
  return parsed.t && parsed.t !== 'pen'
    ? { id: row.id, p: parsed.p, c: parsed.c, w: parsed.w, t: parsed.t }
    : { id: row.id, p: parsed.p, c: parsed.c, w: parsed.w };
}

function sheetIn(db: DB, state: SheetRow['state']): SheetRow | null {
  return db
    .query<SheetRow, [string]>('SELECT * FROM owlery_note_sheets WHERE state = ? ORDER BY rev DESC LIMIT 1')
    .get(state);
}

function strokesOf(db: DB, sheet: string): NoteStroke[] {
  return db
    .query<StrokeRow, [string]>('SELECT id, stroke FROM owlery_note_strokes WHERE sheet = ? ORDER BY seq')
    .all(sheet)
    .map(storedStroke);
}

function nextRev(db: DB): number {
  return (db.query<{ rev: number | null }, []>('SELECT MAX(rev) AS rev FROM owlery_note_sheets').get()?.rev ?? 0) + 1;
}

function touch(db: DB, sheet: string, at: string): void {
  db.query('UPDATE owlery_note_sheets SET rev = ?, updated_at = ? WHERE id = ?').run(nextRev(db), at, sheet);
}

function deleteSheet(db: DB, sheet: string): void {
  db.query('DELETE FROM owlery_note_strokes WHERE sheet = ?').run(sheet);
  db.query('DELETE FROM owlery_note_sheets WHERE id = ?').run(sheet);
}

function newCurrent(db: DB, at: string): SheetRow {
  const id = rid('nsh');
  db.query(
    `INSERT INTO owlery_note_sheets (id, state, rev, started_at, updated_at, cleared_at, clear_op)
     VALUES (?, 'current', ?, ?, ?, NULL, NULL)`,
  ).run(id, nextRev(db), at, at);
  return sheetIn(db, 'current')!;
}

const DEMO_NOTE_STROKES: NoteStroke[] = [
  {
    id: 'demo_stroke_heart',
    c: 'red',
    w: 2,
    p: [
      [500, 620], [420, 520], [360, 420], [380, 330], [450, 310],
      [500, 370], [550, 310], [620, 330], [640, 420], [580, 520], [500, 620],
    ],
  },
  {
    id: 'demo_stroke_star',
    c: 'gold',
    w: 2,
    p: [
      [240, 260], [260, 320], [325, 325], [275, 365], [295, 430],
      [240, 390], [185, 430], [205, 365], [155, 325], [220, 320], [240, 260],
    ],
  },
];

/** The note the wall shows, or null when no note was ever begun. A clean sheet is a note with no lines. */
export function noteView(db: DB): NoteView | null {
  const sheet = sheetIn(db, 'current');
  if (!sheet) {
    if (isDemoMode()) {
      const anySheet = db.query<{ one: number }, []>('SELECT 1 AS one FROM owlery_note_sheets LIMIT 1').get();
      if (!anySheet) {
        return { ink: { strokes: DEMO_NOTE_STROKES }, updated_at: '2026-11-01T12:00:00.000Z', rev: 1 };
      }
    }
    return null;
  }
  return { ink: { strokes: strokesOf(db, sheet.id) }, updated_at: sheet.updated_at, rev: sheet.rev };
}

/** The last cleared note, while a parent may still bring it back (a day after it was cleared). */
export function clearedView(db: DB, at: Date): ClearedView | null {
  const sheet = sheetIn(db, 'cleared');
  if (!sheet?.cleared_at) return null;
  const until = Date.parse(sheet.cleared_at) + RESTORE_FOR_MS;
  if (at.getTime() > until) return null;
  return { sheet: sheet.id, cleared_at: sheet.cleared_at, until: new Date(until).toISOString(), ink: { strokes: strokesOf(db, sheet.id) } };
}

/** Save one line on the note. False when that line is already saved (a save sent twice). */
export function addStroke(db: DB, raw: unknown, at: Date): { added: boolean; id: string } {
  if (!isRecord(raw) || !(exactKeys(raw, ['id', 'p', 'c', 'w']) || exactKeys(raw, ['id', 'p', 'c', 'w', 't']))) {
    throw badRequest('a line is exactly id, p, c, w and optional t');
  }
  const id = opId(raw.id, "a line's id");
  const body = strokeBody(raw);
  const text = strokeText(body);
  const seen = seenOps(db);
  const result = db.transaction(() => {
    if (seen.strokes.has(id) || db.query('SELECT 1 FROM owlery_note_strokes WHERE id = ?').get(id)) return { added: false, id };
    const iso = at.toISOString();
    const sheet = sheetIn(db, 'current') ?? newCurrent(db, iso);
    const held = db
      .query<{ n: number; bytes: number }, [string]>(
        'SELECT COUNT(*) AS n, COALESCE(SUM(length(CAST(stroke AS BLOB))), 0) AS bytes FROM owlery_note_strokes WHERE sheet = ?',
      )
      .get(sheet.id)!;
    if (held.n >= MAX_NOTE_STROKES || held.bytes + new TextEncoder().encode(text).byteLength > MAX_NOTE_BYTES) {
      throw badRequest(FULL);
    }
    const seq = (db.query<{ seq: number | null }, [string]>('SELECT MAX(seq) AS seq FROM owlery_note_strokes WHERE sheet = ?').get(sheet.id)?.seq ?? 0) + 1;
    db.query('INSERT INTO owlery_note_strokes (id, sheet, seq, stroke, drawn_at) VALUES (?, ?, ?, ?, ?)').run(id, sheet.id, seq, text, iso);
    touch(db, sheet.id, iso);
    return { added: true, id };
  }).immediate();
  if (result.added) rememberOp(seen.strokes, id);
  return result;
}

/** Take back one named line of the note. False when it is not on the note (already taken back). */
export function undoStroke(db: DB, strokeId: string, at: Date): boolean {
  return db.transaction(() => {
    const sheet = sheetIn(db, 'current');
    if (!sheet) return false;
    const gone = db.query('DELETE FROM owlery_note_strokes WHERE id = ? AND sheet = ?').run(strokeId, sheet.id).changes > 0;
    if (gone) touch(db, sheet.id, at.toISOString());
    return gone;
  }).immediate();
}

/**
 * Clear the note: it becomes the last cleared note (the one before it is gone)
 * and a clean sheet takes its place. False when this clear already landed, or
 * the note has no line to clear.
 */
export function clearNote(db: DB, op: string, at: Date): boolean {
  const seen = seenOps(db);
  const cleared = db.transaction(() => {
    if (seen.clears.has(op) || db.query('SELECT 1 FROM owlery_note_sheets WHERE clear_op = ?').get(op)) return false;
    rememberOp(seen.clears, op);
    const sheet = sheetIn(db, 'current');
    if (!sheet || !db.query('SELECT 1 FROM owlery_note_strokes WHERE sheet = ?').get(sheet.id)) return false;
    const iso = at.toISOString();
    const before = sheetIn(db, 'cleared');
    if (before) deleteSheet(db, before.id);
    db.query("UPDATE owlery_note_sheets SET state = 'cleared', cleared_at = ?, clear_op = ?, rev = ? WHERE id = ?")
      .run(iso, op, nextRev(db), sheet.id);
    newCurrent(db, iso);
    return true;
  }).immediate();
  if (cleared) rememberOp(seen.clears, op);
  return cleared;
}

/**
 * Bring a cleared note back as the note. The note it replaces is never lost:
 * a clean sheet is dropped, and one with lines on it becomes the last cleared
 * note in its place, for a day, under `swapOp`.
 */
function bringBack(db: DB, cleared: SheetRow, swapOp: string, iso: string): void {
  // Read the next revision before any sheet goes: a clean sheet dropped here may hold the highest one.
  const rev = nextRev(db);
  const current = sheetIn(db, 'current');
  if (current) {
    if (db.query('SELECT 1 FROM owlery_note_strokes WHERE sheet = ?').get(current.id)) {
      db.query("UPDATE owlery_note_sheets SET state = 'cleared', cleared_at = ?, clear_op = ?, rev = ? WHERE id = ?")
        .run(iso, swapOp, rev, current.id);
    } else {
      deleteSheet(db, current.id);
    }
  }
  db.query("UPDATE owlery_note_sheets SET state = 'current', cleared_at = NULL, clear_op = NULL, rev = ?, updated_at = ? WHERE id = ?")
    .run(rev + 1, iso, cleared.id);
}

/**
 * The wall's Undo of a clear, named by that clear's id. False when there is
 * nothing of it left to undo (already undone, or the clear found no line), and
 * when a line was written on the clean sheet since: writing ends the offer, so
 * the new line stays and the cleared note waits for a parent's phone. Refused
 * once the clear landed more than `WALL_UNCLEAR_MS` ago.
 */
export function unclearNote(db: DB, clearOp: string, op: string, at: Date): boolean {
  return db.transaction(() => {
    const cleared = db
      .query<SheetRow, [string]>("SELECT * FROM owlery_note_sheets WHERE state = 'cleared' AND clear_op = ?")
      .get(clearOp);
    if (!cleared?.cleared_at) return false;
    if (at.getTime() - Date.parse(cleared.cleared_at) > WALL_UNCLEAR_MS) {
      throw badRequest('too late to undo the clear here: a parent can bring the note back from a phone today');
    }
    const current = sheetIn(db, 'current');
    if (current && db.query('SELECT 1 FROM owlery_note_strokes WHERE sheet = ?').get(current.id)) return false;
    bringBack(db, cleared, op, at.toISOString());
    return true;
  }).immediate();
}

/** A parent's phone: bring back the last cleared note, for a day after it was cleared. */
export function restoreCleared(db: DB, sheetId: string, at: Date): void {
  db.transaction(() => {
    const cleared = sheetIn(db, 'cleared');
    if (!cleared?.cleared_at || cleared.id !== sheetId || at.getTime() - Date.parse(cleared.cleared_at) > RESTORE_FOR_MS) {
      throw notFound('there is no cleared note to bring back');
    }
    bringBack(db, cleared, rid('nrs'), at.toISOString());
  }).immediate();
}

// ── Saved Drawings gallery ────────────────────────────────────────────────────

function drawingTitle(raw: unknown): string {
  if (typeof raw !== 'string' || hasLineBreak(raw)) throw badRequest('give the drawing a one-line name');
  const clean = normalizeLine(raw).trim();
  if (!clean || clean.length > 40) throw badRequest('a drawing name must be 1 to 40 letters');
  return clean;
}

function savedDrawingFromRow(row: SavedRow): SavedDrawing {
  const parsed = JSON.parse(row.strokes) as NoteStroke[];
  return { id: row.id, title: row.title, strokes: parsed, created_at: row.created_at, updated_at: row.updated_at };
}

/** Every saved drawing, newest updated first. */
export function listSavedDrawings(db: DB): SavedDrawing[] {
  return db
    .query<SavedRow, []>('SELECT id, title, strokes, created_at, updated_at FROM owlery_note_saved ORDER BY updated_at DESC, id DESC')
    .all()
    .map(savedDrawingFromRow);
}

/** Save the current note board to the gallery (updating `id` when given, or creating a new entry). */
export function saveDrawing(db: DB, raw: unknown, at: Date): SavedDrawing {
  if (!isRecord(raw)) throw badRequest('name the drawing to save');
  const title = drawingTitle(raw.title);
  const existingId = raw.id !== undefined && raw.id !== null && raw.id !== '' ? opId(raw.id, "a drawing's id") : null;
  const iso = at.toISOString();
  return db.transaction(() => {
    const current = sheetIn(db, 'current');
    const strokes = current ? strokesOf(db, current.id) : [];
    if (strokes.length === 0) throw badRequest('draw something on the board before saving');
    const payload = JSON.stringify(strokes);
    if (existingId) {
      const existing = db.query<SavedRow, [string]>('SELECT * FROM owlery_note_saved WHERE id = ?').get(existingId);
      if (!existing) throw notFound('that saved drawing is no longer in the gallery');
      db.query('UPDATE owlery_note_saved SET title = ?, strokes = ?, updated_at = ? WHERE id = ?')
        .run(title, payload, iso, existingId);
      return { id: existingId, title, strokes, created_at: existing.created_at, updated_at: iso };
    }
    const count = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM owlery_note_saved').get()!.n;
    if (count >= MAX_SAVED_DRAWINGS) throw badRequest(`the gallery holds at most ${MAX_SAVED_DRAWINGS} drawings — delete an older one first`);
    const id = rid('ndr');
    db.query('INSERT INTO owlery_note_saved (id, title, strokes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, title, payload, iso, iso);
    return { id, title, strokes, created_at: iso, updated_at: iso };
  }).immediate();
}

/** Load a saved drawing onto the live note board; any non-empty current sheet becomes the last cleared note. */
export function loadSavedDrawing(db: DB, rawId: unknown, at: Date): { note: NoteView; drawing: SavedDrawing } {
  const id = opId(rawId, "the drawing's id");
  const iso = at.toISOString();
  return db.transaction(() => {
    const row = db.query<SavedRow, [string]>('SELECT * FROM owlery_note_saved WHERE id = ?').get(id);
    if (!row) throw notFound('that saved drawing is no longer in the gallery');
    const drawing = savedDrawingFromRow(row);
    const current = sheetIn(db, 'current');
    if (current) {
      if (db.query('SELECT 1 FROM owlery_note_strokes WHERE sheet = ?').get(current.id)) {
        const before = sheetIn(db, 'cleared');
        if (before) deleteSheet(db, before.id);
        db.query("UPDATE owlery_note_sheets SET state = 'cleared', cleared_at = ?, clear_op = ?, rev = ? WHERE id = ?")
          .run(iso, rid('nld'), nextRev(db), current.id);
      } else {
        deleteSheet(db, current.id);
      }
    }
    const fresh = newCurrent(db, iso);
    for (let i = 0; i < drawing.strokes.length; i++) {
      const s = drawing.strokes[i]!;
      const body = strokeBody(s as unknown as Record<string, unknown>);
      const strokeId = rid('nst');
      db.query('INSERT INTO owlery_note_strokes (id, sheet, seq, stroke, drawn_at) VALUES (?, ?, ?, ?, ?)')
        .run(strokeId, fresh.id, i + 1, strokeText(body), iso);
    }
    touch(db, fresh.id, iso);
    return { note: noteView(db)!, drawing };
  }).immediate();
}

/** Delete a saved drawing from the gallery. False if it was already gone. */
export function deleteSavedDrawing(db: DB, rawId: unknown): boolean {
  const id = opId(rawId, "the drawing's id");
  return db.query('DELETE FROM owlery_note_saved WHERE id = ?').run(id).changes > 0;
}

/** The wall's writes answer only the wall's own networks; unset, they answer nobody. */
function fromTheWall(ip: string): void {
  if (!inNets(ip, process.env.BURROW_WALL_NETS)) throw forbidden('the note is written only at the kitchen wall');
}

/**
 * The wall's note routes, under `/api/panel/m/owlery/note`, all login-free.
 * GET reads it; every POST writes, from the wall's own networks only, and
 * answers with the note as it now stands.
 */
export async function notePanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const { db, subPath, method } = ctx;
  if (subPath === '/note' && method === 'GET') return json({ note: noteView(db) });
  if (subPath === '/note/saved' && method === 'GET') return json({ drawings: listSavedDrawings(db) });
  if (method !== 'POST') return null;
  if (subPath === '/note/strokes') {
    fromTheWall(ctx.ip);
    const saved = addStroke(db, await ctx.body<unknown>(), new Date());
    if (saved.added) audit(db, WALL, 'owlery.note.stroke', saved.id, {});
    return json({ note: noteView(db) });
  }
  if (subPath === '/note/undo') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ stroke?: unknown }>();
    const stroke = opId(isRecord(body) ? body.stroke : undefined, 'the line to take back');
    if (undoStroke(db, stroke, new Date())) audit(db, WALL, 'owlery.note.undo', stroke, {});
    return json({ note: noteView(db) });
  }
  if (subPath === '/note/clear') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ id?: unknown }>();
    const op = opId(isRecord(body) ? body.id : undefined, "a clear's id");
    if (clearNote(db, op, new Date())) audit(db, WALL, 'owlery.note.clear', op, {});
    return json({ note: noteView(db) });
  }
  if (subPath === '/note/unclear') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ id?: unknown; clear?: unknown }>();
    const op = opId(isRecord(body) ? body.id : undefined, "an undo's id");
    const clear = opId(isRecord(body) ? body.clear : undefined, 'the clear to undo');
    if (unclearNote(db, clear, op, new Date())) audit(db, WALL, 'owlery.note.unclear', clear, {});
    return json({ note: noteView(db) });
  }
  if (subPath === '/note/saved') {
    fromTheWall(ctx.ip);
    const drawing = saveDrawing(db, await ctx.body<unknown>(), new Date());
    audit(db, WALL, 'owlery.note.save', drawing.id, {});
    return json({ drawing, drawings: listSavedDrawings(db) });
  }
  if (subPath === '/note/saved/load') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ id?: unknown }>();
    const loaded = loadSavedDrawing(db, isRecord(body) ? body.id : undefined, new Date());
    audit(db, WALL, 'owlery.note.load', loaded.drawing.id, {});
    return json(loaded);
  }
  if (subPath === '/note/saved/delete') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ id?: unknown }>();
    const id = opId(isRecord(body) ? body.id : undefined, "the drawing's id");
    if (deleteSavedDrawing(db, id)) audit(db, WALL, 'owlery.note.delete', id, {});
    return json({ drawings: listSavedDrawings(db) });
  }
  return null;
}

/** A parent's phone: the note and the last cleared one, and bringing that one back. */
export const NOTE_ROUTES: Route[] = [
  {
    method: 'GET',
    path: '/note',
    scope: 'owlery:read',
    admin: true,
    handler: (ctx) => ({ note: noteView(ctx.db), cleared: clearedView(ctx.db, new Date()) }),
  },
  {
    method: 'POST',
    path: '/note/restore',
    scope: 'owlery:write',
    admin: true,
    handler: async (ctx) => {
      const body = await ctx.body<{ sheet?: unknown }>();
      const sheet = isRecord(body) && typeof body.sheet === 'string' ? body.sheet : null;
      if (!sheet) throw badRequest('name the cleared note to bring back');
      const at = new Date();
      restoreCleared(ctx.db, sheet, at);
      audit(ctx.db, ctx.actor, 'owlery.note.restore', sheet, {});
      return { note: noteView(ctx.db), cleared: clearedView(ctx.db, at) };
    },
  },
];

type ExportedSheet = Omit<SheetRow, never> & { strokes: { id: string; seq: number; drawn_at: string; stroke: Omit<NoteStroke, 'id'> }[] };

/** `owlery/note.json` and `owlery/saved.json`: the note, last cleared note, and saved gallery drawings. */
export function exportNote(db: DB): ExportFile[] {
  const files: ExportFile[] = [];
  const sheets = db.query<SheetRow, []>('SELECT * FROM owlery_note_sheets ORDER BY rev, id').all();
  if (sheets.length > 0) {
    const out: ExportedSheet[] = sheets.map((sheet) => ({
      ...sheet,
      strokes: db
        .query<StrokeRow, [string]>('SELECT id, seq, drawn_at, stroke FROM owlery_note_strokes WHERE sheet = ? ORDER BY seq')
        .all(sheet.id)
        .map((row) => {
          const parsed = JSON.parse(row.stroke) as Omit<NoteStroke, 'id'>;
          const stroke = parsed.t && parsed.t !== 'pen'
            ? { p: parsed.p, c: parsed.c, w: parsed.w, t: parsed.t }
            : { p: parsed.p, c: parsed.c, w: parsed.w };
          return { id: row.id, seq: row.seq, drawn_at: row.drawn_at, stroke };
        }),
    }));
    files.push({ path: NOTE_FILE, content: JSON.stringify({ sheets: out }, null, 2) + '\n' });
  }
  const saved = db
    .query<SavedRow, []>('SELECT id, title, strokes, created_at, updated_at FROM owlery_note_saved ORDER BY created_at, id')
    .all()
    .map(savedDrawingFromRow);
  if (saved.length > 0) {
    files.push({ path: SAVED_FILE, content: JSON.stringify({ drawings: saved }, null, 2) + '\n' });
  }
  return files;
}

const isoOrNull = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value);
const iso = (value: unknown): value is string => value !== null && isoOrNull(value);

/** Read `owlery/note.json` and `owlery/saved.json` back, exactly; older exports without them restore cleanly. */
export function restoreNote(db: DB, files: readonly ExportFile[]): void {
  if (files.some((file) => file.path === NOTE_FILE)) {
    const content = fileText(files, NOTE_FILE);
    if (content === undefined) throw new Error(`${NOTE_FILE} is not a plain file`);
    const parsed: unknown = JSON.parse(content);
    if (!isRecord(parsed) || !exactKeys(parsed, ['sheets']) || !Array.isArray(parsed.sheets)) {
      throw new Error(`${NOTE_FILE} must hold exactly { sheets: [...] }`);
    }
    const seen = { current: 0, cleared: 0 };
    const strokeIds = new Set<string>();
    for (const [i, value] of parsed.sheets.entries()) {
      const where = `${NOTE_FILE} sheet ${i}`;
      const keys = ['id', 'state', 'rev', 'started_at', 'updated_at', 'cleared_at', 'clear_op', 'strokes'];
      if (!isRecord(value) || !exactKeys(value, keys)) throw new Error(`${where} must contain exactly ${keys.join(', ')}`);
      const sheet = value;
      if (
        typeof sheet.id !== 'string' || !sheet.id ||
        (sheet.state !== 'current' && sheet.state !== 'cleared') ||
        !Number.isInteger(sheet.rev) || (sheet.rev as number) < 1 ||
        !iso(sheet.started_at) || !iso(sheet.updated_at) || !isoOrNull(sheet.cleared_at) ||
        !(sheet.clear_op === null || (typeof sheet.clear_op === 'string' && OP_ID.test(sheet.clear_op))) ||
        (sheet.state === 'current') !== (sheet.cleared_at === null) ||
        (sheet.cleared_at === null) !== (sheet.clear_op === null) ||
        !Array.isArray(sheet.strokes)
      ) {
        throw new Error(`${where} is malformed`);
      }
      if (++seen[sheet.state] > 1) throw new Error(`${NOTE_FILE} holds more than one ${sheet.state} sheet`);
      db.query(
        `INSERT INTO owlery_note_sheets (id, state, rev, started_at, updated_at, cleared_at, clear_op)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(sheet.id, sheet.state, sheet.rev as number, sheet.started_at, sheet.updated_at, sheet.cleared_at, sheet.clear_op);
      const seqs = new Set<number>();
      for (const [j, line] of (sheet.strokes as unknown[]).entries()) {
        const at = `${where} line ${j}`;
        if (!isRecord(line) || !exactKeys(line, ['id', 'seq', 'drawn_at', 'stroke'])) throw new Error(`${at} must contain exactly id, seq, drawn_at, stroke`);
        if (typeof line.id !== 'string' || !OP_ID.test(line.id) || strokeIds.has(line.id)) throw new Error(`${at} has a missing or repeated id`);
        if (!Number.isInteger(line.seq) || (line.seq as number) < 1 || seqs.has(line.seq as number)) throw new Error(`${at} has a missing or repeated seq`);
        if (!iso(line.drawn_at)) throw new Error(`${at} is malformed`);
        if (!isRecord(line.stroke) || !(exactKeys(line.stroke, ['p', 'c', 'w']) || exactKeys(line.stroke, ['p', 'c', 'w', 't']))) {
          throw new Error(`${at} must hold a stroke of p, c, w (and optional t)`);
        }
        let body: Omit<NoteStroke, 'id'>;
        try {
          body = strokeBody(line.stroke);
        } catch (error) {
          throw new Error(`${at}: ${(error as Error).message}`);
        }
        strokeIds.add(line.id);
        seqs.add(line.seq as number);
        db.query('INSERT INTO owlery_note_strokes (id, sheet, seq, stroke, drawn_at) VALUES (?, ?, ?, ?, ?)')
          .run(line.id, sheet.id, line.seq as number, strokeText(body), line.drawn_at);
      }
    }
  }

  if (files.some((file) => file.path === SAVED_FILE)) {
    const content = fileText(files, SAVED_FILE);
    if (content === undefined) throw new Error(`${SAVED_FILE} is not a plain file`);
    const parsed: unknown = JSON.parse(content);
    if (!isRecord(parsed) || !exactKeys(parsed, ['drawings']) || !Array.isArray(parsed.drawings)) {
      throw new Error(`${SAVED_FILE} must hold exactly { drawings: [...] }`);
    }
    const seenIds = new Set<string>();
    for (const [i, value] of parsed.drawings.entries()) {
      const where = `${SAVED_FILE} drawing ${i}`;
      const keys = ['id', 'title', 'strokes', 'created_at', 'updated_at'];
      if (!isRecord(value) || !exactKeys(value, keys)) throw new Error(`${where} must contain exactly ${keys.join(', ')}`);
      if (typeof value.id !== 'string' || !OP_ID.test(value.id) || seenIds.has(value.id)) throw new Error(`${where} has a missing or repeated id`);
      if (!iso(value.created_at) || !iso(value.updated_at) || !Array.isArray(value.strokes) || value.strokes.length === 0 || value.strokes.length > MAX_NOTE_STROKES) {
        throw new Error(`${where} is malformed`);
      }
      let title: string;
      try { title = drawingTitle(value.title); } catch (e) { throw new Error(`${where}: ${(e as Error).message}`); }
      const strokes: NoteStroke[] = [];
      for (const [j, s] of value.strokes.entries()) {
        if (!isRecord(s) || !(exactKeys(s, ['id', 'p', 'c', 'w']) || exactKeys(s, ['id', 'p', 'c', 'w', 't']))) {
          throw new Error(`${where} stroke ${j} is malformed`);
        }
        const sid = opId(s.id, `${where} stroke ${j} id`);
        const body = strokeBody(s);
        strokes.push({ id: sid, ...body });
      }
      seenIds.add(value.id);
      db.query('INSERT INTO owlery_note_saved (id, title, strokes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(value.id, title, JSON.stringify(strokes), value.created_at, value.updated_at);
    }
  }
}
