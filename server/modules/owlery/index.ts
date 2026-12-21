import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BurrowModule, ViewCtx } from '../../module.ts';
import { exportNote, NOTE_ROUTES, notePanelApi, noteView, restoreNote } from './note.ts';

/**
 * THE NOTE BOARD — the family's finger-drawn note on the kitchen wall (note.ts).
 *
 * It keeps the id `owlery` from the days it was the Owlery, the family's
 * letters by owl: its routes (`/api/m/owlery/*`, `/api/panel/m/owlery/*`), its
 * scopes (`owlery:*`) and its export folder (`owlery/`) are what deployed
 * walls, tokens and backups already use. The letters, the owls and their care
 * were retired in `owlery/005_retire_letters.sql`; an export from before still
 * restores its note, and its letter files (`RETIRED_OWLERY_EXPORT_PATHS`) are
 * left unread. It has no door of its own: a parent finds the note in Settings.
 */

/** The Owlery's files in exports written before the letters were retired: accepted, and left unread. */
export const RETIRED_OWLERY_EXPORT_PATHS = ['owlery/letters.md', 'owlery/letters.json', 'owlery/owls.json', 'owlery/care.json'] as const;

/**
 * The retirement of the letters (2026-12-16). Letters, owls and owl care had
 * no screen left to read them, so their tables go. A voice letter's recording
 * stays in `media` until the media sweep finds nothing names it.
 */
const RETIRE_LETTERS_MIGRATION = {
  name: 'owlery/005_retire_letters.sql',
  sql: `DROP TABLE IF EXISTS owlery_care;
DROP TABLE IF EXISTS owlery_letters;
DROP TABLE IF EXISTS owlery_owls;`,
};

export const owlery: BurrowModule = {
  id: 'owlery',
  title: 'Note board',

  migrations: [
    { name: 'owlery/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') },
    { name: 'owlery/002_objects.sql', sql: readFileSync(join(import.meta.dir, '002_objects.sql'), 'utf8') },
    { name: 'owlery/003_care.sql', sql: readFileSync(join(import.meta.dir, '003_care.sql'), 'utf8') },
    // The family's note board on the kitchen wall (note.ts; the name lane E holds in reserved-migrations.ts).
    { name: 'owlery/004_note.sql', sql: readFileSync(join(import.meta.dir, '004_note.sql'), 'utf8') },
    RETIRE_LETTERS_MIGRATION,
    { name: 'owlery/006_saved_drawings.sql', sql: readFileSync(join(import.meta.dir, '006_saved_drawings.sql'), 'utf8') },
  ],

  // A parent's phone: the note board's last cleared note, brought back for a day (note.ts).
  routes: [...NOTE_ROUTES],

  widget: (_ctx: ViewCtx) => ({ quiet: true }),

  // The home board shows the note small.
  panel: (ctx: ViewCtx) => ({ note: noteView(ctx.db) }),
  // The note board's own login-free routes: read it, and the wall's writes (note.ts).
  panelApi: notePanelApi,

  exportContent: (db) => exportNote(db),
  restore: (db, files) => restoreNote(db, files),
};
