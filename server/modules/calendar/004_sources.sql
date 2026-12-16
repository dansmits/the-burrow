-- CALENDAR SOURCES (feat/calendar-picker). Exported as `calendar/sources.json`.
--
-- Every calendar a feed's Google account can see (its calendarList: its own,
-- ones it subscribes to, ones shared with it — a spouse's, a school's), and
-- whether the house shows it. The feed's configured calendar is always shown
-- and is never a row here; a row is an EXTRA calendar a parent ticked in the
-- Keeper, like the check boxes beside "My calendars" in Google Calendar.
--
-- `name` and `color` are Google's, refreshed on every sync; `visible` is the
-- parent's choice and the only thing a sync never changes.
CREATE TABLE calendar_sources (
  feed_id     TEXT NOT NULL REFERENCES calendar_feeds(id),
  calendar_id TEXT NOT NULL CHECK (length(calendar_id) BETWEEN 1 AND 300),
  name        TEXT NOT NULL,
  color       TEXT CHECK (color IS NULL OR color GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]'),
  access_role TEXT,
  visible     INTEGER NOT NULL DEFAULT 0 CHECK (visible IN (0, 1)),
  -- When Google last listed it; NULL for a row restored from an export and not seen since.
  seen_at     TEXT,
  last_error  TEXT,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (feed_id, calendar_id)
);

-- Which calendar a mirrored row came from: NULL for the feed's own calendar,
-- else a `calendar_sources.calendar_id` of the same feed.
ALTER TABLE calendar_events ADD COLUMN source TEXT;
