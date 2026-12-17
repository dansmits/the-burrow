/**
 * LISTS (approved mockup var/mockup-lists.html v1, Dan 2026-12-16).
 *
 * The family's own lists: a packing list, the hardware store, Christmas gifts.
 * They sit on the kitchen wall's LISTS sheet beside Groceries and the dinner
 * board (both still the grocery module's), and on the phones' Lists page.
 * Shared household content: every list is the whole house's, as the grocery
 * list is. The wall reads and writes them only from its own networks
 * (`BURROW_WALL_NETS`); anywhere else its routes are a 404.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPerson } from '../../actor.ts';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { encodeMarker } from '../../lib/marker.ts';
import { inNets } from '../../lib/nets.ts';
import { completeFolder, exactKeys, fileText, folderEntries, markerRowsByLine, nonBlank, remapUser, validIso } from '../../lib/restore.ts';
import type { BurrowModule, Ctx, ExportFile, PanelApiCtx, RestorePeople, ViewCtx } from '../../module.ts';
import {
  addItem, changeList, checkItem, clearChecked, createList, deleteList, fold, ITEM_MAX, LIST_MARKS, LIST_NAME_MAX,
  listsState, uncheckAll, wallListsState,
} from './store.ts';

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

function personFor(ctx: Ctx): string {
  return ctx.actor.kind === 'user' ? ctx.actor.user.id : agentPerson(ctx.db, ctx.actor, null);
}

async function objectBody(ctx: { body: Ctx['body'] }): Promise<Record<string, unknown>> {
  const body = await ctx.body<unknown>();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('a JSON object is required');
  return body as Record<string, unknown>;
}

function widget(ctx: ViewCtx) {
  const lists = listsState(ctx.db).lists;
  return { lists: lists.length, open: lists.reduce((sum, list) => sum + list.open, 0) };
}

/**
 * The wall's routes, under `/api/panel/m/lists`. Each answers the wall's whole
 * state, so the sheet draws from one read. Writes audit as the panel and name
 * no person.
 */
async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const { method, subPath } = ctx;
  const list = subPath.match(/^\/lists\/([^/]+)(\/items|\/clear|\/uncheck)?$/);
  const item = subPath.match(/^\/items\/([^/]+)\/done$/);
  const known = (method === 'GET' && subPath === '/state')
    || (method === 'POST' && subPath === '/lists')
    || (list && !list[2] && (method === 'PATCH' || method === 'DELETE'))
    || (list && list[2] && method === 'POST')
    || (item && method === 'POST');
  if (!known) return null;
  if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw notFound('no such panel route');
  if (method === 'GET') return json(wallListsState(ctx.db));

  const record = (action: string, target: string, meta: Record<string, unknown> = {}) => audit(ctx.db, PANEL_ACTOR, action, target, meta);
  if (subPath === '/lists') {
    createList(ctx.db, await objectBody(ctx), null, record);
  } else if (item) {
    checkItem(ctx.db, decodeURIComponent(item[1]!), (await objectBody(ctx)).done, record);
  } else if (list) {
    const id = decodeURIComponent(list[1]!);
    if (list[2] === '/items') addItem(ctx.db, id, (await objectBody(ctx)).name, null, record);
    else if (list[2] === '/clear') clearChecked(ctx.db, id, record);
    else if (list[2] === '/uncheck') uncheckAll(ctx.db, id, record);
    else if (method === 'DELETE') deleteList(ctx.db, id, record);
    else changeList(ctx.db, id, await objectBody(ctx), record);
  }
  return json(wallListsState(ctx.db));
}

// ── the durable export ───────────────────────────────────────────────────────

const LISTS_FILE = 'lists/lists.md';

function exportLists(db: DB): ExportFile[] {
  const inline = (value: string) => value.replace(/\s+/g, ' ').trim();
  const lists = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<{ id: string; name: string; mark: string; created_by: string | null; created_at: string; used_at: string }, []>(
      `SELECT l.id, l.name, l.mark, u.name AS created_by, l.created_at, l.used_at
         FROM lists_lists l LEFT JOIN users u ON u.id = l.created_by
        ORDER BY l.created_at, l.id`,
    )
    .all();
  const items = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<{ id: string; list_id: string; name: string; done_at: string | null; added_by: string | null; created_at: string }, []>(
      `SELECT i.id, i.list_id, i.name, i.done_at, u.name AS added_by, i.created_at
         FROM lists_items i LEFT JOIN users u ON u.id = i.added_by
        ORDER BY i.created_at, i.rowid`,
    )
    .all();
  const sections = lists.map((list) => {
    const own = items.filter((row) => row.list_id === list.id);
    const lines = own.length === 0
      ? '_Nothing on it._'
      : own.map((row) => `- [${row.done_at ? 'x' : ' '}] ${inline(row.name)}\n<!-- lists-item:${encodeMarker(row)} -->`).join('\n');
    return `## ${list.mark} ${inline(list.name)}\n\n<!-- lists-list:${encodeMarker(list)} -->\n\n${lines}`;
  });
  const content = '# Lists\n\nThe family\'s own lists, as they were. A checked thing is marked [x].\n\n'
    + (sections.length ? sections.join('\n\n') : '_No lists yet._') + '\n';
  return [{ path: LISTS_FILE, content }];
}

/** The reader of `exportLists`. An export from before Lists has no `lists/` folder and restores none. */
function restoreLists(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const entries = folderEntries(files, 'lists');
  if (entries.length === 0) return;
  completeFolder('lists', entries, ['lists.md']);
  const content = fileText(files, LISTS_FILE)!;
  const lists = markerRowsByLine(content, 'lists-list', (index) => `lists list marker ${index} is malformed`);
  const items = markerRowsByLine(content, 'lists-item', (index) => `lists item marker ${index} is malformed`);
  const marks = LIST_MARKS as readonly string[];
  db.transaction(() => {
    for (const [index, row] of lists.entries()) {
      const bad = `lists list marker ${index} is malformed`;
      if (!exactKeys(row, ['created_at', 'created_by', 'id', 'mark', 'name', 'used_at'])
        || !nonBlank(row.id) || !nonBlank(row.name) || row.name.length > LIST_NAME_MAX
        || typeof row.mark !== 'string' || !marks.includes(row.mark)
        || !validIso(row.created_at) || !validIso(row.used_at)) throw new Error(bad);
      const by = remapUser(people, row.created_by, bad);
      db.query(`INSERT INTO lists_lists (id, name, norm_name, mark, created_by, created_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(row.id, row.name.trim(), fold(row.name), row.mark, by, row.created_at, row.used_at);
    }
    for (const [index, row] of items.entries()) {
      const bad = `lists item marker ${index} is malformed`;
      if (!exactKeys(row, ['added_by', 'created_at', 'done_at', 'id', 'list_id', 'name'])
        || !nonBlank(row.id) || !nonBlank(row.list_id) || !nonBlank(row.name) || row.name.length > ITEM_MAX
        || !validIso(row.created_at) || (row.done_at !== null && !validIso(row.done_at))) throw new Error(bad);
      const by = remapUser(people, row.added_by, bad);
      db.query(`INSERT INTO lists_items (id, list_id, name, norm_name, done_at, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(row.id, row.list_id, row.name.trim(), fold(row.name), row.done_at as string | null, by, row.created_at);
    }
  }).immediate();
}

// ── the phones' routes ───────────────────────────────────────────────────────

export const lists: BurrowModule = {
  id: 'lists',
  title: 'Lists',
  nav: { label: 'Lists', glyph: '📝', href: '/lists', order: 75 },
  migrations: [
    { name: 'lists/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') },
  ],
  routes: [
    { method: 'GET', path: '/state', scope: 'lists:read', handler: (ctx) => listsState(ctx.db) },
    {
      method: 'POST', path: '/lists', scope: 'lists:write',
      handler: async (ctx) => {
        const body = await objectBody(ctx);
        createList(ctx.db, body, personFor(ctx), (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta));
        return listsState(ctx.db);
      },
    },
    {
      method: 'PATCH', path: '/lists/:id', scope: 'lists:write',
      handler: async (ctx) => {
        const body = await objectBody(ctx);
        changeList(ctx.db, ctx.params.id!, body, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta));
        return listsState(ctx.db);
      },
    },
    {
      method: 'DELETE', path: '/lists/:id', scope: 'lists:write',
      handler: (ctx) => {
        deleteList(ctx.db, ctx.params.id!, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta));
        return listsState(ctx.db);
      },
    },
    {
      method: 'POST', path: '/lists/:id/items', scope: 'lists:write',
      handler: async (ctx) => {
        const body = await objectBody(ctx);
        addItem(ctx.db, ctx.params.id!, body.name, personFor(ctx), (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta));
        return listsState(ctx.db);
      },
    },
    {
      method: 'POST', path: '/lists/:id/clear', scope: 'lists:write',
      handler: (ctx) => {
        clearChecked(ctx.db, ctx.params.id!, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta));
        return listsState(ctx.db);
      },
    },
    {
      method: 'POST', path: '/lists/:id/uncheck', scope: 'lists:write',
      handler: (ctx) => {
        uncheckAll(ctx.db, ctx.params.id!, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta));
        return listsState(ctx.db);
      },
    },
    {
      method: 'POST', path: '/items/:id/done', scope: 'lists:write',
      handler: async (ctx) => {
        const body = await objectBody(ctx);
        checkItem(ctx.db, ctx.params.id!, body.done, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta));
        return listsState(ctx.db);
      },
    },
  ],
  widget,
  panelApi,
  exportContent: exportLists,
  restore: restoreLists,
};
