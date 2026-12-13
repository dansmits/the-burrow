-- The house's look (Wall settings → Theme): one row for the whole house.
-- choice is a HOUSE_THEME_CHOICES word (shared/themes.ts); christmas_look a LOOKS id.
CREATE TABLE IF NOT EXISTS map_look (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  choice         TEXT    NOT NULL,
  christmas_look TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL
);
