/**
 * MIGRATION NAMES HELD FOR THE WALL-BEATS LANES (run ISA
 * wall-kit, foundation A-R1).
 *
 * Several lanes build at once and release one at a time, in any order. The
 * runner applies a migration by its name and skips one already applied
 * (`server/db.ts`), so a lane that ships second must not take the number a
 * lane shipping first already used. Each lane takes exactly the name below
 * for its module and number; `test/wall-beats-foundation.test.ts` refuses a
 * registered migration that takes a held number under another name.
 *
 * This file adds no migration. A lane whose work needs a table not listed here
 * takes the next free number in its module and adds its line here.
 */
export const RESERVED_MIGRATIONS = {
  'calendar/002_wall_events.sql': "lane H: the wall's own events and the adding switch (F7)",
  'calendar/003_countdowns.sql': 'lane D4: countdowns (F4)',
  'calendar/004_sources.sql': "feat/calendar-picker: which of an account's calendars the house shows",
  'pensieve/002_faces.sql': 'lane C: faces and the names a parent lists (F1)',
  'pensieve/003_front.sql': "lane F: the Daily Burrow's night hours (F5)",
  'pensieve/004_motion.sql': "lane F: the kept Live Photo clips, if they need a table (F5)",
  'pensieve/005_face_kinds.sql': 'feat/faces-five-ways: a face from a photo, an upload or a character',
  'grocery/003_dinner.sql': 'lane D10: dinner (F10)',
  'grocery/004_dinner_wall.sql': 'feat/dinner-week: dinner written at the kitchen wall',
  'map/016_look_packs.sql': 'feat/look-packs: a household\'s own look packs (015 went to retiring the Map)',
  'map/017_intercom.sql': 'feat/intercom-discovery: which found Echos the wall can call, and their room names',
  'map/018_tap_sounds.sql': 'feat/tap-sound-settings: whether the wall sounds on a press, which sound, and quiet at night',
  'owlery/004_note.sql': 'lane E: the note board (F6)',
  'tasks/004_pin_wait.sql': 'held: the PIN wait (ISC-125), until Alex decides how it behaves',
  'tasks/005_koin.sql': 'lane G: Burrow Koin (F9)',
  'tasks/006_koin_goals.sql': 'feat/family-turns-koin: the one thing each child is saving for',
} as const;
