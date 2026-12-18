/**
 * ALEXA LISTS (Dan, 2026-12-17): the house's Alexa lists on the kitchen wall,
 * kept the same both ways. "Alexa, add milk to the grocery list" puts milk on
 * the wall's Groceries; "…to the beach list" puts it on the Beach list in the
 * LISTS sheet; checking either off, here or in the Alexa app, checks off both.
 *
 * Home Assistant's Alexa Devices integration gives each Alexa list a `todo.*`
 * entity, and the Burrow already holds the house's key (BURROW_HASS_TOKEN), so
 * nothing is set up beyond it: the sync runs on its own, and a parent can turn
 * it off or pick which Alexa list is the Groceries in Settings › The House ›
 * Alexa lists. With no Home Assistant (the demo), it does nothing at all.
 *
 * The rules live in `sync.ts`. This file is the module: its tables, the
 * settings routes, the export (only the parent's settings: the links rebuild
 * by name), and the background loop, which syncs a list when Home Assistant
 * says it changed, when its Burrow side changed, or a minute after the last
 * time, since a rename in Alexa changes no count Home Assistant reports.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { sharedHomeAssistant, type HATodoList, type HomeAssistantClient } from '../../ha.ts';
import { badRequest } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys, fileText, validIso } from '../../lib/restore.ts';
import type { BurrowModule, ExportFile, ViewCtx } from '../../module.ts';
import { registerListOwners } from '../lists/store.ts';
import { alexaOwnedLists, readSettings, syncAll, type SyncReport, type TodoPort } from './sync.ts';

/** Home Assistant's integration for Echos and their lists. */
export const ALEXA_PLATFORM = 'alexa_devices';
const SETTINGS_PATH = 'alexa/settings.json';
/** How often the loop looks, how long a list may go unread, and how long the list of lists is kept. */
const TICK_MS = 3_000;
const SWEEP_MS = 60_000;
const LISTS_FRESH_MS = 60_000;

registerListOwners(alexaOwnedLists);

/** The house client as the sync needs it, with the list of lists read at most once a minute. */
export function housePort(client: HomeAssistantClient, clock: () => number = Date.now): TodoPort {
  let lists: { at: number; value: HATodoList[] } | undefined;
  return {
    async lists() {
      if (!lists || clock() - lists.at > LISTS_FRESH_MS) lists = { at: clock(), value: await client.todoLists(ALEXA_PLATFORM) };
      return lists.value;
    },
    items: (entityId) => client.todoListItems(entityId),
    change: (entityId, change) => client.todoChange(entityId, change),
  };
}

// ── the background loop ───────────────────────────────────────────────────────

let lastReport: SyncReport | null = null;
/** When the lists last matched with no failure, and whether the loop last found a Home Assistant at all. */
let lastGood: string | null = null;
let houseFound: boolean | null = null;
/** Bumped when a parent changes the settings, so the loop looks at every list again at once. */
let settingsGeneration = 0;

/** What one Burrow list holds now, cheaply: when it differs from the last sync's, the list is due. */
function fingerprint(db: DB, burrow: 'groceries' | string): string {
  const row = burrow === 'groceries'
    ? db.query<{ f: string | null }, []>(
      "SELECT group_concat(id || ':' || name, '|') AS f FROM (SELECT id, name FROM grocery_items WHERE state = 'active' ORDER BY id)",
    ).get()
    : db.query<{ f: string | null }, [string]>(
      "SELECT group_concat(id || ':' || name || ':' || COALESCE(done_at, ''), '|') AS f FROM (SELECT * FROM lists_items WHERE list_id = ? ORDER BY id)",
    ).get(burrow);
  return row?.f ?? '';
}

/**
 * Starts the loop: every few seconds, the lists whose Alexa side Home Assistant
 * reports changed, whose Burrow side changed, or that have gone a minute unread
 * are synced. One sweep at a time; a failure waits for the next tick.
 */
export function startAlexaLists(db: DB, house: () => Promise<HomeAssistantClient | undefined> = () => sharedHomeAssistant()): () => void {
  const seen = new Map<string, { stamp: string | undefined; print: string; at: number }>();
  let port: TodoPort | undefined;
  let portClient: HomeAssistantClient | undefined;
  let running = false;
  let generation = settingsGeneration;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      let client: HomeAssistantClient | undefined;
      try { client = await house(); } catch { client = undefined; }
      houseFound = !!client;
      if (!client) return;
      if (client !== portClient) { port = housePort(client); portClient = client; seen.clear(); }
      if (generation !== settingsGeneration) { generation = settingsGeneration; seen.clear(); }
      const at = Date.now();
      const stamp = (entityId: string) => client.getState(entityId)?.last_updated;
      lastReport = await syncAll(db, port!, at, {
        due: (entityId, burrow) => {
          const last = seen.get(entityId);
          return !last || last.stamp !== stamp(entityId) || last.print !== fingerprint(db, burrow) || at - last.at > SWEEP_MS;
        },
        synced: (entityId, burrow) => seen.set(entityId, { stamp: stamp(entityId), print: fingerprint(db, burrow), at }),
      });
      if (!lastReport.error) lastGood = lastReport.at;
    } catch (error) {
      lastReport = { at: new Date().toISOString(), lists: lastReport?.lists ?? [], error: error instanceof Error ? error.message : String(error) };
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, TICK_MS);
  void tick();
  return () => clearInterval(timer);
}

// ── the settings page ─────────────────────────────────────────────────────────

export type AlexaListsPage = {
  /** The Burrow has a Home Assistant to ask (false in the demo), and has asked it at least once. */
  connected: boolean;
  checked: boolean;
  enabled: boolean;
  /** 'auto' (the list called Grocery), 'none', or the Alexa list a parent picked. */
  grocery: string;
  lists: { entity_id: string; name: string; burrow: 'groceries' | string | null; burrow_name: string | null; open: number }[];
  /** When every list last matched without a failure. */
  last_sync: string | null;
  error: string | null;
};

function page(db: DB): AlexaListsPage {
  const settings = readSettings(db);
  const report = lastReport;
  const lists = (report?.lists ?? []).map((list) => {
    if (list.burrow === 'groceries') {
      const open = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM grocery_items WHERE state = 'active'").get()!.n;
      return { ...list, burrow_name: 'Groceries', open };
    }
    if (!list.burrow) return { ...list, burrow_name: null, open: 0 };
    const row = db.query<{ name: string; open: number }, [string]>(
      'SELECT name, (SELECT COUNT(*) FROM lists_items i WHERE i.list_id = l.id AND i.done_at IS NULL) AS open FROM lists_lists l WHERE id = ?',
    ).get(list.burrow);
    return { ...list, burrow_name: row?.name ?? null, open: row?.open ?? 0 };
  });
  return {
    connected: houseFound !== false, checked: houseFound === false || !!report, enabled: settings.enabled, grocery: settings.grocery, lists,
    last_sync: lastGood, error: report?.error ?? null,
  };
}

function saveSettings(db: DB, enabled: boolean, grocery: string): void {
  db.query(`INSERT INTO alexa_settings (id, enabled, grocery_entity, updated_at) VALUES (1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, grocery_entity = excluded.grocery_entity, updated_at = excluded.updated_at`)
    .run(enabled ? 1 : 0, grocery === 'auto' ? null : grocery, now());
}

const GROCERY_PICK = /^(auto|none|todo\.[a-z0-9_]+)$/;

// ── export and restore ────────────────────────────────────────────────────────

function exportAlexa(db: DB): ExportFile[] {
  const row = db.query<{ enabled: number; grocery_entity: string | null; updated_at: string }, []>(
    'SELECT enabled, grocery_entity, updated_at FROM alexa_settings WHERE id = 1',
  ).get();
  if (!row) return [];
  const content = { enabled: row.enabled === 1, grocery: row.grocery_entity ?? 'auto', updated_at: row.updated_at };
  return [{ path: SETTINGS_PATH, content: JSON.stringify(content, null, 2) + '\n' }];
}

function restoreAlexa(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === SETTINGS_PATH)) return;
  const content = fileText(files, SETTINGS_PATH);
  if (content === undefined) throw new Error(`${SETTINGS_PATH} is not a plain file`);
  let data: unknown;
  try { data = JSON.parse(content); } catch { throw new Error(`${SETTINGS_PATH} is not JSON`); }
  const row = data as Record<string, unknown>;
  if (!row || typeof row !== 'object' || Array.isArray(row) || !exactKeys(row, ['enabled', 'grocery', 'updated_at'])
    || typeof row.enabled !== 'boolean' || typeof row.grocery !== 'string' || !GROCERY_PICK.test(row.grocery) || !validIso(row.updated_at)) {
    throw new Error(`${SETTINGS_PATH} is malformed`);
  }
  db.query('INSERT OR REPLACE INTO alexa_settings (id, enabled, grocery_entity, updated_at) VALUES (1, ?, ?, ?)')
    .run(row.enabled ? 1 : 0, row.grocery === 'auto' ? null : row.grocery, row.updated_at as string);
}

// ── the module ────────────────────────────────────────────────────────────────

export const alexa: BurrowModule = {
  id: 'alexa',
  title: 'Alexa lists',
  migrations: [{ name: 'alexa/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') }],
  routes: [
    { method: 'GET', path: '/settings', scope: 'alexa:read', admin: true, handler: (ctx) => page(ctx.db) },
    {
      method: 'PUT', path: '/settings', scope: 'alexa:write', admin: true,
      handler: async (ctx) => {
        const body = await ctx.body<unknown>();
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('a JSON object is required');
        const { enabled, grocery } = body as Record<string, unknown>;
        if (enabled !== undefined && typeof enabled !== 'boolean') throw badRequest('enabled must be true or false');
        if (grocery !== undefined && (typeof grocery !== 'string' || !GROCERY_PICK.test(grocery))) throw badRequest('that is not an Alexa list');
        if (enabled === undefined && grocery === undefined) throw badRequest('nothing to change');
        const current = readSettings(ctx.db);
        ctx.db.transaction(() => {
          saveSettings(ctx.db, enabled ?? current.enabled, (grocery as string | undefined) ?? current.grocery);
          audit(ctx.db, ctx.actor, 'alexa.settings', 'alexa', { enabled: enabled ?? current.enabled, grocery: grocery ?? current.grocery });
        }).immediate();
        settingsGeneration += 1;
        return page(ctx.db);
      },
    },
  ],
  widget: (_ctx: ViewCtx) => ({ quiet: true }),
  exportContent: exportAlexa,
  restore: restoreAlexa,
  start: (db) => { startAlexaLists(db); },
};
