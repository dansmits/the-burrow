-- The dinner board (approved mockup var/mockup-dinner-board.html v1, Dan
-- 2026-12-15): who cooks each dinner, and what each dish needs from the store.
--
-- `cook` is optional and lives on the day's dinner row, so clearing a dinner
-- clears its cook: a family member (`person`, with `cook_id`), everyone
-- (`together`), or no one at home (`out`). Only a person names an id.
--
-- `grocery_dish_needs` is what a dish takes, remembered by the dish's name
-- folded to lower case (`dish_key`), so the next time the same dinner comes
-- round the board already knows. It is the family's own list, shared.

ALTER TABLE grocery_dinners ADD COLUMN cook TEXT
  CHECK (cook IN ('person', 'together', 'out'));
ALTER TABLE grocery_dinners ADD COLUMN cook_id TEXT REFERENCES users(id)
  CHECK ((cook IS 'person') = (cook_id IS NOT NULL));

CREATE TABLE grocery_dish_needs (
  dish_key   TEXT NOT NULL CHECK (length(dish_key) BETWEEN 1 AND 60 AND dish_key = lower(trim(dish_key))),
  norm_name  TEXT NOT NULL CHECK (length(norm_name) BETWEEN 1 AND 60),
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60 AND name = trim(name)),
  position   INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (dish_key, norm_name)
);
