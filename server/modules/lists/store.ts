/**
 * THE FAMILY'S OWN LISTS (approved mockup var/mockup-lists.html v1, Dan
 * 2026-12-16): the reads and writes the phone routes and the wall's routes
 * share. Every write runs in one transaction with its audit (`record`), and
 * `by` is the person a phone write names, or null for the wall, which is no
 * one's.
 */
import type { DB } from '../../db.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';

/** The longest list name and item, in characters (the schema's CHECKs). */
export const LIST_NAME_MAX = 40;
export const ITEM_MAX = 60;
/** The most lists the house keeps, and the most items one list holds. */
export const LISTS_MAX = 30;
export const ITEMS_MAX = 100;
/** The lists the wall's rail shows: the most recently used. */
export const WALL_LISTS = 6;

/** The marks a list may wear (the mockup's row of twelve). The first is the default. */
export const LIST_MARKS = ['📝', '🧳', '🔨', '🎁', '🎒', '🏕', '🎂', '🏠', '🧹', '🐶', '🚗', '⭐'] as const;

export type ListItem = { id: string; name: string; done: boolean };
/**
 * `owner` names who keeps the list when it is not only the Burrow's: 'Alexa'
 * for a list synced with an Alexa list (server/modules/alexa). Such a list is
 * renamed and deleted where it lives, never here; its items are the family's
 * to add to and check off like any other.
 */
export type ListView = {
  id: string; name: string; mark: string; open: number; done: number; used_at: string; items: ListItem[]; owner: string | null;
};
/** `groceries_owner` is who else keeps the Groceries ('Alexa' while they're synced with an Alexa list), or null. */
export type ListsState = { lists: ListView[]; hidden: number; marks: readonly string[]; groceries_owner: string | null };

export type Recorder = (action: string, target: string, meta?: { [key: string]: unknown }) => void;

/**
 * Who keeps a list besides the house. Another module registers a reader here
 * (Alexa lists does, at import) and the lists it names are shown with their
 * owner and refused a rename or delete. Deleting that module's registry line
 * takes its reader with it, so this module never imports it.
 */
export type ListOwners = (db: DB) => ReadonlyMap<string, string>;
/** The key an owner reader uses for the Groceries (grocery module), which are no list of this module's. */
export const GROCERIES_OWNED = 'groceries';
const listOwnerReaders: ListOwners[] = [];

export function registerListOwners(reader: ListOwners): void {
  if (!listOwnerReaders.includes(reader)) listOwnerReaders.push(reader);
}

function listOwners(db: DB): Map<string, string> {
  const owners = new Map<string, string>();
  for (const read of listOwnerReaders) for (const [id, owner] of read(db)) if (!owners.has(id)) owners.set(id, owner);
  return owners;
}

function refuseOwned(db: DB, id: string, what: string): void {
  const owner = listOwners(db).get(id);
  if (owner) throw badRequest(`this is ${owner}'s list: ${what} it in the ${owner} app`);
}

/** A name folded for matching: lower case, spaces collapsed. */
export function fold(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ');
}

function text(value: unknown, max: number, what: string): string {
  if (typeof value !== 'string') throw badRequest(`${what} is required`);
  const clean = value.trim().replace(/\s+/g, ' ');
  if (!clean) throw badRequest(`${what} is required`);
  if (clean.length > max) throw badRequest(`${what} is ${max} letters at most`);
  return clean;
}

export const listName = (value: unknown) => text(value, LIST_NAME_MAX, 'a list name');
export const itemName = (value: unknown) => text(value, ITEM_MAX, 'an item');

export function listMark(value: unknown): string {
  if (value === undefined || value === null || value === '') return LIST_MARKS[0];
  if (typeof value !== 'string' || !(LIST_MARKS as readonly string[]).includes(value)) throw badRequest('that is not one of the list marks');
  return value;
}

type ListRow = { id: string; name: string; mark: string; used_at: string };
type ItemRow = { id: string; list_id: string; name: string; done_at: string | null };

/** Every list, most recently used first, each with its items in the order they were added. */
export function readLists(db: DB): ListView[] {
  const lists = db.query<ListRow, []>('SELECT id, name, mark, used_at FROM lists_lists ORDER BY used_at DESC, rowid DESC').all();
  const items = db.query<ItemRow, []>('SELECT id, list_id, name, done_at FROM lists_items ORDER BY created_at, rowid').all();
  const byList = new Map<string, ListItem[]>();
  for (const item of items) {
    const list = byList.get(item.list_id) ?? [];
    list.push({ id: item.id, name: item.name, done: item.done_at !== null });
    byList.set(item.list_id, list);
  }
  const owners = listOwners(db);
  return lists.map((list) => {
    const own = byList.get(list.id) ?? [];
    const done = own.filter((item) => item.done).length;
    return { ...list, open: own.length - done, done, items: own, owner: owners.get(list.id) ?? null };
  });
}

/** The phones' state: every list. */
export function listsState(db: DB): ListsState {
  return { lists: readLists(db), hidden: 0, marks: LIST_MARKS, groceries_owner: listOwners(db).get(GROCERIES_OWNED) ?? null };
}

/** The wall's state: the most recently used lists, and how many more the phones hold. */
export function wallListsState(db: DB): ListsState {
  const lists = readLists(db);
  return {
    lists: lists.slice(0, WALL_LISTS), hidden: Math.max(0, lists.length - WALL_LISTS), marks: LIST_MARKS,
    groceries_owner: listOwners(db).get(GROCERIES_OWNED) ?? null,
  };
}

function listRow(db: DB, id: string): ListRow {
  const row = db.query<ListRow, [string]>('SELECT id, name, mark, used_at FROM lists_lists WHERE id = ?').get(id);
  if (!row) throw notFound('no such list');
  return row;
}

function touch(db: DB, listId: string): void {
  db.query('UPDATE lists_lists SET used_at = ? WHERE id = ?').run(now(), listId);
}

function nameTaken(db: DB, normName: string, except?: string): boolean {
  const row = db.query<{ id: string }, [string]>('SELECT id FROM lists_lists WHERE norm_name = ?').get(normName);
  return !!row && row.id !== except;
}

/** Makes a list; a name already taken is refused. Returns its id. */
export function createList(db: DB, body: { name?: unknown; mark?: unknown }, by: string | null, record: Recorder): string {
  const name = listName(body.name);
  const mark = listMark(body.mark);
  return db.transaction(() => {
    if (nameTaken(db, fold(name))) throw badRequest(`there is already a list called ${name}`);
    const count = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM lists_lists').get()!.n;
    if (count >= LISTS_MAX) throw badRequest(`the house keeps ${LISTS_MAX} lists at most`);
    const id = rid('lst');
    const at = now();
    db.query(`INSERT INTO lists_lists (id, name, norm_name, mark, created_by, created_at, used_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, name, fold(name), mark, by, at, at);
    record('lists.list.create', id);
    return id;
  }).immediate();
}

/** Renames a list or changes its mark (either, or both). */
export function changeList(db: DB, id: string, body: { name?: unknown; mark?: unknown }, record: Recorder): void {
  const name = body.name === undefined ? undefined : listName(body.name);
  const mark = body.mark === undefined ? undefined : listMark(body.mark);
  if (name === undefined && mark === undefined) throw badRequest('a new name or mark is required');
  db.transaction(() => {
    const row = listRow(db, id);
    if (name !== undefined && name !== row.name) refuseOwned(db, id, 'rename');
    if (name !== undefined && nameTaken(db, fold(name), id)) throw badRequest(`there is already a list called ${name}`);
    db.query('UPDATE lists_lists SET name = ?, norm_name = ?, mark = ?, used_at = ? WHERE id = ?')
      .run(name ?? row.name, fold(name ?? row.name), mark ?? row.mark, now(), id);
    record('lists.list.change', id);
  }).immediate();
}

/** Deletes a list and everything on it. */
export function deleteList(db: DB, id: string, record: Recorder): void {
  db.transaction(() => {
    listRow(db, id);
    refuseOwned(db, id, 'delete');
    db.query('DELETE FROM lists_items WHERE list_id = ?').run(id);
    db.query('DELETE FROM lists_lists WHERE id = ?').run(id);
    record('lists.list.delete', id);
  }).immediate();
}

/**
 * Puts `name` on a list. Something already on it is not added twice: an open
 * one is left as it is, and a checked one is unchecked (it is needed again).
 */
export function addItem(db: DB, listId: string, value: unknown, by: string | null, record: Recorder): string {
  const name = itemName(value);
  return db.transaction(() => {
    listRow(db, listId);
    const same = db.query<{ id: string; done_at: string | null }, [string, string]>(
      'SELECT id, done_at FROM lists_items WHERE list_id = ? AND norm_name = ? ORDER BY created_at, id LIMIT 1',
    ).get(listId, fold(name));
    touch(db, listId);
    if (same) {
      if (same.done_at !== null) db.query('UPDATE lists_items SET done_at = NULL WHERE id = ?').run(same.id);
      record('lists.item.bump', same.id, { list: listId });
      return same.id;
    }
    const count = db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM lists_items WHERE list_id = ?').get(listId)!.n;
    if (count >= ITEMS_MAX) throw badRequest(`a list holds ${ITEMS_MAX} things at most`);
    const id = rid('lsi');
    db.query(`INSERT INTO lists_items (id, list_id, name, norm_name, done_at, added_by, created_at)
      VALUES (?, ?, ?, ?, NULL, ?, ?)`).run(id, listId, name, fold(name), by, now());
    record('lists.item.add', id, { list: listId });
    return id;
  }).immediate();
}

/** Checks an item off, or back on. */
export function checkItem(db: DB, itemId: string, done: unknown, record: Recorder): void {
  if (typeof done !== 'boolean') throw badRequest('done must be true or false');
  db.transaction(() => {
    const item = db.query<{ list_id: string }, [string]>('SELECT list_id FROM lists_items WHERE id = ?').get(itemId);
    if (!item) throw notFound('no such item');
    db.query('UPDATE lists_items SET done_at = ? WHERE id = ?').run(done ? now() : null, itemId);
    touch(db, item.list_id);
    record(done ? 'lists.item.check' : 'lists.item.uncheck', itemId, { list: item.list_id });
  }).immediate();
}

/** Takes a list's checked items off it. */
export function clearChecked(db: DB, listId: string, record: Recorder): number {
  return db.transaction(() => {
    listRow(db, listId);
    const removed = db.query('DELETE FROM lists_items WHERE list_id = ? AND done_at IS NOT NULL').run(listId).changes;
    touch(db, listId);
    record('lists.list.clear', listId, { removed });
    return removed;
  }).immediate();
}

/** Unchecks everything on a list (a packing list, packed again next time). */
export function uncheckAll(db: DB, listId: string, record: Recorder): void {
  db.transaction(() => {
    listRow(db, listId);
    db.query('UPDATE lists_items SET done_at = NULL WHERE list_id = ?').run(listId);
    touch(db, listId);
    record('lists.list.uncheck', listId);
  }).immediate();
}

/** Takes one item off its list (Alexa lists: an item deleted in the Alexa app). */
export function removeItem(db: DB, itemId: string, record: Recorder): void {
  db.transaction(() => {
    const item = db.query<{ list_id: string }, [string]>('SELECT list_id FROM lists_items WHERE id = ?').get(itemId);
    if (!item) throw notFound('no such item');
    db.query('DELETE FROM lists_items WHERE id = ?').run(itemId);
    touch(db, item.list_id);
    record('lists.item.remove', itemId, { list: item.list_id });
  }).immediate();
}

/** Renames one item (Alexa lists: an item renamed in the Alexa app). */
export function renameItem(db: DB, itemId: string, value: unknown, record: Recorder): void {
  const name = itemName(value);
  db.transaction(() => {
    const item = db.query<{ list_id: string }, [string]>('SELECT list_id FROM lists_items WHERE id = ?').get(itemId);
    if (!item) throw notFound('no such item');
    db.query('UPDATE lists_items SET name = ?, norm_name = ? WHERE id = ?').run(name, fold(name), itemId);
    touch(db, item.list_id);
    record('lists.item.rename', itemId, { list: item.list_id });
  }).immediate();
}
