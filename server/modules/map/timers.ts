/**
 * The wall's timers, kept by the Burrow itself (approved mockup
 * var/mockup-timers.html, Dan 2026-12-15).
 *
 * The Burrow counts every timer started on the wall. Home Assistant is not
 * needed to start or count one: a wall with no voice satellite (the kiosk has
 * no microphone) starts, lists, rings and dismisses timers all the same. When
 * a timer reaches zero the wall rings it, and, if a parent picked an Echo in
 * Settings › Timers, that Echo rings too, with Alexa's own alarm (a one-second
 * timer it is asked to set), until STOP on the wall or the ring length ends it
 * (Alexa's own timers: echo-timers.ts).
 *
 * Shared household content, per-house state: the quick timers a parent sets
 * (`map_quick_timers`) and the settings (`map_timer_settings`) are durable and
 * exported. The running timers (`map_timers`) are not: a timer is minutes
 * long, and a restore never restarts last week's pizza (restore-drill.ts lists
 * it in NOT_IN_THE_EXPORT).
 *
 * The wall's routes (`/api/panel/m/map/...`) answer only addresses inside
 * BURROW_WALL_NETS: GET /timers (running, quick, ring length), POST
 * /timer-start `{ id, seconds, name }`, POST /timer-cancel `{ id, timer_id }`
 * and POST /timer-stop `{ id, timer_ids }`. The request id makes a retried tap
 * start one timer, not two. Audit rows hold the length and whether it was
 * named, never the name.
 */
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import type { HomeAssistantClient } from '../../ha.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now as nowIso } from '../../lib/ids.ts';
import { exactKeys, fileText, validIso } from '../../lib/restore.ts';
import type { ExportFile, PanelApiCtx, Route } from '../../module.ts';
import { ECHO_ANNOUNCE, intercomPage } from './intercom.ts';
import { ECHO_TIMER_ID, echoTimers, echoTimersNow, echoTimerSources, markEchoCancelled, markWallAlarm, stopEchoRinging } from './echo-timers.ts';

export const TIMERS_MIGRATION = {
  name: 'map/020_timers.sql',
  sql: `CREATE TABLE IF NOT EXISTS map_timers (
  id          TEXT PRIMARY KEY,
  name        TEXT,
  seconds     INTEGER NOT NULL CHECK (seconds BETWEEN 1 AND 86400),
  started_at  INTEGER NOT NULL,
  ends_at     INTEGER NOT NULL,
  stopped_at  INTEGER,
  announced_at INTEGER
);
CREATE INDEX IF NOT EXISTS map_timers_live ON map_timers (stopped_at, ends_at);
CREATE TABLE IF NOT EXISTS map_quick_timers (
  id         TEXT PRIMARY KEY,
  sort       INTEGER NOT NULL,
  name       TEXT NOT NULL,
  picture    TEXT NOT NULL,
  seconds    INTEGER NOT NULL CHECK (seconds BETWEEN 60 AND 86400),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS map_timer_settings (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  announce_entity TEXT,
  ring_seconds    INTEGER NOT NULL,
  updated_at      TEXT NOT NULL
);`,
};

/** Which Echos' own timers a parent keeps off the wall (echo-timers.ts): none at first. */
export const ECHO_TIMERS_MIGRATION = {
  name: 'map/021_echo_timers.sql',
  sql: `ALTER TABLE map_timer_settings ADD COLUMN echo_hidden TEXT NOT NULL DEFAULT '[]';`,
};

export const TIMERS_EXPORT_PATH = 'map/timers.json';

// ---------------------------------------------------------------- the fixed parts

/** A timer's length: one second to twenty-four hours. A quick timer is one minute at least. */
export const TIMER_MIN_SECONDS = 1;
export const TIMER_MAX_SECONDS = 24 * 60 * 60;
export const QUICK_MIN_SECONDS = 60;
/** The wall's sheet holds nine quick timers; the tenth place is Custom. */
export const QUICK_TIMERS_MAX = 9;
/** A timer's name, typed on the wall or set by a parent. */
export const TIMER_NAME_MAX = 24;
/** How long a done timer rings before it stops by itself. */
export const RING_SECONDS = [30, 60, 120, 300] as const;
export const DEFAULT_RING_SECONDS = 120;
/** At most this many timers started on the wall inside TIMER_BURST_MS: a child pressing every button starts a few, not dozens. */
export const TIMER_BURST = 8;
export const TIMER_BURST_MS = 60_000;
/** At most this many timers run at once. */
export const TIMERS_RUNNING_MAX = 12;
/** An announcement is made only this soon after a timer's zero, so a restart never announces an old one. */
export const ANNOUNCE_WINDOW_MS = 60_000;
/** The most Echos a parent can keep off the wall: far more than a house has. */
export const ECHO_HIDDEN_MAX = 50;

/**
 * The pictures a quick timer may wear: kit files (client/public/wall/kit/),
 * as `<group>/<key>`. test/wall-timers-server.test.ts holds each to its file.
 */
export const TIMER_PICTURES = [
  'mark/dinner', 'mark/timer', 'shop/pizza', 'shop/cupcake', 'shop/popcorn', 'shop/moon', 'shop/campfire',
  'task/bath', 'task/school', 'task/piano', 'task/book', 'task/bed', 'task/laundry', 'task/fold', 'task/toys',
  'task/teeth', 'task/dogs', 'task/dishes', 'task/kitchen', 'task/plants', 'task/trash', 'task/shoes', 'task/dressed', 'task/hair',
] as const;
export type TimerPicture = (typeof TIMER_PICTURES)[number];

export type QuickTimer = { id: string; name: string; picture: TimerPicture; seconds: number };
/** `echo_hidden`: the Echos (`sensor.<echo>_next_timer`'s `<echo>`) whose own timers stay off the wall. */
export type TimerSettings = { announce_entity: string | null; ring_seconds: number; echo_hidden: string[] };

/** What a house that never set its quick timers gets. */
export const DEFAULT_QUICK_TIMERS: readonly QuickTimer[] = [
  { id: 'dinner', name: 'Dinner', picture: 'mark/dinner', seconds: 25 * 60 },
  { id: 'bath', name: 'Bath', picture: 'task/bath', seconds: 20 * 60 },
  { id: 'homework', name: 'Homework', picture: 'task/school', seconds: 30 * 60 },
  { id: 'piano', name: 'Piano', picture: 'task/piano', seconds: 15 * 60 },
  { id: 'reading', name: 'Reading', picture: 'task/book', seconds: 20 * 60 },
  { id: 'laundry', name: 'Laundry', picture: 'task/laundry', seconds: 45 * 60 },
  { id: 'tidy-up', name: 'Tidy up', picture: 'task/toys', seconds: 10 * 60 },
  { id: 'teeth', name: 'Teeth', picture: 'task/teeth', seconds: 2 * 60 },
  { id: 'bedtime', name: 'Bedtime', picture: 'task/bed', seconds: 15 * 60 },
];
export const DEFAULT_TIMER_SETTINGS: TimerSettings = { announce_entity: null, ring_seconds: DEFAULT_RING_SECONDS, echo_hidden: [] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const wholeIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const isPicture = (value: unknown): value is TimerPicture => typeof value === 'string' && (TIMER_PICTURES as readonly string[]).includes(value);
const QUICK_ID = /^[a-z0-9-]{1,40}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const TIMER_ID = /^t_[A-Za-z0-9_-]{8,64}$/;
const ECHO_NAME = /^[a-z0-9_]{1,64}$/;

/** A list of Echos to keep off the wall, checked: each named as its sensor names it, none twice. Null when it is not that. */
function echoList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > ECHO_HIDDEN_MAX) return null;
  if (value.some((one) => typeof one !== 'string' || !ECHO_NAME.test(one))) return null;
  const list = [...new Set(value as string[])].sort();
  return list.length === value.length ? list : null;
}
/** Letters, digits, spaces and a little punctuation: what a family types for a timer. No pictures, nothing invisible. */
const NAME_LETTERS = /^[\p{L}\p{M}\p{N} '’&.,!?-]+$/u;

/**
 * A timer's name as typed: spaces folded and trimmed, at most TIMER_NAME_MAX
 * letters, words and a little punctuation only. Null when it is empty or holds
 * anything else.
 */
export function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const folded = value.replace(/\s+/g, ' ').trim();
  if (!folded || [...folded].length > TIMER_NAME_MAX || !NAME_LETTERS.test(folded)) return null;
  return folded;
}

// ---------------------------------------------------------------- the house's choices

type QuickRow = { id: string; sort: number; name: string; picture: string; seconds: number; updated_at: string };
type SettingsRow = { announce_entity: string | null; ring_seconds: number; echo_hidden: string; updated_at: string };

function settingsRow(db: DB): SettingsRow | null {
  return db.query<SettingsRow, []>('SELECT announce_entity, ring_seconds, echo_hidden, updated_at FROM map_timer_settings WHERE id = 1').get();
}

export function readTimerSettings(db: DB): TimerSettings {
  const row = settingsRow(db);
  if (!row) return { ...DEFAULT_TIMER_SETTINGS };
  return {
    announce_entity: row.announce_entity && ECHO_ANNOUNCE.test(row.announce_entity) ? row.announce_entity : null,
    ring_seconds: (RING_SECONDS as readonly number[]).includes(row.ring_seconds) ? row.ring_seconds : DEFAULT_RING_SECONDS,
    echo_hidden: hiddenOf(row.echo_hidden),
  };
}

function hiddenOf(raw: string): string[] {
  try {
    return echoList(JSON.parse(raw)) ?? [];
  } catch {
    return [];
  }
}

/** The quick timers: the parent's list once one is saved (an empty list too), the defaults before. */
export function readQuickTimers(db: DB): QuickTimer[] {
  if (!settingsRow(db)) return DEFAULT_QUICK_TIMERS.map((quick) => ({ ...quick }));
  return db.query<QuickRow, []>('SELECT id, sort, name, picture, seconds, updated_at FROM map_quick_timers ORDER BY sort, id').all()
    .filter((row) => isPicture(row.picture))
    .map((row) => ({ id: row.id, name: row.name, picture: row.picture as TimerPicture, seconds: row.seconds }));
}

function writeSettings(db: DB, settings: TimerSettings, at: string): void {
  db.run(
    `INSERT INTO map_timer_settings (id, announce_entity, ring_seconds, echo_hidden, updated_at) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET announce_entity = excluded.announce_entity, ring_seconds = excluded.ring_seconds,
       echo_hidden = excluded.echo_hidden, updated_at = excluded.updated_at`,
    [settings.announce_entity, settings.ring_seconds, JSON.stringify(settings.echo_hidden), at],
  );
}

function writeQuick(db: DB, quick: readonly QuickTimer[], at: string): void {
  db.run('DELETE FROM map_quick_timers');
  quick.forEach((one, sort) => {
    db.query('INSERT INTO map_quick_timers (id, sort, name, picture, seconds, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(one.id, sort, one.name, one.picture, one.seconds, at);
  });
}

/** A whole quick-timer list from the settings page, checked: at most nine, each named, pictured and a minute to a day long. */
export function checkedQuickTimers(raw: unknown): QuickTimer[] {
  if (!Array.isArray(raw)) throw badRequest('quick timers are a list');
  if (raw.length > QUICK_TIMERS_MAX) throw badRequest(`the wall holds ${QUICK_TIMERS_MAX} quick timers`);
  const seen = new Set<string>();
  return raw.map((value, i) => {
    if (!isRecord(value) || !exactKeys(value, ['id', 'name', 'picture', 'seconds'])) throw badRequest(`quick timer ${i + 1} needs id, name, picture and seconds`);
    if (typeof value.id !== 'string' || !QUICK_ID.test(value.id) || seen.has(value.id)) throw badRequest(`quick timer ${i + 1} has no id of its own`);
    seen.add(value.id);
    const name = cleanName(value.name);
    if (!name) throw badRequest(`quick timer ${i + 1}: a name is 1 to ${TIMER_NAME_MAX} letters, words only`);
    if (!isPicture(value.picture)) throw badRequest(`quick timer ${i + 1}: that picture is not in the kit`);
    if (!wholeIn(value.seconds, QUICK_MIN_SECONDS, TIMER_MAX_SECONDS) || value.seconds % 60 !== 0) throw badRequest(`quick timer ${i + 1}: a length is whole minutes, 1 minute to 24 hours`);
    return { id: value.id, name, picture: value.picture, seconds: value.seconds };
  });
}

/** A settings change: any of the three, the others kept. */
export function changedTimerSettings(old: TimerSettings, raw: unknown, echos: ReadonlySet<string>): TimerSettings {
  if (!isRecord(raw)) throw badRequest('timer settings must be an object');
  const extra = Object.keys(raw).find((key) => key !== 'announce_entity' && key !== 'ring_seconds' && key !== 'echo_hidden');
  if (extra) throw badRequest(`timer settings do not have ${extra}`);
  if (!Object.keys(raw).length) throw badRequest('say what changes: announce_entity, ring_seconds or echo_hidden');
  let announce = old.announce_entity;
  if ('announce_entity' in raw) {
    if (raw.announce_entity === null) announce = null;
    else if (typeof raw.announce_entity === 'string' && ECHO_ANNOUNCE.test(raw.announce_entity) && echos.has(raw.announce_entity)) announce = raw.announce_entity;
    else throw badRequest('that Echo is not one the house has');
  }
  let ring = old.ring_seconds;
  if ('ring_seconds' in raw) {
    if (!(RING_SECONDS as readonly unknown[]).includes(raw.ring_seconds)) throw badRequest(`ringing stops after ${RING_SECONDS.join(', ')} seconds`);
    ring = raw.ring_seconds as number;
  }
  let hidden = old.echo_hidden;
  if ('echo_hidden' in raw) {
    const list = echoList(raw.echo_hidden);
    if (!list) throw badRequest(`echo_hidden is a list of at most ${ECHO_HIDDEN_MAX} Echos, each once`);
    hidden = list;
  }
  return { announce_entity: announce, ring_seconds: ring, echo_hidden: hidden };
}

// ---------------------------------------------------------------- running timers

export type RunningTimer = { id: string; name: string | null; total_seconds: number; seconds_left: number; ends_at: number };
type TimerRow = { id: string; name: string | null; seconds: number; started_at: number; ends_at: number };

/** Every timer not stopped and not yet rung out, soonest first. A done one is listed until its ring ends, with 0 left. */
export function runningTimers(db: DB, at: number): RunningTimer[] {
  const ringMs = readTimerSettings(db).ring_seconds * 1000;
  return db.query<TimerRow, [number]>(
    'SELECT id, name, seconds, started_at, ends_at FROM map_timers WHERE stopped_at IS NULL AND ends_at > ? ORDER BY ends_at, id',
  ).all(at - ringMs).map((row) => ({
    id: row.id, name: row.name, total_seconds: row.seconds,
    seconds_left: Math.max(0, Math.ceil((row.ends_at - at) / 1000)), ends_at: row.ends_at,
  }));
}

/** Rows a day past their end, or stopped a day ago, are let go. */
export function pruneTimers(db: DB, at: number): void {
  db.query('DELETE FROM map_timers WHERE ends_at < ? OR (stopped_at IS NOT NULL AND stopped_at < ?)').run(at - 86_400_000, at - 86_400_000);
}

export type StartAnswer = { ok: true; timer: RunningTimer } | { ok: false; reason: 'too_many' };

/** Start one timer; the same request id twice starts it once. */
export function startTimer(db: DB, requestId: string, seconds: number, name: string | null, at: number): StartAnswer {
  const id = `t_${requestId}`;
  const known = db.query<TimerRow, [string]>('SELECT id, name, seconds, started_at, ends_at FROM map_timers WHERE id = ?').get(id);
  if (!known) {
    if (runningTimers(db, at).length >= TIMERS_RUNNING_MAX) return { ok: false, reason: 'too_many' };
    db.query('INSERT INTO map_timers (id, name, seconds, started_at, ends_at) VALUES (?, ?, ?, ?, ?)').run(id, name, seconds, at, at + seconds * 1000);
  }
  const row = known ?? { id, name, seconds, started_at: at, ends_at: at + seconds * 1000 };
  return { ok: true, timer: { id, name: row.name, total_seconds: row.seconds, seconds_left: Math.max(0, Math.ceil((row.ends_at - at) / 1000)), ends_at: row.ends_at } };
}

/** Stop timers early (Dismiss) or after they rang (Stop). Answers how many it stopped. */
export function stopTimers(db: DB, ids: readonly string[], at: number): number {
  let stopped = 0;
  for (const id of ids) stopped += db.query('UPDATE map_timers SET stopped_at = ? WHERE id = ? AND stopped_at IS NULL').run(at, id).changes;
  return stopped;
}

/** What the Echo says when a timer is done. */
export function doneLine(name: string | null): string {
  return name ? `The ${name} timer is done.` : 'Your timer is done.';
}

// ---------------------------------------------------------------- the announcer

const PANEL: Actor = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] };

/** The wall timers to ring on the parents' Echo now: each that reached zero inside the last minute and was never rung there. */
function dueOnEcho(db: DB, at: number): { id: string; name: string | null }[] {
  return db.query<{ id: string; name: string | null }, [number, number]>(
    'SELECT id, name FROM map_timers WHERE stopped_at IS NULL AND announced_at IS NULL AND ends_at <= ? AND ends_at > ? ORDER BY ends_at, id',
  ).all(at, at - ANNOUNCE_WINDOW_MS);
}

/** Per house: the wall timers ringing on an Echo now, by timer id, and the Echo's announce entity. */
const echoAlarms = new WeakMap<DB, Map<string, string>>();
const alarmsOf = (db: DB) => {
  const alarms = echoAlarms.get(db) ?? new Map<string, string>();
  echoAlarms.set(db, alarms);
  return alarms;
};

/**
 * One pass of the announcer: every timer due on the Echo (`dueOnEcho`) is marked, then rung on the
 * parent's Echo if one is picked. The Echo is asked to "set a timer for one second", so it rings with
 * Alexa's own alarm until someone taps STOP on the wall or the wall's ring length runs out
 * (`ringOutOnEcho` then says "stop" to it). An Echo group ("Everywhere") is no one device and cannot
 * set a timer: it says "<name> timer is done" once instead. Marked first, so two passes never ring
 * it twice. Answers how many timers were rung.
 */
export async function announceDone(db: DB, ha: HomeAssistantClient | undefined, at: number): Promise<number> {
  const due = dueOnEcho(db, at);
  if (!due.length) return 0;
  for (const timer of due) db.query('UPDATE map_timers SET announced_at = ? WHERE id = ?').run(at, timer.id);
  const echo = readTimerSettings(db).announce_entity;
  if (!echo || !ha) return 0;
  const alarms = alarmsOf(db);
  // One alarm per Echo: a second timer done while it rings joins the ring already going.
  let rings = [...alarms.values()].includes(echo);
  if (!rings) {
    try {
      rings = (await ha.alexaCommand('panel', echo, 'ring_timer')).ok;
    } catch {
      rings = false;
    }
    if (rings) markWallAlarm(echo.replace(/^notify\./, '').replace(/_announce$/, ''), at);
  }
  let said = 0;
  for (const timer of due) {
    let ok = rings;
    if (rings) alarms.set(timer.id, echo);
    else {
      try {
        ok = (await ha.announce('panel', [echo], doneLine(timer.name))).ok;
      } catch {
        ok = false;
      }
    }
    if (ok) said += 1;
    audit(db, PANEL, 'map.timer.announce', echo, { ok, alarm: rings, named: timer.name !== null });
  }
  return said;
}

/**
 * The Echo stops ringing once no wall timer it rings for is still ringing: each was stopped on the
 * wall (STOP, Dismiss) or rang out its ring length. Then it is told "stop". Answers how many Echos were.
 */
export async function ringOutOnEcho(db: DB, ha: HomeAssistantClient | undefined, at: number): Promise<number> {
  const alarms = echoAlarms.get(db);
  if (!alarms?.size) return 0;
  const ringMs = readTimerSettings(db).ring_seconds * 1000;
  const done = new Set<string>();
  for (const [id, echo] of alarms) {
    const row = db.query<{ ends_at: number; stopped_at: number | null }, [string]>('SELECT ends_at, stopped_at FROM map_timers WHERE id = ?').get(id);
    if (!row || row.stopped_at !== null || row.ends_at + ringMs <= at) {
      alarms.delete(id);
      done.add(echo);
    }
  }
  let stopped = 0;
  for (const echo of done) {
    if ([...alarms.values()].includes(echo) || !ha) continue;
    let ok = false;
    try {
      ok = (await ha.alexaCommand('panel', echo, 'stop')).ok;
    } catch {
      ok = false;
    }
    if (ok) stopped += 1;
    audit(db, PANEL, 'map.timer.alarm_stop', echo, { ok });
  }
  return stopped;
}

/** The announcer's loop, started with the module; checks once a second. */
export function startTimerAnnouncer(db: DB, homeAssistant: () => Promise<HomeAssistantClient | undefined>): () => void {
  let busy = false;
  let pruned = 0;
  const handle = setInterval(() => {
    if (busy) return;
    busy = true;
    const at = Date.now();
    void (async () => {
      try {
        if (at - pruned > 3_600_000) {
          pruneTimers(db, at);
          pruned = at;
        }
        if (dueOnEcho(db, at).length) await announceDone(db, await homeAssistant().catch(() => undefined), at);
        if (echoAlarms.get(db)?.size) await ringOutOnEcho(db, await homeAssistant().catch(() => undefined), at);
      } catch {
        // A closed database at shutdown, or the house away: the next pass tries again.
      } finally {
        busy = false;
      }
    })();
  }, 1_000);
  (handle as { unref?: () => void }).unref?.();
  return () => clearInterval(handle);
}

// ---------------------------------------------------------------- the wall's routes

export type TimersPanelDeps = {
  wallAllowed: (ctx: PanelApiCtx) => boolean;
  now: () => number;
  /** The house, for Alexa's own timers (echo-timers.ts); none in a test or a house without one. */
  homeAssistant?: () => Promise<HomeAssistantClient | undefined>;
};

/**
 * What the wall reads: the running timers, the Echos' own (`echo_timers`, which the wall shows and
 * never rings), the quick timers and how long a done one rings.
 */
export function wallTimers(db: DB, at: number, ha?: Pick<HomeAssistantClient, 'getStates'>) {
  const settings = readTimerSettings(db);
  const echo = echoTimersNow(ha, settings.echo_hidden, at);
  return {
    timers: runningTimers(db, at), echo_timers: echo.running, echo_ringing: echo.ringing,
    quick: readQuickTimers(db), ring_seconds: settings.ring_seconds, now: at,
  };
}

/** The wall's timer routes; null passes the request on. */
export function createTimersPanelApi(deps: TimersPanelDeps): (ctx: PanelApiCtx) => Promise<Response | null> {
  // The burst is counted per house (per database), so one wall's presses never hold another's.
  const startsBy = new WeakMap<DB, number[]>();
  return async (ctx) => {
    const paths = ['/timers', '/timer-start', '/timer-cancel', '/timer-stop'];
    if (!paths.includes(ctx.subPath)) return null;
    if (ctx.subPath === '/timers' ? ctx.method !== 'GET' : ctx.method !== 'POST') return null;
    if (ctx.req.headers.has('cf-connecting-ip')) throw notFound();
    if (!deps.wallAllowed(ctx)) throw notFound();
    const at = deps.now();
    const house = async () => deps.homeAssistant?.().catch(() => undefined);
    if (ctx.method === 'GET') return json(wallTimers(ctx.db, at, await house()));

    const body = await ctx.body<unknown>();
    if (!isRecord(body) || typeof body.id !== 'string' || !REQUEST_ID.test(body.id)) throw badRequest('expected a request id');

    if (ctx.subPath === '/timer-start') {
      if (!exactKeys(body, ['id', 'seconds', 'name'])) throw badRequest('expected { id, seconds, name }');
      if (!wholeIn(body.seconds, TIMER_MIN_SECONDS, TIMER_MAX_SECONDS)) throw badRequest('a timer is 1 second to 24 hours, in whole seconds');
      const name = body.name === null ? null : cleanName(body.name);
      if (body.name !== null && name === null) throw badRequest(`a name is 1 to ${TIMER_NAME_MAX} letters, words only`);
      const starts = startsBy.get(ctx.db) ?? [];
      startsBy.set(ctx.db, starts);
      while (starts.length && at - starts[0]! > TIMER_BURST_MS) starts.shift();
      if (starts.length >= TIMER_BURST) {
        audit(ctx.db, PANEL, 'map.panel.timer.start', 'timer', { outcome: 'too_many', seconds: body.seconds, named: name !== null });
        return json({ ok: false, reason: 'too_many' }, { status: 429 });
      }
      starts.push(at);
      const started = startTimer(ctx.db, body.id, body.seconds, name, at);
      audit(ctx.db, PANEL, 'map.panel.timer.start', 'timer', { outcome: started.ok ? 'started' : started.reason, seconds: body.seconds, named: name !== null });
      return started.ok ? json({ ok: true, timer: started.timer }) : json({ ok: false, reason: started.reason }, { status: 429 });
    }

    // An Echo's timer: Dismiss says "cancel the timer" to that Echo. With two timers on it Alexa asks which, out loud.
    if (ctx.subPath === '/timer-cancel' && typeof body.timer_id === 'string' && body.timer_id.startsWith('echo:')) {
      const echo = exactKeys(body, ['id', 'timer_id']) ? ECHO_TIMER_ID.exec(body.timer_id)?.[1] : undefined;
      if (!echo) throw badRequest('expected { id, timer_id }');
      const ha = await house();
      const timer = echoTimers(ha, [], at).find((one) => one.id === body.timer_id);
      if (!ha || !timer) {
        audit(ctx.db, PANEL, 'map.panel.timer.cancel', 'echo', { stopped: 0, echo: true });
        return json({ ok: true, stopped: 0 });
      }
      let ok = false;
      try {
        ok = (await ha.alexaCommand('panel', `sensor.${echo}_next_timer`, 'cancel_timer')).ok;
      } catch {
        ok = false;
      }
      if (ok) markEchoCancelled(echo, timer.ends_at, at);
      audit(ctx.db, PANEL, 'map.panel.timer.cancel', 'echo', { stopped: ok ? 1 : 0, echo: true });
      return ok ? json({ ok: true, stopped: 1 }) : json({ ok: false, reason: 'echo_unreachable' }, { status: 502 });
    }

    // STOP on an Echo's ringing timer: say "stop" to each of those Echos, and the card goes.
    if (ctx.subPath === '/timer-stop' && Array.isArray(body.timer_ids) && body.timer_ids.length > 0
      && body.timer_ids.every((id) => typeof id === 'string' && id.startsWith('echo:'))) {
      const echos = exactKeys(body, ['id', 'timer_ids']) && body.timer_ids.length <= TIMERS_RUNNING_MAX
        ? (body.timer_ids as string[]).map((id) => ECHO_TIMER_ID.exec(id)?.[1]) : null;
      if (!echos || echos.some((echo) => !echo)) throw badRequest('expected { id, timer_ids }');
      const ha = await house();
      let stopped = 0;
      for (const echo of new Set(echos as string[])) {
        if (!ha || !stopEchoRinging(ha, echo, at)) continue;
        try {
          if ((await ha.alexaCommand('panel', `sensor.${echo}_next_timer`, 'stop')).ok) stopped += 1;
        } catch {
          // The card goes anyway: the Echo stops by itself, or by "Alexa, stop".
        }
      }
      audit(ctx.db, PANEL, 'map.panel.timer.stop', 'echo', { stopped, echo: true });
      return json({ ok: true, stopped });
    }

    const ids = ctx.subPath === '/timer-cancel'
      ? (exactKeys(body, ['id', 'timer_id']) && typeof body.timer_id === 'string' ? [body.timer_id] : null)
      : (exactKeys(body, ['id', 'timer_ids']) && Array.isArray(body.timer_ids) && body.timer_ids.length <= TIMERS_RUNNING_MAX ? body.timer_ids : null);
    if (!ids || ids.some((id) => typeof id !== 'string' || !TIMER_ID.test(id))) throw badRequest(ctx.subPath === '/timer-cancel' ? 'expected { id, timer_id }' : 'expected { id, timer_ids }');
    const stopped = stopTimers(ctx.db, ids as string[], at);
    const action = ctx.subPath === '/timer-cancel' ? 'map.panel.timer.cancel' : 'map.panel.timer.stop';
    audit(ctx.db, PANEL, action, 'timer', { stopped });
    return json({ ok: true, stopped });
  };
}

// ---------------------------------------------------------------- the parents' routes

export type TimersAdminPage = {
  quick: QuickTimer[];
  settings: TimerSettings;
  /** The Echos the house has, for "Also announce on". */
  echos: { entity_id: string; name: string }[];
  /** Every Echo with a timer sensor, for "Alexa timers": `on` while its timers show on the wall. */
  echo_timers: { echo: string; name: string; on: boolean }[];
  pictures: readonly TimerPicture[];
  max: number;
  ring_choices: readonly number[];
};

export function timersRoutes(deps: { homeAssistant: () => Promise<HomeAssistantClient | undefined> }): Route[] {
  const echosOf = async (db: DB) => {
    const ha = await deps.homeAssistant().catch(() => undefined);
    return intercomPage(db, ha).echos.filter((echo) => !echo.gone).map((echo) => ({ entity_id: echo.entity_id, name: echo.name }));
  };
  const echoTimersOf = async (db: DB) => {
    const hidden = readTimerSettings(db).echo_hidden;
    const found = echoTimerSources(await deps.homeAssistant().catch(() => undefined));
    const known = new Set(found.map((one) => one.echo));
    // An unticked Echo Home Assistant no longer has stays listed, so a parent can tick it back.
    const gone = hidden.filter((echo) => !known.has(echo)).map((echo) => ({ echo, name: echo.replace(/_/g, ' ') }));
    return [...found, ...gone].map((one) => ({ echo: one.echo, name: one.name, on: !hidden.includes(one.echo) }));
  };
  const page = async (db: DB): Promise<TimersAdminPage> => ({
    quick: readQuickTimers(db), settings: readTimerSettings(db), echos: await echosOf(db), echo_timers: await echoTimersOf(db),
    pictures: TIMER_PICTURES, max: QUICK_TIMERS_MAX, ring_choices: RING_SECONDS,
  });
  return [
    {
      method: 'GET', path: '/timers', scope: 'map:read', admin: true,
      handler: async (ctx) => page(ctx.db),
    },
    {
      method: 'PUT', path: '/timers/quick', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<unknown>();
        if (!isRecord(body) || !exactKeys(body, ['quick'])) throw badRequest('expected { quick }');
        const quick = checkedQuickTimers(body.quick);
        const at = nowIso();
        ctx.db.transaction(() => {
          writeSettings(ctx.db, readTimerSettings(ctx.db), at);
          writeQuick(ctx.db, quick, at);
        })();
        audit(ctx.db, ctx.actor, 'map.timers.quick', null, { count: quick.length });
        return page(ctx.db);
      },
    },
    {
      method: 'PUT', path: '/timers/settings', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<unknown>();
        const echos = new Set((await echosOf(ctx.db)).map((echo) => echo.entity_id));
        const old = readTimerSettings(ctx.db);
        // The Echo already picked stays allowed, even while Home Assistant is away.
        if (old.announce_entity) echos.add(old.announce_entity);
        const next = changedTimerSettings(old, body, echos);
        const quick = readQuickTimers(ctx.db);
        const at = nowIso();
        ctx.db.transaction(() => {
          const first = !settingsRow(ctx.db);
          writeSettings(ctx.db, next, at);
          // The first save of anything keeps the list the wall showed, so the defaults do not vanish.
          if (first) writeQuick(ctx.db, quick, at);
        })();
        audit(ctx.db, ctx.actor, 'map.timers.settings', next.announce_entity, { ring_seconds: next.ring_seconds, echo_hidden: next.echo_hidden.length });
        return page(ctx.db);
      },
    },
  ];
}

// ---------------------------------------------------------------- export and restore

/** The export holds the house's quick timers and settings once a parent has saved them. */
export function exportTimers(db: DB): ExportFile[] {
  const row = settingsRow(db);
  if (!row) return [];
  const quick = db.query<QuickRow, []>('SELECT id, sort, name, picture, seconds, updated_at FROM map_quick_timers ORDER BY sort, id').all()
    .map((one) => ({ id: one.id, name: one.name, picture: one.picture, seconds: one.seconds, updated_at: one.updated_at }));
  const content = { announce_entity: row.announce_entity, ring_seconds: row.ring_seconds, echo_hidden: hiddenOf(row.echo_hidden), updated_at: row.updated_at, quick };
  return [{ path: TIMERS_EXPORT_PATH, content: JSON.stringify(content, null, 2) + '\n' }];
}

export function restoreTimers(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === TIMERS_EXPORT_PATH)) return;
  const content = fileText(files, TIMERS_EXPORT_PATH);
  if (content === undefined) throw new Error(`${TIMERS_EXPORT_PATH} is not a plain file`);
  let data: unknown;
  try { data = JSON.parse(content); } catch { throw new Error(`${TIMERS_EXPORT_PATH} is not JSON`); }
  // An export from before Alexa's timers has no echo_hidden: every Echo shows.
  if (!isRecord(data) || !(exactKeys(data, ['announce_entity', 'ring_seconds', 'updated_at', 'quick'])
    || exactKeys(data, ['announce_entity', 'ring_seconds', 'echo_hidden', 'updated_at', 'quick']))) {
    throw new Error(`${TIMERS_EXPORT_PATH} must hold exactly announce_entity, ring_seconds, echo_hidden, updated_at and quick`);
  }
  const hidden = 'echo_hidden' in data ? echoList(data.echo_hidden) : [];
  if (!hidden) throw new Error(`${TIMERS_EXPORT_PATH}: echo_hidden is not a list of Echos`);
  if (!(data.announce_entity === null || (typeof data.announce_entity === 'string' && ECHO_ANNOUNCE.test(data.announce_entity)))) throw new Error(`${TIMERS_EXPORT_PATH}: announce_entity is not an Echo`);
  if (!(RING_SECONDS as readonly unknown[]).includes(data.ring_seconds)) throw new Error(`${TIMERS_EXPORT_PATH}: ring_seconds is not a choice`);
  if (!validIso(data.updated_at)) throw new Error(`${TIMERS_EXPORT_PATH}: updated_at is not a time`);
  if (!Array.isArray(data.quick)) throw new Error(`${TIMERS_EXPORT_PATH}: quick is not a list`);
  const rows = data.quick.map((value, i) => {
    if (!isRecord(value) || !exactKeys(value, ['id', 'name', 'picture', 'seconds', 'updated_at']) || !validIso(value.updated_at)) {
      throw new Error(`${TIMERS_EXPORT_PATH} quick timer ${i} is malformed`);
    }
    const { updated_at, ...one } = value;
    try {
      return { quick: checkedQuickTimers([one])[0]!, updated_at: updated_at as string };
    } catch {
      throw new Error(`${TIMERS_EXPORT_PATH} quick timer ${i} is malformed`);
    }
  });
  if (rows.length > QUICK_TIMERS_MAX || new Set(rows.map((row) => row.quick.id)).size !== rows.length) throw new Error(`${TIMERS_EXPORT_PATH}: quick timers repeat or overflow`);
  writeSettings(db, { announce_entity: data.announce_entity as string | null, ring_seconds: data.ring_seconds as number, echo_hidden: hidden }, data.updated_at as string);
  db.run('DELETE FROM map_quick_timers');
  rows.forEach((row, sort) => {
    db.query('INSERT INTO map_quick_timers (id, sort, name, picture, seconds, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(row.quick.id, sort, row.quick.name, row.quick.picture, row.quick.seconds, row.updated_at);
  });
}
