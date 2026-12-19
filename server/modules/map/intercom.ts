/**
 * The wall's intercom (approved mockup var/mockup-wall-next.html, frame D, Dan
 * 2026-12-15): pick rooms, pick a line ("Dinner's ready — come on down!") or
 * type one, and the house's Echos in those rooms say it. One-way: Home
 * Assistant can make an Echo announce, never start a Drop In.
 *
 * The Echos are found, not typed in (approved mockup
 * var/mockup-intercom-settings.html, Dan 2026-12-15): Home Assistant's Alexa
 * Devices integration gives each Echo a `notify.<echo>_announce` entity, and
 * the Burrow already reads every entity through the key it has
 * (BURROW_HASS_TOKEN). A parent picks which Echos the wall can call, and names
 * each room, in Settings › The House › Intercom.
 *
 * Nothing is written until a parent opens that page. Until then every Echo
 * found is on the intercom, so it works with no setup. The first time the page
 * is opened it records what it showed (`/intercom/seen`), every Echo ticked;
 * an Echo Home Assistant gains after that comes in off and marked new, so a
 * new bedroom Echo is not called until a parent says so. An Echo Home
 * Assistant no longer has stays listed, gone, until a parent takes it off.
 * They are not the music speakers: Music Assistant's players cannot say a
 * line of text.
 *
 * The wall's routes answer only from the wall's own addresses. Each
 * announcement is audited: which rooms and whether the house took it, never
 * the words.
 */
import { actorRef } from '../../actor.ts';
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { HA_ANNOUNCE_MAX, HA_ANNOUNCE_MAX_ROOMS, type HAState, type HomeAssistantClient } from '../../ha.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys, fileText, validIso } from '../../lib/restore.ts';
import type { ExportFile, PanelApiCtx, Route } from '../../module.ts';

export const INTERCOM_MIGRATION = {
  name: 'map/017_intercom.sql',
  sql: `CREATE TABLE IF NOT EXISTS map_intercom (
  entity_id  TEXT PRIMARY KEY,
  name       TEXT,
  on_wall    INTEGER NOT NULL CHECK (on_wall IN (0, 1)),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS map_intercom_setup (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  set_up_at TEXT NOT NULL
);`,
};

export const INTERCOM_EXPORT_PATH = 'map/intercom.json';

/** An Echo's announce entity, as Home Assistant's Alexa Devices integration names it. */
export const ECHO_ANNOUNCE = /^notify\.[a-z0-9_]+_announce$/;
/** What a parent's Test says. */
export const INTERCOM_TEST_LINE = "This is the wall's intercom.";
/** A room name's longest. */
export const INTERCOM_NAME_MAX = 40;

export type IntercomRoom = { id: string; name: string };
export type IntercomEcho = {
  entity_id: string;
  /** The room name the wall says: the parent's, or Home Assistant's without "Echo" and "Announce". */
  name: string;
  /** Home Assistant's own name for it, so a renamed room can still be matched to its Echo. */
  ha_name: string;
  on: boolean;
  /** Found since a parent last looked, and so off until ticked. */
  new: boolean;
  /** Home Assistant no longer has it: the wall cannot call it. */
  gone: boolean;
};
export type IntercomPage = { connected: boolean; set_up: boolean; echos: IntercomEcho[]; max_on: number };

type IntercomRow = { entity_id: string; name: string | null; on_wall: number; updated_at: string };

function rows(db: DB): IntercomRow[] {
  return db.query<IntercomRow, []>('SELECT entity_id, name, on_wall, updated_at FROM map_intercom ORDER BY entity_id').all();
}

function setUpAt(db: DB): string | null {
  return db.query<{ set_up_at: string }, []>('SELECT set_up_at FROM map_intercom_setup WHERE id = 1').get()?.set_up_at ?? null;
}

/** A room name: one line, spaces folded, at most INTERCOM_NAME_MAX letters; empty means "Home Assistant's". */
export function cleanRoomName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return [...value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, INTERCOM_NAME_MAX).join('').trim();
}

/** Home Assistant's name for an Echo: its friendly name, or its entity id in words. */
export function haName(entityId: string, state?: HAState): string {
  const friendly = state?.attributes.friendly_name;
  if (typeof friendly === 'string' && cleanRoomName(friendly)) return cleanRoomName(friendly);
  const words = entityId.slice('notify.'.length).replace(/_/g, ' ');
  return cleanRoomName(words.replace(/\b\w/g, (letter) => letter.toUpperCase()));
}

/** The room a name first suggests: Home Assistant's name without "Echo" (or "Echo Dot", "Echo Show"…) and "Announce" ("Kitchen Echo Announce" → "Kitchen"). */
export function roomFromHaName(name: string): string {
  return cleanRoomName(name.replace(/\b(echo(\s+(dot|show|pop|spot|studio|plus|flex|auto))?|announce)\b/gi, ' ').replace(/['’]s\s*$/i, '')) || name;
}

/** The Echos Home Assistant has, by entity id; undefined until the Burrow has read the house at least once. */
function foundEchos(ha: HomeAssistantClient | undefined): Map<string, HAState> | undefined {
  if (!ha || ha.getSync().last_success === null) return undefined;
  const found = new Map<string, HAState>();
  for (const state of ha.getStates()) if (ECHO_ANNOUNCE.test(state.entity_id)) found.set(state.entity_id, state);
  return found;
}

/**
 * What the Intercom page shows: every Echo Home Assistant has and every one a
 * parent kept, new ones first, then by room name, the gone ones last.
 */
export function intercomPage(db: DB, ha: HomeAssistantClient | undefined): IntercomPage {
  const found = foundEchos(ha);
  const kept = rows(db);
  const setUp = setUpAt(db) !== null;
  if (!found) return { connected: false, set_up: setUp, echos: [], max_on: HA_ANNOUNCE_MAX_ROOMS };
  const byId = new Map(kept.map((row) => [row.entity_id, row]));
  const echos: IntercomEcho[] = [];
  for (const [id, state] of found) {
    const row = byId.get(id);
    const ha_name = haName(id, state);
    echos.push(row
      ? { entity_id: id, name: row.name ?? roomFromHaName(ha_name), ha_name, on: row.on_wall === 1, new: false, gone: false }
      : { entity_id: id, name: roomFromHaName(ha_name), ha_name, on: !setUp, new: setUp, gone: false });
  }
  for (const row of kept) {
    if (found.has(row.entity_id)) continue;
    const ha_name = haName(row.entity_id);
    echos.push({ entity_id: row.entity_id, name: row.name ?? roomFromHaName(ha_name), ha_name, on: row.on_wall === 1, new: false, gone: true });
  }
  const rank = (echo: IntercomEcho) => (echo.new ? 0 : echo.gone ? 2 : 1);
  echos.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.entity_id.localeCompare(b.entity_id));
  return { connected: true, set_up: setUp, echos, max_on: HA_ANNOUNCE_MAX_ROOMS };
}

/**
 * The rooms the wall can call: the ticked Echos Home Assistant still has, at
 * most HA_ANNOUNCE_MAX_ROOMS. While Home Assistant is reconnecting, the Echos
 * a parent ticked, so the CALL button does not blink away with the link.
 */
export function intercomRooms(db: DB, ha: HomeAssistantClient | undefined): IntercomRoom[] {
  const page = intercomPage(db, ha);
  const echos = page.connected
    ? page.echos.filter((echo) => echo.on && !echo.gone)
    : rows(db).filter((row) => row.on_wall === 1).map((row) => ({ entity_id: row.entity_id, name: row.name ?? roomFromHaName(haName(row.entity_id)) }));
  return echos.slice(0, HA_ANNOUNCE_MAX_ROOMS).map((echo) => ({ id: echo.entity_id, name: echo.name }));
}

/** How many Echos are new since a parent last looked (the hub's badge). */
export function newEchoCount(page: IntercomPage): number {
  return page.echos.filter((echo) => echo.new).length;
}

/** Record what the page showed: every Echo found and not yet kept, ticked on the first visit and off after. */
export function recordSeen(db: DB, page: IntercomPage, at = now()): number {
  if (!page.connected) return 0;
  let added = 0;
  db.transaction(() => {
    for (const echo of page.echos) {
      if (echo.gone) continue;
      added += db.query('INSERT OR IGNORE INTO map_intercom (entity_id, name, on_wall, updated_at) VALUES (?, NULL, ?, ?)')
        .run(echo.entity_id, echo.on ? 1 : 0, at).changes;
    }
    db.query('INSERT OR IGNORE INTO map_intercom_setup (id, set_up_at) VALUES (1, ?)').run(at);
  })();
  return added;
}

/** Tick, untick or rename one Echo. Refused for an Echo the page does not list, or a thirteenth ticked. */
export function putEcho(db: DB, page: IntercomPage, entityId: string, change: Record<string, unknown>, at = now()): IntercomEcho {
  const echo = page.echos.find((one) => one.entity_id === entityId);
  if (!echo) throw notFound('That Echo is not on the intercom.');
  if ('on' in change && typeof change.on !== 'boolean') throw badRequest('on is a yes or a no');
  if ('name' in change && typeof change.name !== 'string') throw badRequest('a room name is words');
  const on = typeof change.on === 'boolean' ? change.on : echo.on;
  if (on && !echo.on && page.echos.filter((one) => one.on && !one.gone).length >= HA_ANNOUNCE_MAX_ROOMS) {
    throw badRequest(`The intercom reaches ${HA_ANNOUNCE_MAX_ROOMS} Echos at most. Untick one first.`);
  }
  const kept = db.query<{ name: string | null }, [string]>('SELECT name FROM map_intercom WHERE entity_id = ?').get(entityId);
  let name = kept?.name ?? null;
  if (typeof change.name === 'string') {
    const clean = cleanRoomName(change.name);
    name = clean && clean !== roomFromHaName(echo.ha_name) ? clean : null;
  }
  db.query(`INSERT INTO map_intercom (entity_id, name, on_wall, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(entity_id) DO UPDATE SET name = excluded.name, on_wall = excluded.on_wall, updated_at = excluded.updated_at`)
    .run(entityId, name, on ? 1 : 0, at);
  return { ...echo, on, new: false, name: name ?? roomFromHaName(echo.ha_name) };
}

/**
 * The rooms whose Echo Home Assistant reports offline (`unavailable`). Home
 * Assistant still answers a call to one with a success while saying nothing
 * (a call to Amelia's Dot while it was offline, 2026-12-19), so the Burrow
 * refuses it first and says which room. An Echo the Burrow has not read
 * stays callable: only an Echo reported offline is refused.
 */
export function offlineRooms(ha: HomeAssistantClient | undefined, rooms: readonly IntercomRoom[]): IntercomRoom[] {
  if (!ha || ha.getSync().last_success === null) return [];
  return rooms.filter((room) => ha.getState(room.id)?.state === 'unavailable');
}

/** What the wall says when a picked room's Echo is offline. */
export function offlineWords(rooms: readonly IntercomRoom[]): string {
  const names = rooms.map((room) => room.name);
  const list = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${list} ${names.length === 1 ? 'is' : 'are'} offline. Nothing was said.`;
}

const PICTURE = /[\p{Extended_Pictographic}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;
const INVISIBLE = /[\p{Cc}\p{Cf}]/u;

/** The line to say: words only, one short line, spaces folded; refused in words otherwise. */
export function announcement(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('the intercom needs a line of words');
  const line = value.replace(/\s+/g, ' ').trim();
  if (!line) throw badRequest('the intercom needs a line of words');
  if (PICTURE.test(line) || INVISIBLE.test(line)) throw badRequest('the intercom says words only');
  if ([...line].length > HA_ANNOUNCE_MAX) throw badRequest(`the intercom says one short line: ${HA_ANNOUNCE_MAX} letters at most`);
  return line;
}

// ---------------------------------------------------------------- export and restore

export function exportIntercom(db: DB): ExportFile[] {
  const at = setUpAt(db);
  const echos = rows(db).map((row) => ({ entity_id: row.entity_id, name: row.name, on: row.on_wall === 1, updated_at: row.updated_at }));
  if (at === null && !echos.length) return [];
  return [{ path: INTERCOM_EXPORT_PATH, content: JSON.stringify({ set_up_at: at, echos }, null, 2) + '\n' }];
}

export function restoreIntercom(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === INTERCOM_EXPORT_PATH)) return;
  const content = fileText(files, INTERCOM_EXPORT_PATH);
  if (content === undefined) throw new Error(`${INTERCOM_EXPORT_PATH} is not a plain file`);
  let data: unknown;
  try { data = JSON.parse(content); } catch { throw new Error(`${INTERCOM_EXPORT_PATH} is not JSON`); }
  const top = data as Record<string, unknown>;
  if (!top || typeof top !== 'object' || Array.isArray(top) || !exactKeys(top, ['set_up_at', 'echos'])
    || !(top.set_up_at === null || validIso(top.set_up_at)) || !Array.isArray(top.echos)) {
    throw new Error(`${INTERCOM_EXPORT_PATH} is malformed`);
  }
  for (const [i, value] of (top.echos as unknown[]).entries()) {
    const row = value as Record<string, unknown>;
    if (!row || typeof row !== 'object' || Array.isArray(row) || !exactKeys(row, ['entity_id', 'name', 'on', 'updated_at'])
      || typeof row.entity_id !== 'string' || !ECHO_ANNOUNCE.test(row.entity_id)
      || !(row.name === null || (typeof row.name === 'string' && cleanRoomName(row.name) === row.name && row.name !== ''))
      || typeof row.on !== 'boolean' || !validIso(row.updated_at)) {
      throw new Error(`${INTERCOM_EXPORT_PATH} echo ${i} is malformed`);
    }
    db.query('INSERT OR REPLACE INTO map_intercom (entity_id, name, on_wall, updated_at) VALUES (?, ?, ?, ?)')
      .run(row.entity_id, row.name as string | null, row.on ? 1 : 0, row.updated_at as string);
  }
  if (top.set_up_at !== null) db.query('INSERT OR REPLACE INTO map_intercom_setup (id, set_up_at) VALUES (1, ?)').run(top.set_up_at as string);
}

// ---------------------------------------------------------------- the routes

export type IntercomDeps = {
  homeAssistant: () => Promise<HomeAssistantClient | undefined>;
  wallAllowed: (ctx: PanelApiCtx) => boolean;
  panelActor: Actor;
};

/** The parents' routes (Settings › The House › Intercom): read, record what was seen, tick or rename, test, take off. */
export function intercomRoutes(deps: Pick<IntercomDeps, 'homeAssistant'>): Route[] {
  const client = async () => { try { return await deps.homeAssistant(); } catch { return undefined; } };
  return [
    {
      method: 'GET', path: '/intercom', scope: 'map:read', admin: true,
      handler: async (ctx) => intercomPage(ctx.db, await client()),
    },
    {
      method: 'POST', path: '/intercom/seen', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const page = intercomPage(ctx.db, await client());
        const added = recordSeen(ctx.db, page);
        audit(ctx.db, ctx.actor, 'map.intercom.seen', null, { added });
        return { added };
      },
    },
    {
      method: 'PUT', path: '/intercom/:entityId', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<unknown>();
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('expected a JSON object');
        const page = intercomPage(ctx.db, await client());
        if (!page.connected) throw badRequest('The house is not connected.');
        const echo = putEcho(ctx.db, page, ctx.params.entityId ?? '', body as Record<string, unknown>);
        audit(ctx.db, ctx.actor, 'map.intercom.put', echo.entity_id, { on: echo.on, name: echo.name });
        return echo;
      },
    },
    {
      method: 'DELETE', path: '/intercom/:entityId', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const id = ctx.params.entityId ?? '';
        const gone = ctx.db.query('DELETE FROM map_intercom WHERE entity_id = ?').run(id).changes;
        if (!gone) throw notFound('That Echo is not on the intercom.');
        audit(ctx.db, ctx.actor, 'map.intercom.remove', id, {});
        return { ok: true };
      },
    },
    {
      method: 'POST', path: '/intercom/test', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<Record<string, unknown>>();
        const ha = await client();
        const page = intercomPage(ctx.db, ha);
        const echo = page.echos.find((one) => one.entity_id === body?.entity_id && !one.gone);
        if (!ha || !echo) throw notFound('That Echo is not on the intercom.');
        const offline = offlineRooms(ha, [{ id: echo.entity_id, name: echo.name }]);
        if (offline.length) {
          audit(ctx.db, ctx.actor, 'map.intercom.test', echo.entity_id, { ok: false, offline: true });
          return json({ ok: false, reason: 'offline', message: offlineWords(offline) }, { status: 409 });
        }
        let ok = false;
        let words = '';
        try {
          const result = await ha.announce(actorRef(ctx.actor), [echo.entity_id], INTERCOM_TEST_LINE);
          ok = result.ok;
          words = result.ok ? '' : result.message;
        } catch {
          words = 'The house did not answer.';
        }
        audit(ctx.db, ctx.actor, 'map.intercom.test', echo.entity_id, { ok });
        if (!ok) return json({ ok: false, message: words }, { status: 502 });
        return { ok: true, line: INTERCOM_TEST_LINE, name: echo.name };
      },
    },
  ];
}

/** The wall's GET /intercom (the rooms) and POST /intercom (say it); null passes the request on. */
export async function intercomPanelApi(ctx: PanelApiCtx, deps: IntercomDeps): Promise<Response | null> {
  if (ctx.subPath !== '/intercom' || (ctx.method !== 'GET' && ctx.method !== 'POST')) return null;
  if (!deps.wallAllowed(ctx)) throw notFound();
  const ha = await deps.homeAssistant().catch(() => undefined);
  const rooms = intercomRooms(ctx.db, ha);
  if (rooms.length === 0) throw notFound();
  if (ctx.method === 'GET') return json({ rooms, max: HA_ANNOUNCE_MAX });

  const body = await ctx.body<unknown>();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('expected a JSON object');
  const { rooms: asked, message } = body as Record<string, unknown>;
  if (!Array.isArray(asked) || asked.length === 0) throw badRequest('pick a room');
  const known = new Set(rooms.map((room) => room.id));
  const ids = [...new Set(asked)];
  if (ids.some((id) => typeof id !== 'string' || !known.has(id))) throw badRequest('that room is not on the intercom');
  const line = announcement(message);
  const offline = offlineRooms(ha, rooms.filter((room) => ids.includes(room.id)));
  if (offline.length) {
    audit(ctx.db, deps.panelActor, 'map.panel.intercom', (ids as string[]).join(','), { rooms: ids.length, ok: false, offline: offline.length });
    return json({ ok: false, reason: 'offline', message: offlineWords(offline) }, { status: 409 });
  }
  let ok = false;
  let words = 'The house is not connected.';
  if (ha) {
    try {
      const result = await ha.announce('panel', ids as string[], line);
      ok = result.ok;
      words = result.ok ? '' : result.message;
    } catch {
      words = 'The house did not answer.';
    }
  }
  // Which rooms and whether the house took it; never the words.
  audit(ctx.db, deps.panelActor, 'map.panel.intercom', (ids as string[]).join(','), { rooms: ids.length, ok });
  return json(ok ? { ok: true } : { ok: false, message: words }, { status: ok ? 200 : 502 });
}
