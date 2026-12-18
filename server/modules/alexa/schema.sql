-- Alexa lists (Dan, 2026-12-17): the house's Alexa lists kept the same as the
-- Burrow's Groceries and family lists, through Home Assistant's to-do lists.
--
-- `alexa_settings` is a parent's choice, and the only part a restore brings
-- back: whether the sync runs, and which Alexa list is the Groceries (NULL: the
-- one called Grocery or Groceries; 'none': no list is).
CREATE TABLE alexa_settings (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  enabled        INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  grocery_entity TEXT CHECK (grocery_entity IS NULL OR grocery_entity = 'none' OR grocery_entity GLOB 'todo.*'),
  updated_at     TEXT NOT NULL
);

-- Which family list each Alexa list is kept as. Rebuilt by name on the next
-- sync when lost, so it is not exported.
CREATE TABLE alexa_lists (
  entity_id TEXT PRIMARY KEY CHECK (entity_id GLOB 'todo.*'),
  list_id   TEXT NOT NULL UNIQUE REFERENCES lists_lists(id) ON DELETE CASCADE
);

-- One line on both sides: the Burrow's item (a grocery or a family list's),
-- Alexa's uid for it (NULL while an add the Burrow sent waits to be seen, since
-- `sent_at`, in ms), and what the two sides agreed it said and whether it was
-- checked at the last sync. Rebuilt by name when lost, so it is not exported.
CREATE TABLE alexa_items (
  entity_id TEXT NOT NULL CHECK (entity_id GLOB 'todo.*'),
  item_id   TEXT NOT NULL,
  uid       TEXT,
  name      TEXT NOT NULL,
  done      INTEGER NOT NULL CHECK (done IN (0, 1)),
  sent_at   INTEGER,
  PRIMARY KEY (entity_id, item_id)
);

CREATE UNIQUE INDEX alexa_items_uid ON alexa_items (entity_id, uid) WHERE uid IS NOT NULL;
