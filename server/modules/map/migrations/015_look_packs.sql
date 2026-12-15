-- Look packs (docs/LOOK-PACKS.md): a household's own pictures, colours and assistant on a built-in look.
-- tokens, assistant and images are JSON (look-pack.ts holds them to the rules); images name media ids.
-- At most one pack is worn: the partial unique index keeps it to one row.
CREATE TABLE IF NOT EXISTS map_look_packs (
  id           TEXT    PRIMARY KEY,
  name         TEXT    NOT NULL,
  base         TEXT    NOT NULL,
  tokens       TEXT    NOT NULL DEFAULT '{}',
  assistant    TEXT    NOT NULL DEFAULT '{}',
  images       TEXT    NOT NULL DEFAULT '{}',
  worn         INTEGER NOT NULL DEFAULT 0 CHECK (worn IN (0, 1)),
  installed_at TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS map_look_packs_one_worn ON map_look_packs (worn) WHERE worn = 1;
