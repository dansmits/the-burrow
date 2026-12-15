/**
 * THE HOUSE dashboard (approved mockup var/mockup-house.html, 2026-12-14): the
 * wall's door to Home Assistant, in place of the Map's floor plan on the wall.
 *
 * A parent picks which Home Assistant entities the wall shows, each in one
 * section (Wall settings → The House; `HOUSE_SECTIONS`), and may name each in
 * the family's own words. The table `map_house` holds only that choice; every
 * state is read live from Home Assistant and never written to SQLite.
 *
 * What a row can do follows from its entity's domain and the section it is in
 * (`houseRole`): a camera shows its picture, a thermostat steps and changes
 * mode, a light or switch turns on and off, a garage door opens and closes, a
 * lock locks, a door sensor and an alarm report, a scene or script runs, a
 * sprinkler station runs for ten minutes. The wall's commands are only those a
 * role allows, from an address in BURROW_WALL_NETS, each audited.
 */
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { HA_HVAC_MODES, type HACommandResult, type HAState, type HomeAssistantClient } from '../../ha.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys, fileText, jsonArray, validIso } from '../../lib/restore.ts';
import type { ExportFile, PanelApiCtx, Route } from '../../module.ts';

export const READY: boolean = true;

/** The dashboard's sections, in the order its tabs and rows are drawn. */
export const HOUSE_SECTIONS = ['camera', 'climate', 'lights', 'outside', 'doors', 'safety', 'car', 'yard', 'scenes', 'home'] as const;
export type HouseSection = (typeof HOUSE_SECTIONS)[number];
export const isHouseSection = (value: unknown): value is HouseSection => (HOUSE_SECTIONS as readonly unknown[]).includes(value);

export const HOUSE_EXPORT_PATH = 'map/house.json';
/** A sprinkler station's run from the wall: ten minutes. */
export const HOUSE_SPRINKLER_SECONDS = 600;
const LABEL_MAX = 60;
const ENTITY = /^[a-z_]+\.[a-z0-9_]+$/;

export const HOUSE_MIGRATION = {
  name: 'map/014_house.sql',
  sql: `CREATE TABLE IF NOT EXISTS map_house (
  entity_id  TEXT PRIMARY KEY,
  section    TEXT NOT NULL CHECK (section IN ('camera','climate','lights','outside','doors','safety','car','yard','scenes','home')),
  label      TEXT NOT NULL,
  sort       INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);`,
};

export type HouseRow = { entity_id: string; section: HouseSection; label: string; sort: number; updated_at: string };

/** What a row does on the wall. */
export type HouseRole =
  | 'camera' | 'thermostat' | 'toggle' | 'garage' | 'lock' | 'contact' | 'alarm' | 'reading'
  | 'run' | 'press' | 'sprinkler' | 'person' | 'siren';

const domainOf = (entityId: string) => entityId.slice(0, entityId.indexOf('.'));

/** A row's role, from its entity's domain and the section a parent put it in; null for one the wall cannot show. */
export function houseRole(entityId: string, section: HouseSection, state?: HAState): HouseRole | null {
  const domain = domainOf(entityId);
  const cls = typeof state?.attributes.device_class === 'string' ? state.attributes.device_class : '';
  switch (domain) {
    case 'camera': return 'camera';
    case 'climate': return section === 'car' ? 'toggle' : 'thermostat';
    case 'light': case 'input_boolean': case 'fan': return 'toggle';
    case 'switch': return section === 'yard' && cls === 'station' ? 'sprinkler' : 'toggle';
    case 'cover': return section === 'car' ? 'reading' : 'garage';
    case 'lock': return 'lock';
    case 'binary_sensor': return section === 'safety' ? 'alarm' : section === 'doors' ? 'contact' : 'reading';
    case 'sensor': return 'reading';
    case 'scene': case 'script': return 'run';
    case 'button': return 'press';
    case 'person': return 'person';
    case 'siren': return 'siren';
    default: return null;
  }
}

/** One row as the wall draws it: its words, its role and what Home Assistant says now. */
export type HouseItem = {
  id: string;
  section: HouseSection;
  label: string;
  role: HouseRole;
  /** Home Assistant's state word, or 'unavailable' when it has none. */
  state: string;
  /** For a role with an on and an off (a light, a door, a lock, an alarm, a sprinkler running, someone home). */
  on: boolean | null;
  /** A reading in words with its unit ("96 %", "245.7 mi"). */
  reading?: string;
  thermostat?: { current: number | null; target: number | null; unit: string; mode: string; modes: string[]; action: string | null; min: number; max: number; step: number };
};

export type HouseView = { connected: boolean; fresh: boolean; items: HouseItem[] };

const numberOr = (value: unknown, fallback: number | null) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/** Whether a row with an on and an off is on now, in the family's sense of on. */
function isOn(role: HouseRole, entityId: string, state: string, sprinklerRunning: boolean): boolean | null {
  switch (role) {
    case 'toggle': return domainOf(entityId) === 'climate' ? state !== 'off' && state !== 'unavailable' : state === 'on';
    case 'garage': return state === 'open' || state === 'opening';
    case 'lock': return state === 'locked';
    case 'contact': case 'alarm': return state === 'on';
    case 'sprinkler': return sprinklerRunning;
    case 'person': return state === 'home';
    case 'siren': return state === 'on';
    default: return null;
  }
}

/** The wall's view of one row: the row's own words and role, and the house's state for it. */
export function houseItem(row: HouseRow, state: HAState | undefined, states: (id: string) => HAState | undefined): HouseItem | null {
  const role = houseRole(row.entity_id, row.section, state);
  if (!role) return null;
  const word = state?.state ?? 'unavailable';
  const running = role === 'sprinkler' ? states(row.entity_id.replace(/^switch\./, 'binary_sensor.').replace(/_station_enabled$/, '_station_running'))?.state === 'on' : false;
  const item: HouseItem = { id: row.entity_id, section: row.section, label: row.label, role, state: word, on: isOn(role, row.entity_id, word, running) };
  if (role === 'reading' && state && !['unknown', 'unavailable'].includes(word)) {
    const unit = typeof state.attributes.unit_of_measurement === 'string' ? state.attributes.unit_of_measurement : '';
    const value = Number(word);
    const shown = Number.isFinite(value) && word.trim() !== '' ? String(Math.round(value * 10) / 10) : word.replace(/_/g, ' ');
    item.reading = unit ? `${shown} ${unit}`.replace(/ %$/, '%') : shown;
  }
  if (role === 'thermostat' && state) {
    const a = state.attributes;
    const modes = Array.isArray(a.hvac_modes) ? a.hvac_modes.filter((m): m is string => (HA_HVAC_MODES as readonly unknown[]).includes(m)) : [];
    item.thermostat = {
      current: numberOr(a.current_temperature, null),
      target: numberOr(a.temperature, null),
      unit: typeof a.temperature_unit === 'string' ? a.temperature_unit : '°',
      mode: word,
      modes,
      action: typeof a.hvac_action === 'string' ? a.hvac_action : null,
      min: numberOr(a.min_temp, 45)!,
      max: numberOr(a.max_temp, 90)!,
      step: numberOr(a.target_temp_step, 1)!,
    };
  }
  return item;
}

export function houseRows(db: DB): HouseRow[] {
  return db.query<HouseRow, []>('SELECT entity_id, section, label, sort, updated_at FROM map_house ORDER BY sort, label').all();
}

/** The wall's read: every chosen row, in section order, with the house's state now. */
export function houseView(db: DB, client: HomeAssistantClient | undefined, rows: HouseRow[] = houseRows(db)): HouseView {
  const states = (id: string) => client?.getState(id);
  const items = rows
    .toSorted((a, b) => HOUSE_SECTIONS.indexOf(a.section) - HOUSE_SECTIONS.indexOf(b.section) || a.sort - b.sort || a.label.localeCompare(b.label))
    .map((row) => houseItem(row, states(row.entity_id), states))
    .filter((item): item is HouseItem => item !== null);
  return { connected: Boolean(client), fresh: Boolean(client?.getSync().fresh), items };
}

// ---------------------------------------------------------------- what the wall may ask

export type HouseAction = 'on' | 'off' | 'temperature' | 'mode' | 'open' | 'close' | 'lock' | 'unlock' | 'run' | 'stop' | 'press';

/** Which actions each role takes. Cameras, readings, door sensors, alarms and people take none. */
export const HOUSE_ACTIONS: Readonly<Record<HouseRole, readonly HouseAction[]>> = {
  camera: [], reading: [], contact: [], alarm: [], person: [],
  toggle: ['on', 'off'],
  thermostat: ['temperature', 'mode'],
  garage: ['open', 'close'],
  lock: ['lock', 'unlock'],
  run: ['run'],
  press: ['press'],
  sprinkler: ['run', 'stop'],
  siren: ['on', 'off'],
};

/** The one Home Assistant call an allowed action makes, or a reason it is refused. */
export function houseCall(item: HouseItem, action: unknown, value: unknown):
  | { kind: 'service'; domain: string; service: string; data?: Record<string, unknown>; momentary: boolean; desired?: 'on' | 'off' }
  | { kind: 'sprinkler'; seconds: number | null }
  | { kind: 'refused'; message: string } {
  if (typeof action !== 'string' || !(HOUSE_ACTIONS[item.role] as readonly string[]).includes(action)) return { kind: 'refused', message: 'That control is not on this device.' };
  const domain = domainOf(item.id);
  switch (item.role) {
    case 'toggle':
      if (domain === 'climate') {
        const modes = item.thermostat?.modes ?? [];
        const on = ['heat_cool', 'auto', 'heat', 'cool'].find((mode) => modes.length === 0 || modes.includes(mode)) ?? 'heat_cool';
        return { kind: 'service', domain, service: 'set_hvac_mode', data: { hvac_mode: action === 'on' ? on : 'off' }, momentary: false };
      }
      return { kind: 'service', domain, service: action === 'on' ? 'turn_on' : 'turn_off', momentary: false, desired: action as 'on' | 'off' };
    case 'siren':
      return { kind: 'service', domain, service: action === 'on' ? 'turn_on' : 'turn_off', momentary: false };
    case 'thermostat': {
      const t = item.thermostat;
      if (!t) return { kind: 'refused', message: 'The thermostat has not answered yet.' };
      if (action === 'mode') {
        if (typeof value !== 'string' || !t.modes.includes(value)) return { kind: 'refused', message: 'That mode is not on this thermostat.' };
        return { kind: 'service', domain, service: 'set_hvac_mode', data: { hvac_mode: value }, momentary: false };
      }
      if (typeof value !== 'number' || !Number.isFinite(value) || value < t.min || value > t.max) return { kind: 'refused', message: `Pick a temperature from ${t.min} to ${t.max}.` };
      return { kind: 'service', domain, service: 'set_temperature', data: { temperature: value }, momentary: false };
    }
    case 'garage': return { kind: 'service', domain, service: action === 'open' ? 'open_cover' : 'close_cover', momentary: true };
    case 'lock': return { kind: 'service', domain, service: action as 'lock' | 'unlock', momentary: false };
    case 'run': return { kind: 'service', domain, service: 'turn_on', momentary: true };
    case 'press': return { kind: 'service', domain, service: 'press', momentary: true };
    case 'sprinkler': return { kind: 'sprinkler', seconds: action === 'run' ? HOUSE_SPRINKLER_SECONDS : null };
    default: return { kind: 'refused', message: 'That control is not on this device.' };
  }
}

// ---------------------------------------------------------------- what a parent picks from

/** Words Home Assistant integrations add to names that mean nothing to the family. */
const NAME_NOISE = /\b(fluent|clear|live view|contact sensor|intrusion|station enabled|opensprinkler|alarm status|motion detection)\b/gi;

/** A row's first name: Home Assistant's own, without the integrations' noise, or the entity's words. */
export function houseLabel(state: HAState): string {
  const friendly = typeof state.attributes.friendly_name === 'string' ? state.attributes.friendly_name : '';
  const cleaned = friendly.replace(NAME_NOISE, ' ').replace(/\s+/g, ' ').trim();
  const words = state.entity_id.slice(state.entity_id.indexOf('.') + 1)
    .replace(/_(contact_sensor_intrusion|alarm_status|station_enabled|fluent|live_view)$/, '').replace(/_/g, ' ');
  const pick = cleaned.length >= 3 ? cleaned : words;
  return (pick.charAt(0).toUpperCase() + pick.slice(1)).slice(0, LABEL_MAX);
}

const SWITCH_NOISE = /record|ftp|email|push|notif|_led|motion_detection|infrared|privacy|siren_on_event|ringtone|do_not_disturb|auto|learn|guard|sound|indicator|opensprinkler|crossfade|loudness|surround|subwoofer|touch|overlay/;
const OUTSIDE = /flood|yard|porch|garage|back|front|outdoor|patio|driveway|deck/i;

/** The car's entity prefix(es): any that names a charge port or a battery range. */
function carPrefixes(states: readonly HAState[]): string[] {
  const out = new Set<string>();
  for (const s of states) {
    const m = /^(?:cover|sensor)\.([a-z0-9]+_)(?:charge_port_door|battery_range)$/.exec(s.entity_id);
    if (m) out.add(m[1]!);
  }
  return [...out];
}

/**
 * The section Home Assistant's entity most likely belongs in, for "Suggest from Home Assistant", or null for
 * one the wall should leave out by default. A parent can still add any supported entity by hand.
 */
export function suggestSection(state: HAState, cars: readonly string[] = []): HouseSection | null {
  const id = state.entity_id;
  const domain = domainOf(id);
  const name = id.slice(domain.length + 1);
  const cls = typeof state.attributes.device_class === 'string' ? state.attributes.device_class : '';
  const car = cars.some((prefix) => name.startsWith(prefix));
  if (car) {
    if (/^(lock\.[a-z0-9]+_lock|climate\.|sensor\.[a-z0-9]+_(battery_level|battery_range|inside_temperature)|switch\.[a-z0-9]+_(sentry_mode|defrost))$/.test(id)
      || id.startsWith('climate.')) return 'car';
    return null;
  }
  switch (domain) {
    case 'camera': return 'camera';
    case 'climate': return 'climate';
    case 'light': return /status_led/.test(name) ? null : OUTSIDE.test(name) || OUTSIDE.test(String(state.attributes.friendly_name ?? '')) ? 'outside' : 'lights';
    case 'switch':
      if (cls === 'station') return /master_valve/.test(name) ? null : 'yard';
      return SWITCH_NOISE.test(name) ? null : 'lights';
    case 'cover': return cls === 'garage' ? 'doors' : null;
    case 'lock': return 'doors';
    case 'binary_sensor':
      if (/_alarm_status$/.test(name) && ['smoke', 'carbon_monoxide', 'gas', 'moisture'].includes(cls)) return 'safety';
      if (['door', 'window', 'garage_door', 'opening'].includes(cls) || /contact_sensor_intrusion$/.test(name)) return 'doors';
      return null;
    case 'person': return 'home';
    case 'input_boolean': return /away/.test(name) ? 'home' : null;
    case 'scene': return 'scenes';
    case 'sensor': return /^opensprinkler_water_level$/.test(name) ? 'yard' : null;
    // A camera's siren, sounded only by a hold from that camera opened full screen.
    case 'siren': return 'camera';
    default: return null;
  }
}

/** Every entity a parent could put on the wall, with its first name and suggested section. */
export function houseCandidates(states: readonly HAState[]): { entity_id: string; label: string; suggested: HouseSection | null }[] {
  const cars = carPrefixes(states);
  return states
    .filter((s) => ENTITY.test(s.entity_id) && houseRole(s.entity_id, 'lights', s) !== null && s.state !== 'unavailable')
    .map((s) => ({ entity_id: s.entity_id, label: houseLabel(s), suggested: suggestSection(s, cars) }))
    .sort((a, b) => a.entity_id.localeCompare(b.entity_id));
}

// ---------------------------------------------------------------- writes

function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('label is required');
  const label = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!label || label.length > LABEL_MAX) throw badRequest(`label must be 1 to ${LABEL_MAX} characters`);
  return label;
}

export function putHouseRow(db: DB, entityId: string, section: unknown, label: unknown, at = now()): HouseRow {
  if (!ENTITY.test(entityId)) throw badRequest('entity_id is not a Home Assistant entity');
  if (!isHouseSection(section)) throw badRequest('section is not one of the House sections');
  if (houseRole(entityId, section) === null) throw badRequest('The wall cannot show that kind of entity.');
  const name = cleanLabel(label);
  const sort = db.query<{ n: number }, [string, string]>('SELECT COALESCE((SELECT sort FROM map_house WHERE entity_id = ?), (SELECT COALESCE(MAX(sort), 0) + 1 FROM map_house WHERE section = ?)) AS n').get(entityId, section)!.n;
  db.query('INSERT INTO map_house (entity_id, section, label, sort, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(entity_id) DO UPDATE SET section = excluded.section, label = excluded.label, updated_at = excluded.updated_at')
    .run(entityId, section, name, sort, at);
  return db.query<HouseRow, [string]>('SELECT entity_id, section, label, sort, updated_at FROM map_house WHERE entity_id = ?').get(entityId)!;
}

/** Add every suggested entity not yet on the wall; nothing already chosen is changed. */
export function suggestHouse(db: DB, states: readonly HAState[]): number {
  const have = new Set(houseRows(db).map((row) => row.entity_id));
  let added = 0;
  db.transaction(() => {
    for (const c of houseCandidates(states)) {
      if (!c.suggested || have.has(c.entity_id)) continue;
      putHouseRow(db, c.entity_id, c.suggested, c.label);
      added++;
    }
  })();
  return added;
}

// ---------------------------------------------------------------- export and restore

export function exportHouse(db: DB): ExportFile[] {
  const rows = houseRows(db);
  if (!rows.length) return [];
  return [{ path: HOUSE_EXPORT_PATH, content: JSON.stringify(rows, null, 2) + '\n' }];
}

export function restoreHouse(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === HOUSE_EXPORT_PATH)) return;
  const content = fileText(files, HOUSE_EXPORT_PATH);
  if (content === undefined) throw new Error(`${HOUSE_EXPORT_PATH} is not a plain file`);
  const rows = jsonArray(content, HOUSE_EXPORT_PATH);
  for (const [i, value] of rows.entries()) {
    const row = value as Record<string, unknown>;
    if (!row || typeof row !== 'object' || !exactKeys(row, ['entity_id', 'section', 'label', 'sort', 'updated_at'])
      || typeof row.entity_id !== 'string' || !ENTITY.test(row.entity_id) || !isHouseSection(row.section)
      || typeof row.label !== 'string' || !Number.isInteger(row.sort) || typeof row.updated_at !== 'string' || !validIso(row.updated_at)) {
      throw new Error(`${HOUSE_EXPORT_PATH} row ${i} is malformed`);
    }
    db.query('INSERT OR REPLACE INTO map_house (entity_id, section, label, sort, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(row.entity_id, row.section, cleanLabel(row.label), row.sort as number, row.updated_at);
  }
}

// ---------------------------------------------------------------- the routes

export type HouseDeps = {
  homeAssistant: () => Promise<HomeAssistantClient | undefined>;
  /** The rows the wall shows: the table, or the demo house's in-memory rows in zero-key demo mode. */
  wallAllowed: (ctx: PanelApiCtx) => boolean;
  panelActor: Actor;
};

/** The parents' routes: read the choice and the candidates, add or change a row, take one away, take the suggestions. */
export function houseRoutes(deps: Pick<HouseDeps, 'homeAssistant'>): Route[] {
  const client = async () => { try { return await deps.homeAssistant(); } catch { return undefined; } };
  return [
    {
      method: 'GET', path: '/house/items', scope: 'map:read', admin: true,
      handler: async (ctx) => {
        const ha = await client();
        return { sections: HOUSE_SECTIONS, items: houseRows(ctx.db), candidates: ha ? houseCandidates(ha.getStates()) : [], connected: Boolean(ha) };
      },
    },
    {
      method: 'PUT', path: '/house/items/:entityId', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<Record<string, unknown>>();
        const row = putHouseRow(ctx.db, ctx.params.entityId ?? '', body?.section, body?.label);
        audit(ctx.db, ctx.actor, 'map.house.put', row.entity_id, { section: row.section, label: row.label });
        return row;
      },
    },
    {
      method: 'DELETE', path: '/house/items/:entityId', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const id = ctx.params.entityId ?? '';
        const gone = ctx.db.query('DELETE FROM map_house WHERE entity_id = ?').run(id).changes;
        if (!gone) throw notFound('That device is not on the wall.');
        audit(ctx.db, ctx.actor, 'map.house.remove', id, {});
        return { ok: true };
      },
    },
    {
      method: 'POST', path: '/house/suggest', scope: 'map:write', admin: true,
      handler: async (ctx) => {
        const ha = await client();
        if (!ha) throw badRequest('The house is not connected.');
        const added = suggestHouse(ctx.db, ha.getStates());
        audit(ctx.db, ctx.actor, 'map.house.suggest', null, { added });
        return { added, items: houseRows(ctx.db) };
      },
    },
  ];
}

/** The wall's routes: the read, a camera's picture, and one command. Only from the wall's own addresses. */
export async function housePanelApi(ctx: PanelApiCtx, deps: HouseDeps): Promise<Response | null> {
  if (!ctx.subPath.startsWith('/house')) return null;
  if (!deps.wallAllowed(ctx)) throw notFound();
  const ha = await deps.homeAssistant().catch(() => undefined);
  const rows = houseRows(ctx.db);

  if (ctx.method === 'GET' && ctx.subPath === '/house') return json(houseView(ctx.db, ha, rows));

  // A camera's still (the tiles) or its live picture (one camera opened), only for a camera a parent put on the wall.
  const camera = /^\/house\/(camera|live)\/([a-z0-9_.]+)$/.exec(ctx.subPath);
  if (ctx.method === 'GET' && camera) {
    const row = rows.find((r) => r.entity_id === camera[2] && domainOf(r.entity_id) === 'camera');
    if (!row || !ha) throw notFound('no such camera');
    try {
      const picture = camera[1] === 'live' ? await ha.stream(row.entity_id) : await ha.snapshot(row.entity_id);
      const type = picture.headers.get('content-type') ?? 'image/jpeg';
      return new Response(picture.body, { status: 200, headers: { 'content-type': type, 'cache-control': 'no-store' } });
    } catch {
      throw notFound('The camera did not answer.');
    }
  }

  if (ctx.method === 'POST' && ctx.subPath === '/house/act') {
    const body = await ctx.body<Record<string, unknown>>();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('expected a JSON object');
    const row = rows.find((r) => r.entity_id === body.entity_id);
    if (!row) throw notFound('That device is not on the wall.');
    if (!ha) throw badRequest('The house is not connected.');
    const item = houseItem(row, ha.getState(row.entity_id), (id) => ha.getState(id));
    if (!item) throw notFound('That device is not on the wall.');
    const call = houseCall(item, body.action, body.value);
    if (call.kind === 'refused') throw badRequest(call.message);
    let result: HACommandResult | { ok: false; message: string };
    try {
      result = call.kind === 'sprinkler'
        ? await ha.sprinkler('panel', row.entity_id, call.seconds)
        : await ha.callService('panel', row.entity_id, call.domain, call.service, { data: call.data, momentary: call.momentary, desiredState: call.desired });
    } catch {
      result = { ok: false, message: 'The house did not answer.' };
    }
    audit(ctx.db, deps.panelActor, 'map.panel.house', row.entity_id, { action: body.action, value: typeof body.value === 'number' || typeof body.value === 'string' ? body.value : null, ok: result.ok });
    const after = houseItem(row, ha.getState(row.entity_id), (id) => ha.getState(id));
    return json(result.ok ? { ok: true, item: after } : { ok: false, message: result.message, item: after });
  }

  return null;
}
