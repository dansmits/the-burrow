-- @no-transaction
--
-- Dinner from the kitchen wall (approved mockup var/mockup-wall-next.html,
-- frame C, Dan 2026-12-15): the week's dinners replace the family's dry-erase
-- board, so anyone at the wall may write one, as anyone may write on a board.
-- Such a row says `via = 'wall'` and names no person (`set_by` NULL): the
-- wall is no one's. A phone or voice row still names its person. SQLite
-- cannot widen a CHECK or drop a NOT NULL in place, so the table is rebuilt
-- with every row kept.

PRAGMA foreign_keys = OFF;

BEGIN IMMEDIATE;

CREATE TABLE grocery_dinners_new (
  day    TEXT PRIMARY KEY
           CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  dish   TEXT NOT NULL
           CHECK (length(dish) BETWEEN 1 AND 60 AND dish = trim(dish)),
  via    TEXT NOT NULL CHECK (via IN ('phone', 'voice', 'wall')),
  set_by TEXT REFERENCES users(id),
  set_at TEXT NOT NULL,
  CHECK ((via = 'wall') = (set_by IS NULL))
);

INSERT INTO grocery_dinners_new (day, dish, via, set_by, set_at)
  SELECT day, dish, via, set_by, set_at FROM grocery_dinners;

DROP TABLE grocery_dinners;
ALTER TABLE grocery_dinners_new RENAME TO grocery_dinners;

COMMIT;

PRAGMA foreign_keys = ON;
