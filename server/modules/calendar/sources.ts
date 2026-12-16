/**
 * CALENDAR SOURCES — which of an account's calendars the house shows
 * (feat/calendar-picker).
 *
 * A feed is one Google account and one configured calendar. That account can
 * usually see more: a spouse's calendar shared with it, a school's, a
 * subscribed holiday calendar. The sync lists them (`calendarList.list`, read
 * only) into `calendar_sources`; a parent ticks the ones the house should
 * show in the Keeper, exactly like the check boxes in Google Calendar's own
 * sidebar. Each ticked calendar is read with the feed's own key and its
 * events join the feed's mirror, marked with the calendar they came from.
 *
 * The feed's configured calendar is never a row: it is always shown, and
 * pausing the feed is how the house stops showing it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from '../../db.ts';
import type { ExportFile } from '../../module.ts';
import type { Migration } from '../../db.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import type { GoogleCalendarEntry } from './google.ts';
import { FEED_IDS, type CalendarFeedId, type CalendarSource } from './types.ts';

export const READY: boolean = true;

export const MIGRATIONS: Migration[] = [
  { name: 'calendar/004_sources.sql', sql: readFileSync(join(import.meta.dir, '004_sources.sql'), 'utf8') },
];

const FILE = 'calendar/sources.json';
/** The export paths `restoreSources` reads. */
export const FILES: readonly string[] = [FILE];

/** The most extra calendars one feed reads on a sync, so a ticked-everything account can't stall the mirror. */
export const MAX_VISIBLE = 12;

type SourceRow = {
  feed_id: CalendarFeedId;
  calendar_id: string;
  name: string;
  color: string | null;
  access_role: string | null;
  visible: 0 | 1;
  seen_at: string | null;
  last_error: string | null;
};

function hasTable(db: DB): boolean {
  return db.query<{ n: number }, []>("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'calendar_sources'").get()!.n > 0;
}

const HEX = /^#[0-9a-f]{6}$/i;

function cleanColor(value: unknown): string | null {
  return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : null;
}

function cleanName(entry: GoogleCalendarEntry, id: string): string {
  const name = (entry.summaryOverride ?? entry.summary ?? '').trim();
  return (name || id).slice(0, 120);
}

/**
 * Take a fresh calendar list from Google for one feed. New calendars arrive
 * unticked; known ones keep the parent's tick and take Google's new name and
 * colour; ones Google no longer lists keep their row (and tick) but lose
 * `seen_at`, so the Keeper can say they have gone. The feed's own calendar,
 * `mainId` (or the account's primary when `mainId` is the alias "primary"),
 * is left out.
 */
export function recordCalendarList(db: DB, feed: CalendarFeedId, mainId: string, entries: GoogleCalendarEntry[], at: number): void {
  if (!hasTable(db)) return;
  const stamp = new Date(at).toISOString();
  const isMain = (entry: GoogleCalendarEntry) =>
    entry.id === mainId || (mainId.toLowerCase() === 'primary' && entry.primary === true);
  db.transaction(() => {
    db.query('UPDATE calendar_sources SET seen_at = NULL WHERE feed_id = ?').run(feed);
    const upsert = db.query(
      `INSERT INTO calendar_sources (feed_id, calendar_id, name, color, access_role, visible, seen_at, last_error, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?)
       ON CONFLICT (feed_id, calendar_id) DO UPDATE
         SET name = excluded.name, color = excluded.color, access_role = excluded.access_role,
             seen_at = excluded.seen_at, updated_at = excluded.updated_at`,
    );
    for (const entry of entries) {
      if (typeof entry.id !== 'string' || entry.id === '' || entry.id.length > 300 || entry.deleted || isMain(entry)) continue;
      upsert.run(feed, entry.id, cleanName(entry, entry.id), cleanColor(entry.backgroundColor), entry.accessRole ?? null, stamp, stamp);
    }
  }).immediate();
}

/** The extra calendars a feed's sync reads: ticked, and still listed by Google. */
export function visibleSources(db: DB, feed: CalendarFeedId): { calendarId: string; name: string }[] {
  if (!hasTable(db)) return [];
  return db
    .query<{ calendar_id: string; name: string }, [string, number]>(
      `SELECT calendar_id, name FROM calendar_sources
        WHERE feed_id = ? AND visible = 1 AND seen_at IS NOT NULL
        ORDER BY name, calendar_id LIMIT ?`,
    )
    .all(feed, MAX_VISIBLE)
    .map((row) => ({ calendarId: row.calendar_id, name: row.name }));
}

/** Note (or clear) why one extra calendar could not be read on the last sync. */
export function markSourceError(db: DB, feed: CalendarFeedId, calendarId: string, message: string | null, at: number): void {
  if (!hasTable(db)) return;
  db.query('UPDATE calendar_sources SET last_error = ?, updated_at = ? WHERE feed_id = ? AND calendar_id = ?')
    .run(message, new Date(at).toISOString(), feed, calendarId);
}

/** Every calendar each feed's account can see, for the Keeper. */
export function listSources(db: DB): CalendarSource[] {
  if (!hasTable(db)) return [];
  return db
    .query<SourceRow, []>(
      `SELECT feed_id, calendar_id, name, color, access_role, visible, seen_at, last_error
         FROM calendar_sources ORDER BY feed_id, visible DESC, name, calendar_id`,
    )
    .all()
    .map((row) => ({
      feed: row.feed_id,
      calendar_id: row.calendar_id,
      name: row.name,
      color: row.color,
      access: row.access_role,
      visible: row.visible === 1,
      listed: row.seen_at !== null,
      last_error: row.last_error,
    }));
}

/**
 * Tick or untick one calendar. Unticking drops its rows from the mirror at
 * once (the next sync would anyway), so the wall stops showing it now.
 */
export function setSourceVisible(db: DB, feed: CalendarFeedId, calendarId: string, visible: boolean, at: number): CalendarSource {
  if (!hasTable(db)) throw notFound('no such calendar');
  const stamp = new Date(at).toISOString();
  const row = db.query<{ visible: number }, [string, string]>('SELECT visible FROM calendar_sources WHERE feed_id = ? AND calendar_id = ?').get(feed, calendarId);
  if (!row) throw notFound('no such calendar on this feed');
  if (visible) {
    const ticked = db.query<{ n: number }, [string, string]>('SELECT count(*) AS n FROM calendar_sources WHERE feed_id = ? AND visible = 1 AND calendar_id <> ?').get(feed, calendarId)!.n;
    if (ticked >= MAX_VISIBLE) throw badRequest(`a feed shows at most ${MAX_VISIBLE} extra calendars`);
  }
  db.transaction(() => {
    db.query('UPDATE calendar_sources SET visible = ?, last_error = NULL, updated_at = ? WHERE feed_id = ? AND calendar_id = ?')
      .run(visible ? 1 : 0, stamp, feed, calendarId);
    if (!visible) db.query('DELETE FROM calendar_events WHERE feed_id = ? AND source = ?').run(feed, calendarId);
  }).immediate();
  return listSources(db).find((source) => source.feed === feed && source.calendar_id === calendarId)!;
}

/** What each mirrored row's `source` is called and coloured, for the views. */
export function sourceLabels(db: DB): Map<string, { name: string; color: string | null }> {
  const out = new Map<string, { name: string; color: string | null }>();
  if (!hasTable(db)) return out;
  for (const row of db.query<{ feed_id: string; calendar_id: string; name: string; color: string | null }, []>(
    'SELECT feed_id, calendar_id, name, color FROM calendar_sources WHERE visible = 1',
  ).all()) out.set(`${row.feed_id}|${row.calendar_id}`, { name: row.name, color: row.color });
  return out;
}

type ExportSource = { feed: CalendarFeedId; calendar_id: string; name: string; color: string | null; visible: boolean };

/** The parent's ticks, and enough of each calendar to show it before the next sync. */
export function exportSources(db: DB): ExportFile[] {
  if (!hasTable(db)) return [];
  const rows = db.query<SourceRow, []>(
    'SELECT feed_id, calendar_id, name, color, access_role, visible, seen_at, last_error FROM calendar_sources ORDER BY feed_id, calendar_id',
  ).all();
  if (rows.length === 0) return [];
  const sources: ExportSource[] = rows.map((row) => ({ feed: row.feed_id, calendar_id: row.calendar_id, name: row.name, color: row.color, visible: row.visible === 1 }));
  return [{ path: FILE, content: `${JSON.stringify({ sources }, null, 2)}\n` }];
}

/** Reads exactly `calendar/sources.json`; called inside the calendar's one restore transaction. */
export function restoreSources(db: DB, files: readonly ExportFile[]): void {
  const file = files.find((f) => f.path === FILE);
  if (!file) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.content ?? "");
  } catch {
    throw new Error(`${FILE} is not JSON`);
  }
  const list = (parsed as { sources?: unknown }).sources;
  if (!Array.isArray(list)) throw new Error(`${FILE} has no sources list`);
  const stamp = new Date().toISOString();
  const insert = db.query(
    `INSERT OR REPLACE INTO calendar_sources (feed_id, calendar_id, name, color, access_role, visible, seen_at, last_error, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, NULL, NULL, ?)`,
  );
  for (const item of list as ExportSource[]) {
    if (!(FEED_IDS as readonly string[]).includes(item.feed)) throw new Error(`${FILE}: unknown feed ${String(item.feed)}`);
    if (typeof item.calendar_id !== 'string' || item.calendar_id === '' || typeof item.name !== 'string') throw new Error(`${FILE}: a source without an id or name`);
    insert.run(item.feed, item.calendar_id, item.name, cleanColor(item.color), item.visible ? 1 : 0, stamp);
  }
}
