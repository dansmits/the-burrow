-- Lists (approved mockup var/mockup-lists.html v1, Dan 2026-12-16): the
-- family's own lists beside Groceries and the dinner board, made and used at
-- the kitchen wall and on the phones.
--
-- Shared household content, like the grocery list: every list and item is the
-- whole house's. A list made or an item added at the wall names no person
-- (`created_by` / `added_by` NULL: the wall is no one's); one from a phone names
-- its person. A checked item stays, struck through, until someone clears the
-- list's checked items, so a mis-tap can be undone. `used_at` is the last time
-- anything on the list changed: the wall's rail shows the most recent ones.

CREATE TABLE lists_lists (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40 AND name = trim(name)),
  norm_name  TEXT NOT NULL UNIQUE,
  mark       TEXT NOT NULL CHECK (length(mark) BETWEEN 1 AND 16),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  used_at    TEXT NOT NULL
);

CREATE TABLE lists_items (
  id         TEXT PRIMARY KEY,
  list_id    TEXT NOT NULL REFERENCES lists_lists(id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60 AND name = trim(name)),
  norm_name  TEXT NOT NULL,
  done_at    TEXT,
  added_by   TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE INDEX lists_items_by_list ON lists_items (list_id, created_at, id);
