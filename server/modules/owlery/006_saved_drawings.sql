-- Saved family drawings from the kitchen wall note board.
-- Belongs to the house: no column names a person.
CREATE TABLE IF NOT EXISTS owlery_note_saved (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  strokes    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
