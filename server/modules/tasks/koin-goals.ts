/**
 * What each child is saving for (approved mockup var/mockup-family-page.html,
 * frame A, 2026-12-15): one shop item per child, picked behind her own PIN in
 * the wall's shop ("Save for this"), shown on FAMILY's second page with a bar
 * that fills as her Koin grow.
 *
 * A goal is something she chooses to put on the family's page, so unlike her
 * requests (koin-wall.ts keeps those off the login-free board) its name shows
 * there. It goes once she asks for the thing, and is not shown while the item
 * is out of the shop. Kept in `tasks/koin.json` under `goals`.
 */
import type { DB } from '../../db.ts';
import { HttpError } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { balanceOf } from './koin.ts';
import { shopItems, type ShopItem } from './koin-shop.ts';

export const GOALS_MIGRATION = {
  name: 'tasks/006_koin_goals.sql',
  sql: `CREATE TABLE IF NOT EXISTS tasks_koin_goals (
  user_id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES tasks_koin_items(id),
  set_at  TEXT NOT NULL
);`,
};

/** Her goal's item id while the item is still in the shop, else null. */
export function goalOf(db: DB, user: string): string | null {
  const row = db.query<{ item_id: string }, [string]>(
    `SELECT g.item_id FROM tasks_koin_goals g JOIN tasks_koin_items i ON i.id = g.item_id
      WHERE g.user_id = ? AND i.archived_at IS NULL`,
  ).get(user);
  return row?.item_id ?? null;
}

/** She picks a thing in the shop to save for, in place of any other. */
export function setGoal(db: DB, user: string, itemId: string, at: string = now()): void {
  const item = db.query<{ archived_at: string | null }, [string]>('SELECT archived_at FROM tasks_koin_items WHERE id = ?').get(itemId);
  if (!item || item.archived_at) throw new HttpError(409, 'that is not in the shop any more', 'not_in_shop');
  db.run(
    `INSERT INTO tasks_koin_goals (user_id, item_id, set_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET item_id = excluded.item_id, set_at = excluded.set_at`,
    [user, itemId, at],
  );
}

/** Once she asks for the thing she was saving for, the goal is done. */
export function goalReached(db: DB, user: string, itemId: string): void {
  db.run('DELETE FROM tasks_koin_goals WHERE user_id = ? AND item_id = ?', [user, itemId]);
}

/** Her goal on FAMILY's page: the item, and how far her Koin have got towards it. */
export type GoalView = { item: ShopItem; have: number; more: number };

export function goalView(db: DB, user: string): GoalView | null {
  const id = goalOf(db, user);
  const item = id ? shopItems(db).find((entry) => entry.id === id) : undefined;
  if (!item) return null;
  const have = balanceOf(db, user);
  return { item, have, more: Math.max(0, item.price - have) };
}

/** The export's rows, newest choice kept; people by name. */
export type GoalRow = { user_id: string; item_id: string; set_at: string };
export function goalRows(db: DB): GoalRow[] {
  return db.query<GoalRow, []>('SELECT user_id, item_id, set_at FROM tasks_koin_goals').all();
}
