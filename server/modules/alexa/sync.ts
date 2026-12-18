/**
 * ALEXA LISTS: the sync (Dan, 2026-12-17). Every Alexa list Home Assistant
 * has (its Alexa Devices integration gives each one a `todo.*` entity) is kept
 * the same as one list in the Burrow: the one a parent picks (Grocery, by
 * default) as the Burrow's Groceries, every other one as a family list of the
 * same name, which Alexa then owns (renamed and deleted in the Alexa app).
 *
 * Both sides change; each item's link remembers what the two agreed on at the
 * last sync (`alexa_items.name`, `.done`), so a sync can tell which side moved:
 *
 *   added in Alexa             → added here (an item already checked off in
 *                                Alexa is its history, and is never brought in)
 *   added here                 → added in Alexa
 *   checked / unchecked either → the same on the other side; when both moved
 *                                since the last sync, the Burrow's wins
 *   renamed in Alexa           → renamed here
 *   deleted in Alexa           → off the list here (a grocery is bought)
 *   cleared or deleted here    → deleted in Alexa
 *
 * A line both sides already have, by name, is linked rather than doubled, and
 * a second open copy Alexa gains of something already on the list is deleted
 * from Alexa. Nothing here talks to Home Assistant directly: `TodoPort` is the
 * house client in production and a fake in the tests.
 */
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { HttpError } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import type { HATodoChange, HATodoItem, HATodoList } from '../../ha.ts';
import {
  addItem, checkItem, createList, fold, GROCERIES_OWNED, ITEM_MAX, LIST_MARKS, LIST_NAME_MAX, LISTS_MAX, removeItem, renameItem,
} from '../lists/store.ts';

export const ALEXA_ACTOR = { kind: 'agent', id: 'alexa', name: 'Alexa lists', scopes: [] } as const satisfies Actor;

/** How the Burrow reaches the Alexa lists: Home Assistant's to-do services. */
export type TodoPort = {
  lists(): Promise<HATodoList[]>;
  items(entityId: string): Promise<HATodoItem[]>;
  change(entityId: string, change: HATodoChange): Promise<void>;
};

/** An add we sent waits this long to be seen in Alexa before it is sent again. */
export const PENDING_MS = 2 * 60_000;

export type AlexaSettings = { enabled: boolean; grocery: 'auto' | 'none' | string };

export function readSettings(db: DB): AlexaSettings {
  const row = db.query<{ enabled: number; grocery_entity: string | null }, []>(
    'SELECT enabled, grocery_entity FROM alexa_settings WHERE id = 1',
  ).get();
  if (!row) return { enabled: true, grocery: 'auto' };
  return { enabled: row.enabled === 1, grocery: row.grocery_entity ?? 'auto' };
}

/** Which Alexa list is the Burrow's Groceries: the parent's pick, or by default the one called Grocery or Groceries. */
export function groceryEntity(settings: AlexaSettings, found: readonly HATodoList[]): string | null {
  if (settings.grocery === 'none') return null;
  if (settings.grocery !== 'auto') return found.some((list) => list.entity_id === settings.grocery) ? settings.grocery : null;
  return found.find((list) => ['grocery', 'groceries', 'grocery list'].includes(fold(list.name)))?.entity_id ?? null;
}

// ── one side's items ──────────────────────────────────────────────────────────

type Here = { id: string; name: string; done: boolean };

/** One Burrow list as the sync sees it: the Groceries, or one family list. */
type Target = {
  /** The Groceries keep what was bought; a family list keeps one line a name. */
  kind: 'grocery' | 'list';
  read(): Map<string, Here>;
  /** The text this side keeps for a line Alexa calls `summary`. */
  shown(summary: string): string;
  add(name: string): string;
  rename(id: string, name: string): void;
  setDone(id: string, done: boolean): void;
  remove(id: string): void;
};

const clean = (value: string) => value.replace(/\s+/g, ' ').trim();

function record(db: DB) {
  return (action: string, target: string, meta: Record<string, unknown> = {}) => audit(db, ALEXA_ACTOR, action, target, meta);
}

function groceryTarget(db: DB, entityId: string): Target {
  const log = record(db);
  return {
    kind: 'grocery',
    read() {
      const rows = db.query<{ id: string; name: string; state: string }, [string]>(
        `SELECT id, name, state FROM grocery_items WHERE state = 'active'
         UNION SELECT g.id, g.name, g.state FROM grocery_items g
           JOIN alexa_items l ON l.item_id = g.id AND l.entity_id = ?`,
      ).all(entityId);
      return new Map(rows.map((row) => [row.id, { id: row.id, name: row.name, done: row.state === 'done' }]));
    },
    shown: clean,
    add(name) {
      return db.transaction(() => {
        const id = rid('gri');
        db.query(`INSERT INTO grocery_items (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at)
          VALUES (?, ?, ?, NULL, 'active', NULL, ?, NULL)`).run(id, name, fold(name), now());
        log('grocery.alexa.add', id, { list: entityId });
        return id;
      }).immediate();
    },
    rename(id, name) {
      db.transaction(() => {
        db.query('UPDATE grocery_items SET name = ?, norm_name = ? WHERE id = ?').run(name, fold(name), id);
        log('grocery.alexa.rename', id, { list: entityId });
      }).immediate();
    },
    setDone(id, done) {
      db.transaction(() => {
        db.query('UPDATE grocery_items SET state = ?, resolved_at = ? WHERE id = ?').run(done ? 'done' : 'active', done ? now() : null, id);
        log(done ? 'grocery.alexa.done' : 'grocery.alexa.undo', id, { list: entityId });
      }).immediate();
    },
    remove(id) {
      // The Groceries keep what was bought: a line deleted in Alexa is done here.
      db.transaction(() => {
        const changed = db.query("UPDATE grocery_items SET state = 'done', resolved_at = ? WHERE id = ? AND state = 'active'").run(now(), id).changes;
        if (changed) log('grocery.alexa.remove', id, { list: entityId });
      }).immediate();
    },
  };
}

function listTarget(db: DB, listId: string): Target {
  const log = record(db);
  return {
    kind: 'list',
    read() {
      const rows = db.query<{ id: string; name: string; done_at: string | null }, [string]>(
        'SELECT id, name, done_at FROM lists_items WHERE list_id = ? ORDER BY created_at, rowid',
      ).all(listId);
      return new Map(rows.map((row) => [row.id, { id: row.id, name: row.name, done: row.done_at !== null }]));
    },
    shown: (summary) => clean(summary).slice(0, ITEM_MAX).trim(),
    add: (name) => addItem(db, listId, name, null, log),
    rename: (id, name) => renameItem(db, id, name, log),
    setDone: (id, done) => checkItem(db, id, done, log),
    remove: (id) => removeItem(db, id, log),
  };
}

// ── the links ─────────────────────────────────────────────────────────────────

type Link = { item_id: string; uid: string | null; name: string; done: boolean; sent_at: number | null };

function readLinks(db: DB, entityId: string): Link[] {
  return db.query<{ item_id: string; uid: string | null; name: string; done: number; sent_at: number | null }, [string]>(
    'SELECT item_id, uid, name, done, sent_at FROM alexa_items WHERE entity_id = ? ORDER BY rowid',
  ).all(entityId).map((row) => ({ ...row, done: row.done === 1 }));
}

function saveLink(db: DB, entityId: string, link: Link): void {
  db.query(`INSERT INTO alexa_items (entity_id, item_id, uid, name, done, sent_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(entity_id, item_id) DO UPDATE SET uid = excluded.uid, name = excluded.name, done = excluded.done, sent_at = excluded.sent_at`)
    .run(entityId, link.item_id, link.uid, link.name, link.done ? 1 : 0, link.sent_at);
}

function dropLink(db: DB, entityId: string, itemId: string): void {
  db.query('DELETE FROM alexa_items WHERE entity_id = ? AND item_id = ?').run(entityId, itemId);
}

/** Forgets everything one Alexa list was linked to: its Burrow list, and its items' links. */
export function unlinkList(db: DB, entityId: string): void {
  db.query('DELETE FROM alexa_items WHERE entity_id = ?').run(entityId);
  db.query('DELETE FROM alexa_lists WHERE entity_id = ?').run(entityId);
}

/** A failure that ends one list's sync: a list full here, Home Assistant refusing, a network fault. */
function skippable(error: unknown): boolean {
  return error instanceof HttpError && error.status === 400;
}

// ── one list ──────────────────────────────────────────────────────────────────

/** What one list's sync did, for the settings page's line and the tests. */
export type ListOutcome = { added_here: number; added_there: number; changed_here: number; changed_there: number };

/**
 * Makes one Alexa list and its Burrow list the same. Each change to Alexa is
 * sent before its link is saved, so a failure part way leaves links that the
 * next sync reads as "not yet agreed" and sends again.
 */
export async function syncList(db: DB, port: TodoPort, entityId: string, target: Target, at: number): Promise<ListOutcome> {
  const out: ListOutcome = { added_here: 0, added_there: 0, changed_here: 0, changed_there: 0 };
  const alexa = await port.items(entityId);
  const byUid = new Map(alexa.map((item) => [item.uid, item]));
  const links = readLinks(db, entityId);
  let here = target.read();
  const linkedUids = new Set(links.flatMap((link) => (link.uid ? [link.uid] : [])));

  // 1. Adds we sent, now seen in Alexa: take their uid. One never seen is sent again.
  for (const link of links) {
    if (link.uid) continue;
    const seen = alexa.find((item) => !linkedUids.has(item.uid) && item.status === 'needs_action' && fold(item.summary) === fold(link.name));
    if (seen) {
      link.uid = seen.uid;
      link.sent_at = null;
      linkedUids.add(seen.uid);
      saveLink(db, entityId, link);
    } else if (link.sent_at === null || at - link.sent_at > PENDING_MS) {
      dropLink(db, entityId, link.item_id);
      link.item_id = '';
    }
  }

  // 2. Lines both sides had at the last sync.
  for (const link of links) {
    if (!link.item_id || !link.uid) continue;
    const there = byUid.get(link.uid);
    const mine = here.get(link.item_id);
    if (!there && !mine) {
      dropLink(db, entityId, link.item_id);
    } else if (!mine) {
      // Cleared or deleted here: deleted in Alexa.
      await port.change(entityId, { service: 'remove_item', item: [link.uid] });
      dropLink(db, entityId, link.item_id);
      out.changed_there += 1;
    } else if (!there) {
      // Deleted in Alexa: off the list here.
      target.remove(mine.id);
      dropLink(db, entityId, link.item_id);
      out.changed_here += 1;
    } else {
      const agreed = { ...link };
      if (mine.name !== target.shown(link.name)) {
        await port.change(entityId, { service: 'update_item', item: link.uid, rename: mine.name });
        agreed.name = mine.name;
        out.changed_there += 1;
      } else if (there.summary !== link.name && target.shown(there.summary)) {
        target.rename(mine.id, target.shown(there.summary));
        agreed.name = there.summary;
        out.changed_here += 1;
      }
      const checkedThere = there.status === 'completed';
      if (mine.done !== link.done) {
        if (checkedThere !== mine.done) {
          await port.change(entityId, { service: 'update_item', item: link.uid, status: mine.done ? 'completed' : 'needs_action' });
          out.changed_there += 1;
        }
        agreed.done = mine.done;
      } else if (checkedThere !== link.done) {
        target.setDone(mine.id, checkedThere);
        agreed.done = checkedThere;
        out.changed_here += 1;
      }
      if (agreed.name !== link.name || agreed.done !== link.done) saveLink(db, entityId, agreed);
    }
  }

  // 3. Lines new in Alexa. One already checked off there is its history, and stays there.
  here = target.read();
  const live = readLinks(db, entityId);
  const linkedItems = new Map(live.map((link) => [link.item_id, link]));
  for (const item of alexa) {
    if (linkedUids.has(item.uid) || item.status === 'completed') continue;
    const name = target.shown(item.summary);
    if (!name) continue;
    const same = [...here.values()].filter((mine) => fold(mine.name) === fold(name));
    const unlinked = same.find((mine) => !linkedItems.has(mine.id));
    const openLinked = same.find((mine) => linkedItems.has(mine.id) && !mine.done);
    const doneLinked = same.find((mine) => linkedItems.has(mine.id) && mine.done);
    try {
      if (unlinked) {
        // Both sides already had it: link them. Wanted in Alexa means wanted here.
        if (unlinked.done) { target.setDone(unlinked.id, false); out.changed_here += 1; }
        if (unlinked.name !== name) target.rename(unlinked.id, name);
        const link = { item_id: unlinked.id, uid: item.uid, name: item.summary, done: false, sent_at: null };
        saveLink(db, entityId, link);
        linkedItems.set(unlinked.id, link);
      } else if (openLinked) {
        // A second open copy in Alexa of something on the list: one is enough.
        await port.change(entityId, { service: 'remove_item', item: [item.uid] });
        out.changed_there += 1;
      } else if (doneLinked && target.kind === 'list') {
        // Needed again. A family list keeps one line a name: move its link to the new Alexa line
        // (the old one stays checked in Alexa's history) and uncheck it here. The Groceries keep
        // their bought lines, so a grocery needed again is a new line (below).
        target.setDone(doneLinked.id, false);
        if (doneLinked.name !== name) target.rename(doneLinked.id, name);
        const link = { item_id: doneLinked.id, uid: item.uid, name: item.summary, done: false, sent_at: null };
        saveLink(db, entityId, link);
        linkedItems.set(doneLinked.id, link);
        out.changed_here += 1;
      } else {
        addHere(db, entityId, target, item, name, linkedItems);
        out.added_here += 1;
      }
    } catch (error) {
      if (!skippable(error)) throw error;
    }
    linkedUids.add(item.uid);
    here = target.read();
  }

  // 4. Lines new here: sent to Alexa, linked once Alexa shows them. A line already checked off here
  //    (or a bought grocery) is not sent.
  for (const mine of target.read().values()) {
    if (linkedItems.has(mine.id) || mine.done) continue;
    await port.change(entityId, { service: 'add_item', item: mine.name });
    const link = { item_id: mine.id, uid: null, name: mine.name, done: false, sent_at: at };
    saveLink(db, entityId, link);
    linkedItems.set(mine.id, link);
    out.added_there += 1;
  }
  return out;
}

function addHere(db: DB, entityId: string, target: Target, item: HATodoItem, name: string, linkedItems: Map<string, Link>): void {
  const id = target.add(name);
  const link = { item_id: id, uid: item.uid, name: item.summary, done: false, sent_at: null };
  saveLink(db, entityId, link);
  linkedItems.set(id, link);
}

// ── every list ────────────────────────────────────────────────────────────────

/** The Burrow list an Alexa list is kept as: the linked one, one of the same name, or a new one. */
function burrowList(db: DB, list: HATodoList): string | null {
  const linked = db.query<{ list_id: string }, [string]>(
    'SELECT a.list_id FROM alexa_lists a JOIN lists_lists l ON l.id = a.list_id WHERE a.entity_id = ?',
  ).get(list.entity_id);
  const name = clean(list.name).slice(0, LIST_NAME_MAX).trim() || 'Alexa list';
  if (linked) {
    // Renamed in the Alexa app: renamed here (a name another list has is left as it was).
    const current = db.query<{ name: string }, [string]>('SELECT name FROM lists_lists WHERE id = ?').get(linked.list_id)!;
    if (current.name !== name && !db.query('SELECT 1 FROM lists_lists WHERE norm_name = ? AND id != ?').get(fold(name), linked.list_id)) {
      db.transaction(() => {
        db.query('UPDATE lists_lists SET name = ?, norm_name = ? WHERE id = ?').run(name, fold(name), linked.list_id);
        audit(db, ALEXA_ACTOR, 'lists.alexa.rename', linked.list_id, { list: list.entity_id });
      }).immediate();
    }
    return linked.list_id;
  }
  const taken = db.query<{ id: string }, [string]>('SELECT id FROM lists_lists WHERE norm_name = ?').get(fold(name));
  const claimed = taken && db.query('SELECT 1 FROM alexa_lists WHERE list_id = ?').get(taken.id);
  let id = taken && !claimed ? taken.id : null;
  if (!id) {
    const count = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM lists_lists').get()!.n;
    if (count >= LISTS_MAX || claimed) return null;
    id = createList(db, { name, mark: LIST_MARKS[0] }, null, record(db));
  }
  db.query('INSERT OR REPLACE INTO alexa_lists (entity_id, list_id) VALUES (?, ?)').run(list.entity_id, id);
  db.query('DELETE FROM alexa_items WHERE entity_id = ?').run(list.entity_id);
  return id;
}

/** What the last sweep found and did: the settings page shows it. */
export type SyncReport = {
  at: string;
  lists: { entity_id: string; name: string; burrow: 'groceries' | string | null }[];
  error: string | null;
};

/** When a sweep syncs a list: `due` asks (the background loop's change check), `synced` says it did. */
export type SweepHooks = {
  due?: (entityId: string, burrow: 'groceries' | string) => boolean;
  synced?: (entityId: string, burrow: 'groceries' | string) => void;
};

/**
 * One sweep: find the Alexa lists, keep each Burrow list beside its Alexa one,
 * forget the ones Home Assistant no longer has, and sync the ones `due` says to.
 * Turned off in Settings, it only reports what it finds.
 */
export async function syncAll(db: DB, port: TodoPort, at: number, hooks: SweepHooks = {}): Promise<SyncReport> {
  const settings = readSettings(db);
  const found = await port.lists();
  const grocery = groceryEntity(settings, found);
  groceryPairs.set(db, settings.enabled ? grocery : null);
  const report: SyncReport = { at: new Date(at).toISOString(), lists: [], error: null };
  if (!settings.enabled) {
    report.lists = found.map((list) => ({ entity_id: list.entity_id, name: list.name, burrow: null }));
    return report;
  }

  const known = db.query<{ entity_id: string }, []>('SELECT entity_id FROM alexa_lists').all().map((row) => row.entity_id);
  const linkedItems = db.query<{ entity_id: string }, []>('SELECT DISTINCT entity_id FROM alexa_items').all().map((row) => row.entity_id);
  for (const entityId of new Set([...known, ...linkedItems])) {
    // Gone from Home Assistant, or a family list just made the Groceries: start its links again (its
    // Burrow list stays, the house's own now). The Groceries made a family list again start over in
    // `burrowList`, which drops the old links when it pairs the list.
    if (!found.some((list) => list.entity_id === entityId) || (entityId === grocery && known.includes(entityId))) {
      unlinkList(db, entityId);
    }
  }

  let firstError: string | null = null;
  for (const list of found) {
    let target: Target | null = null;
    let burrow: 'groceries' | string | null = null;
    if (list.entity_id === grocery) {
      target = groceryTarget(db, list.entity_id);
      burrow = 'groceries';
    } else {
      const id = burrowList(db, list);
      if (id) {
        target = listTarget(db, id);
        burrow = id;
      }
    }
    report.lists.push({ entity_id: list.entity_id, name: list.name, burrow });
    if (!target || !burrow || (hooks.due && !hooks.due(list.entity_id, burrow))) continue;
    try {
      await syncList(db, port, list.entity_id, target, at);
      hooks.synced?.(list.entity_id, burrow);
    } catch (error) {
      firstError ??= `${list.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  report.error = firstError;
  return report;
}

/** Which Alexa list the last sync of each house kept as its Groceries: the wall's "Alexa" under Groceries. */
const groceryPairs = new WeakMap<DB, string | null>();

/** The Burrow lists Alexa keeps, for the Lists module's owner mark; GROCERIES_OWNED when the Groceries are Alexa's too. */
export function alexaOwnedLists(db: DB): Map<string, string> {
  if (!readSettings(db).enabled) return new Map();
  const owners = new Map(db.query<{ list_id: string }, []>('SELECT list_id FROM alexa_lists').all().map((row) => [row.list_id, 'Alexa']));
  if (groceryPairs.get(db)) owners.set(GROCERIES_OWNED, 'Alexa');
  return owners;
}
