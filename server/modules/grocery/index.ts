import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPerson } from '../../actor.ts';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { maskGuest, guestVisible } from '../../lib/guests.ts';
import { inNets } from '../../lib/nets.ts';
import { isDemoMode } from '../../demo/index.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { encodeMarker } from '../../lib/marker.ts';
import { refusePatHouseToken } from '../../lib/pat.ts';
import { completeFolder, exactKeys, fileText, folderEntries, markerRowsByLine, nonBlank, nonBlankTextOrNull, nullable, remapUser, validIso } from '../../lib/restore.ts';
import type {
  BurrowModule,
  Ctx,
  ExportFile,
  PanelApiCtx,
  RestorePeople,
  ViewCtx,
} from '../../module.ts';
import { addWallItem, norm } from './wall-item.ts';
import { DINNER_FILE, dinnerPanelApi, dinnerToday, dinnersAhead, dishNeeds, dinnerRoutes, exportDinners, insertDinners, insertDishNeeds, panelDinner, readDinners, readDishNeeds } from './dinner.ts';

const PANEL_ACTOR = {
  kind: 'agent',
  id: 'panel',
  name: 'Kitchen panel',
  scopes: [],
} as const satisfies Actor;

type GroceryPanelItem = {
  id: string;
  name: string;
  qty_note: string | null;
  /** The planned dinner that needs it ("tonight", "Wed"), when the dinner board put it here; the wall's LISTS sheet edges it. */
  for?: string;
};

export { norm };

/** Shared parent/member intake. The caller's audit participates in the same transaction. */
export function addGroceryItem(db: DB, userId: string, input: { name: unknown; qty_note?: unknown },
  recordAudit: (action: string, id: string, meta: { user: string }) => void) {
  const name = itemName(input.name), normName = norm(name), note = qtyNote(input.qty_note), createdAt = now();
  return db.transaction(() => {
    const existing = db.query<{ id: string }, [string]>(
      `SELECT id FROM grocery_items WHERE state='active' AND norm_name=? ORDER BY created_at,id LIMIT 1`,
    ).get(normName);
    if (existing) {
      db.query(`INSERT INTO grocery_item_requests(item_id,user_id,created_at) VALUES(?,?,?)
        ON CONFLICT(item_id,user_id) DO NOTHING`).run(existing.id, userId, createdAt);
      recordAudit('grocery.item.bump', existing.id, { user: userId });
      return intakeItem(db, existing.id, userId)!;
    }
    const id = rid('gri');
    db.query(`INSERT INTO grocery_items(id,name,norm_name,qty_note,state,added_by,created_at,resolved_at)
      VALUES(?,?,?,?,'active',?,?,NULL)`).run(id, name, normName, note, userId, createdAt);
    recordAudit('grocery.item.add', id, { user: userId });
    return intakeItem(db, id, userId)!;
  }).immediate();
}

function personFor(ctx: Ctx): string {
  return ctx.actor.kind === 'user'
    ? ctx.actor.user.id
    : agentPerson(ctx.db, ctx.actor, null);
}

function objectValue(
  value: unknown,
  message = 'a grocery item is required',
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest(message);
  }
  return value as Record<string, unknown>;
}

function itemName(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('name is required');
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) throw badRequest('name is required');
  return name;
}

function qtyNote(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest('qty_note must be text');
  return value.trim() || null;
}

type IntakeRow = {
  id: string;
  name: string;
  qty_note: string | null;
  added_by_name: string | null;
  added_by: string | null;
  created_at: string;
};

function withRequesters(db: DB, item: IntakeRow, viewerId: string) {
  const { added_by, ...shared } = item;
  return {
    ...shared,
    added_by_name: maskGuest(db, { id: added_by, name: item.added_by_name }, viewerId, 'the house').name ?? 'the house',
    requesters: db
      // guests: filtered by helper: guest identities are visible only to their own viewer
      .query<{ id: string; name: string }, [string]>(
        `SELECT u.id, u.name FROM grocery_item_requests r
          JOIN users u ON u.id = r.user_id
         WHERE r.item_id = ? ORDER BY u.sort, u.name`,
      )
      .all(item.id)
      .filter((person) => guestVisible(db, person.id, viewerId))
      .map((person) => maskGuest(db, person, viewerId).name),
  };
}

function intakeItem(db: DB, id: string, viewerId: string) {
  const item = db
    // guests: filtered by helper: guest identities are visible only to their own viewer
    .query<IntakeRow, [string]>(
      `SELECT i.id, i.name, i.qty_note, adder.name AS added_by_name, i.created_at, i.added_by
         FROM grocery_items i
         LEFT JOIN users adder ON adder.id = i.added_by
        WHERE i.id = ? AND i.state = 'active'`,
    )
    .get(id);
  return item ? withRequesters(db, item, viewerId) : null;
}

function intake(db: DB, viewerId: string) {
  return db
    // guests: filtered by helper: guest identities are visible only to their own viewer
    .query<IntakeRow, []>(
      `SELECT i.id, i.name, i.qty_note, adder.name AS added_by_name, i.created_at, i.added_by
         FROM grocery_items i
         LEFT JOIN users adder ON adder.id = i.added_by
        WHERE i.state = 'active'
        ORDER BY i.created_at, i.id`,
    )
    .all()
    .map((item) => withRequesters(db, item, viewerId));
}

function historyNames(db: DB): string[] {
  const rows = db
    .query<{ norm_name: string }, []>(
      `SELECT norm_name FROM grocery_items
        WHERE resolved_at IS NOT NULL
        ORDER BY resolved_at DESC`,
    )
    .all();
  return [...new Set(rows.map(({ norm_name }) => norm_name))].slice(0, 50);
}

function state(ctx: Ctx) {
  const userId = personFor(ctx);
  return {
    viewer: { user_id: userId },
    items: intake(ctx.db, userId),
    history_names: historyNames(ctx.db),
  };
}

function widget(ctx: ViewCtx) {
  const needs = ctx.db
    .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM grocery_items WHERE state = 'active'")
    .get()!.n;
  return { needs };
}

const DEMO_GROCERY_ITEMS: GroceryPanelItem[] = [
  { id: 'demo_gri_1', name: 'Organic whole milk', qty_note: '2 gallons' },
  { id: 'demo_gri_2', name: 'Sourdough loaf', qty_note: '1 loaf' },
  { id: 'demo_gri_3', name: 'Honeycrisp apples', qty_note: '6' },
  { id: 'demo_gri_4', name: 'Crispy taco shells', qty_note: '2 boxes' },
];

function panel(ctx: ViewCtx) {
  const needs = panelItems(ctx.db).length;
  // Tonight's and the next seven days' dinners (dinner.ts), only when one is set.
  const dinner = panelDinner(ctx);
  return dinner ? { needs, dinner } : { needs };
}

function panelItems(db: DB): GroceryPanelItem[] {
  const rows = db
    .query<GroceryPanelItem, []>(
      `SELECT id, name, qty_note FROM grocery_items
        WHERE state = 'active' ORDER BY created_at, id`,
    )
    .all();
  if (rows.length === 0 && isDemoMode()) {
    const anyRow = db.query<{ one: number }, []>('SELECT 1 AS one FROM grocery_items LIMIT 1').get();
    if (!anyRow) return DEMO_GROCERY_ITEMS;
  }
  return rows;
}

/** Which planned dinner, today first, needs each folded name: "tonight", or the day's short name. */
function dinnerFor(db: DB): Map<string, string> {
  const today = dinnerToday();
  const found = new Map<string, string>();
  for (const dinner of dinnersAhead(db, today)) {
    const when = dinner.day === today
      ? 'tonight'
      : new Date(`${dinner.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    for (const need of dishNeeds(db, dinner.dish)) if (!found.has(need.norm_name)) found.set(need.norm_name, when);
  }
  return found;
}

function panelState(db: DB) {
  const items = panelItems(db);
  const needed = dinnerFor(db);
  return {
    needs: items.length,
    items: items.map((item) => {
      const when = needed.get(norm(item.name));
      return when ? { ...item, for: when } : item;
    }),
  };
}

function panelItem(db: DB, id: string): GroceryPanelItem {
  return db
    .query<GroceryPanelItem, [string]>(
      `SELECT id, name, qty_note FROM grocery_items
        WHERE id = ? AND state = 'active'`,
    )
    .get(id)!;
}

function auditPanel(
  db: DB,
  action: string,
  target: string,
  meta: Record<string, unknown>,
): void {
  audit(db, PANEL_ACTOR, action, target, meta);
}

async function panelBody(ctx: PanelApiCtx): Promise<Record<string, unknown>> {
  return objectValue(await ctx.body());
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  // The wall's dinner week (dinner.ts): its writes audit as the panel, inside their own transaction.
  const dinner = await dinnerPanelApi(ctx, (action, target, meta) => auditPanel(ctx.db, action, target, meta));
  if (dinner) return dinner;

  if (ctx.method === 'GET' && ctx.subPath === '/state') {
    return json(panelState(ctx.db));
  }

  // The LISTS sheet's check-off (approved mockup lists v1): done, and undone for a mis-tap, from the wall's own networks.
  const check = ctx.subPath.match(/^\/items\/([^/]+)\/(done|undo)$/);
  if (ctx.method === 'POST' && check) {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw notFound('no such panel route');
    const id = decodeURIComponent(check[1]!);
    ctx.db.transaction(() => {
      if (check[2] === 'done') {
        const changed = ctx.db.query("UPDATE grocery_items SET state = 'done', resolved_at = ? WHERE id = ? AND state = 'active'").run(now(), id).changes;
        if (!changed) throw notFound('no such active grocery item');
        auditPanel(ctx.db, 'grocery.panel.item.done', id, {});
        return;
      }
      const row = ctx.db.query<{ norm_name: string; state: string }, [string]>('SELECT norm_name, state FROM grocery_items WHERE id = ?').get(id);
      if (!row) throw notFound('no such grocery item');
      // Put back only when it is done and nothing of the same name went on the list since; the list never holds a name twice.
      const listed = ctx.db.query<{ id: string }, [string]>("SELECT id FROM grocery_items WHERE state = 'active' AND norm_name = ?").get(row.norm_name);
      if (row.state === 'done' && !listed) {
        ctx.db.query("UPDATE grocery_items SET state = 'active', resolved_at = NULL WHERE id = ?").run(id);
      }
      auditPanel(ctx.db, 'grocery.panel.item.undo', id, {});
    }).immediate();
    return json(panelState(ctx.db));
  }

  if (ctx.method === 'POST' && ctx.subPath === '/items') {
    const body = await panelBody(ctx);
    const name = itemName(body.name);
    const note = qtyNote(body.qty_note);

    const item = ctx.db.transaction(() => {
      const { id } = addWallItem(ctx.db, name, note, (action, target) => auditPanel(ctx.db, action, target, {}));
      return panelItem(ctx.db, id);
    }).immediate();

    return json(item);
  }

  return null;
}

function exportGrocery(db: DB): ExportFile[] {
  const inline = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim();
  const itemRows = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<
      {
        id: string;
        name: string;
        norm_name: string;
        qty_note: string | null;
        state: 'active' | 'done';
        added_by: string | null;
        created_at: string;
        resolved_at: string | null;
      },
      []
    >(
      `SELECT i.id, i.name, i.norm_name, i.qty_note, i.state,
              u.name AS added_by, i.created_at, i.resolved_at
         FROM grocery_items i LEFT JOIN users u ON u.id = i.added_by
        ORDER BY i.created_at, i.id`,
    )
    .all();
  const requestRows = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<{ item_id: string; user: string; created_at: string }, []>(
      `SELECT r.item_id, u.name AS user, r.created_at
         FROM grocery_item_requests r JOIN users u ON u.id = r.user_id
        ORDER BY r.item_id, u.sort, u.name, u.id`,
    )
    .all();
  const requestsByItem = new Map<string, typeof requestRows>();
  for (const request of requestRows) {
    const requests = requestsByItem.get(request.item_id) ?? [];
    requests.push(request);
    requestsByItem.set(request.item_id, requests);
  }
  const renderItems = (items: typeof itemRows) =>
    items.length === 0
      ? '_Nothing here._'
      : items.map((row) => {
          const requests = requestsByItem.get(row.id) ?? [];
          const requestList = requests.length === 0
            ? '_No additional requesters._'
            : requests.map((request) =>
                `- ${inline(request.user)} · ${request.created_at}\n` +
                `<!-- grocery-request:${encodeMarker(request)} -->`,
              ).join('\n');
          return (
            `## ${inline(row.name)}\n\n` +
            `- State: ${row.state}\n` +
            `- Quantity: ${row.qty_note ? inline(row.qty_note) : '—'}\n` +
            `- Added by: ${row.added_by ? inline(row.added_by) : 'the house'}\n` +
            `- Added: ${row.created_at}\n` +
            `- Resolved: ${row.resolved_at ?? '—'}\n\n` +
            `### Requesters\n\n${requestList}\n\n` +
            `<!-- grocery-item:${encodeMarker(row)} -->`
          );
        }).join('\n\n');
  const activeItems = itemRows.filter(({ state }) => state === 'active');
  const resolvedItems = itemRows.filter(({ state }) => state !== 'active');
  const listMd =
    '# Grocery List\n\nShared household needs, followed by the resolved history.\n\n' +
    `# Active\n\n${renderItems(activeItems)}\n\n` +
    `# Resolved\n\n${renderItems(resolvedItems)}\n`;
  return [{ path: 'grocery/list.md', content: listMd }, ...exportDinners(db)];
}

/**
 * The reader of `exportGrocery`: `grocery/list.md` (with `grocery/dinner.md`
 * once a dinner has been set; dinner.ts reads it), or an older export's
 * five-file set, from before orders, staples, stores and switches were
 * dropped (its items' `store_id`/`order_id` are ignored, and `ordered` or
 * `dismissed` items come back done).
 */
function restoreGrocery(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const entries = folderEntries(files, 'grocery');
  if (entries.length === 0) return;

  const current = ['list.md'];
  const withDinner = ['dinner.md', 'list.md'];
  const legacy = ['list.md', 'orders.md', 'staples.md', 'stores.md', 'switches.json'];
  completeFolder('grocery', entries, current, withDinner, legacy);

  const content = fileText(files, 'grocery/list.md')!;
  const markerRows = (label: string) =>
    markerRowsByLine(content, `grocery-${label}`, (index) => `grocery ${label} marker ${index} is malformed`);

  const items = markerRows('item');
  const requests = markerRows('request');
  const dinnerText = fileText(files, DINNER_FILE);
  const dinners = dinnerText === undefined ? [] : readDinners(dinnerText, people);
  const needs = dinnerText === undefined ? [] : readDishNeeds(dinnerText);
  const itemKeys = [
    'added_by', 'created_at', 'id', 'name', 'norm_name', 'qty_note', 'resolved_at', 'state',
  ];
  const text = (value: unknown) => value as string;

  db.transaction(() => {
    for (const [index, row] of items.entries()) {
      const item = { ...row };
      if (Object.hasOwn(item, 'store_id')) delete item.store_id;
      if (Object.hasOwn(item, 'order_id')) delete item.order_id;
      if (!exactKeys(item, itemKeys)
        || !nonBlank(item.id) || !nonBlank(item.name) || !nonBlank(item.norm_name)
        || !nonBlankTextOrNull(item.qty_note)
        || typeof item.state !== 'string'
        || !['active', 'done', 'ordered', 'dismissed'].includes(item.state)
        || !validIso(item.created_at)
        || (item.resolved_at !== null && !validIso(item.resolved_at))) {
        throw new Error(`grocery item marker ${index} is malformed`);
      }
      const addedBy = remapUser(people, item.added_by, `grocery item marker ${index} is malformed`);
      const state = item.state === 'ordered' || item.state === 'dismissed'
        ? 'done'
        : text(item.state);
      db.query(
        `INSERT INTO grocery_items
           (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        text(item.id), text(item.name), text(item.norm_name), nullable(item.qty_note),
        state, addedBy, text(item.created_at), nullable(item.resolved_at),
      );
    }
    for (const [index, row] of requests.entries()) {
      if (!exactKeys(row, ['created_at', 'item_id', 'user']) || !nonBlank(row.item_id) || !validIso(row.created_at)) {
        throw new Error(`grocery request marker ${index} is malformed`);
      }
      const userId = remapUser(people, row.user, `grocery request marker ${index} is malformed`);
      if (!userId) throw new Error(`grocery request marker ${index} is malformed`);
      db.query('INSERT INTO grocery_item_requests (item_id, user_id, created_at) VALUES (?, ?, ?)')
        .run(text(row.item_id), userId, text(row.created_at));
    }
    insertDinners(db, dinners);
    insertDishNeeds(db, needs);
  }).immediate();
}

export const grocery: BurrowModule = {
  id: 'grocery',
  title: 'Groceries',
  nav: { label: 'Groceries', glyph: '🧺', href: '/grocery', order: 74 },
  migrations: [
    {
      name: 'grocery/001_schema.sql',
      sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'),
    },
    {
      name: 'grocery/002_flatten.sql',
      sql: readFileSync(join(import.meta.dir, '002_flatten.sql'), 'utf8'),
    },
    {
      name: 'grocery/003_dinner.sql',
      sql: readFileSync(join(import.meta.dir, '003_dinner.sql'), 'utf8'),
    },
    {
      name: 'grocery/004_dinner_wall.sql',
      sql: readFileSync(join(import.meta.dir, '004_dinner_wall.sql'), 'utf8'),
    },
    {
      name: 'grocery/005_dinner_board.sql',
      sql: readFileSync(join(import.meta.dir, '005_dinner_board.sql'), 'utf8'),
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/state',
      scope: 'grocery:read',
      handler: state,
    },
    {
      method: 'POST',
      path: '/items',
      scope: 'grocery:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const body = objectValue(await ctx.body<unknown>());
        return addGroceryItem(ctx.db, userId, { name: body.name, qty_note: body.qty_note },
          (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
      },
    },
    {
      method: 'POST',
      path: '/items/:id/done',
      scope: 'grocery:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const id = ctx.params.id!;
        const resolvedAt = now();

        return ctx.db.transaction(() => {
          const item = intakeItem(ctx.db, id, userId);
          if (!item) throw notFound('no such active grocery item');
          ctx.db.query(
            "UPDATE grocery_items SET state = 'done', resolved_at = ? WHERE id = ?",
          ).run(resolvedAt, id);
          audit(ctx.db, ctx.actor, 'grocery.item.done', id, { user: userId });
          return { ...item, state: 'done', resolved_at: resolvedAt };
        }).immediate();
      },
    },
    // Dinner, one line a day (dinner.ts): read, set and clear on a parent's phone, and Pat's door.
    ...dinnerRoutes,
  ],
  widget,
  panel,
  panelApi,
  exportContent: exportGrocery,
  restore: restoreGrocery,
};
