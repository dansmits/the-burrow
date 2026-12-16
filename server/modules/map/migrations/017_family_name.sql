-- The family's surname (Settings › Household › Family name): one row for the
-- house, the name at the top of every page. BURROW_FAMILY_NAME, when set,
-- wins over it; a parent sets this row on first sign-in when neither is set.
CREATE TABLE IF NOT EXISTS map_family_name (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  surname    TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);
