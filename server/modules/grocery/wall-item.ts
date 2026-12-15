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
