/**
 * A grocery item put on the shared list from the kitchen wall: the wall's
 * "+ item" and the dinner board's "Add to groceries" (dinner.ts). The wall is
 * no one's, so the row names no person; an item already on the list is
 * bumped, never added twice. The caller holds the transaction and its audit.
 */
import type { DB } from '../../db.ts';
import { now, rid } from '../../lib/ids.ts';

/** A grocery name folded for matching: lower case, spaces collapsed. */
export function norm(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ');
}

/** The active items' folded names: what is on the list now. */
export function listedNorms(db: DB): Set<string> {
  return new Set(
    db.query<{ norm_name: string }, []>("SELECT norm_name FROM grocery_items WHERE state = 'active'").all().map(({ norm_name }) => norm_name),
  );
}

/** Adds `name` from the wall, or finds it already on the list; `record` audits either. Returns the item's id. */
export function addWallItem(
  db: DB,
  name: string,
  note: string | null,
  record: (action: 'grocery.panel.item.add' | 'grocery.panel.item.bump', id: string) => void,
): { id: string; added: boolean } {
  const normName = norm(name);
  const existing = db
    .query<{ id: string }, [string]>(
      `SELECT id FROM grocery_items
        WHERE state = 'active' AND norm_name = ?
        ORDER BY created_at, id LIMIT 1`,
    )
    .get(normName);
  if (existing) {
    record('grocery.panel.item.bump', existing.id);
    return { id: existing.id, added: false };
  }
  const id = rid('gri');
  db.query(
    `INSERT INTO grocery_items
       (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at)
     VALUES (?, ?, ?, ?, 'active', NULL, ?, NULL)`,
  ).run(id, name, normName, note, now());
  record('grocery.panel.item.add', id);
  return { id, added: true };
}

/**
 * Adds `name` for a person, from the dinner board on a parent's phone: the
 * phone grocery list's own rule (index.ts, addGroceryItem), inside the
 * caller's transaction. A new item is the person's; one already on the list
 * gains their request. `record` audits either.
 */
export function addPersonItem(
  db: DB,
  name: string,
  person: string,
  record: (action: 'grocery.item.add' | 'grocery.item.bump', id: string) => void,
): { id: string; added: boolean } {
  const normName = norm(name);
  const at = now();
  const existing = db
    .query<{ id: string }, [string]>(
      `SELECT id FROM grocery_items
        WHERE state = 'active' AND norm_name = ?
        ORDER BY created_at, id LIMIT 1`,
    )
    .get(normName);
  if (existing) {
    db.query(
      `INSERT INTO grocery_item_requests (item_id, user_id, created_at) VALUES (?, ?, ?)
       ON CONFLICT(item_id, user_id) DO NOTHING`,
    ).run(existing.id, person, at);
    record('grocery.item.bump', existing.id);
    return { id: existing.id, added: false };
  }
  const id = rid('gri');
  db.query(
    `INSERT INTO grocery_items
       (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at)
     VALUES (?, ?, ?, NULL, 'active', ?, ?, NULL)`,
  ).run(id, name, normName, person, at);
  record('grocery.item.add', id);
  return { id, added: true };
}
