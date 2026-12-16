# The Burrow

A locally hosted family operating system. Its words for the family's durable record and how it survives the app.

## Language

### Features (The 7 Starter Modules)

**Module**:
One family feature (`owlery`, `grocery`, `calendar`, `music`, `pensieve`, `tasks`, `map`), owning its own shared content and each person's interaction with it.
_Avoid_: app, plugin, section

**Note board** (`owlery`):
The kitchen wall's finger-drawn note (`owlery_note_sheets`). Its family letters and owls were retired on 2026-12-16; it keeps the machine id `owlery`.
_Avoid_: Owlery, letters, mail

**Groceries & Dinner** (`grocery`):
The shared household shopping list (`grocery_items`) and daily dinner line (`grocery_dinners`).

**The Calendar** (`calendar`):
The shared household schedule (`calendar_events`) and countdowns (`calendar_countdowns`, `calendar_countdown_hidden`).

**Music** (`music`):
Shared household favorite tracks and playlists (`music_hearts`) and per-person default room speakers (`music_home_speakers`).

**Photos & The Daily Burrow** (`pensieve`):
On-This-Day family photo memories, face rings (`pensieve_faces`), and the moving-photo broadsheet front page on the kitchen wall. The page is `/photos`; the machine id stays `pensieve`.
_Avoid_: Pensieve

**The House** (`map`):
The house's look (`map_look`), the family's surname (`map_family_name`), the wall's House dashboard of Home Assistant entities (`map_house`), the parents' dinner call, timers, and header weather. The Marauder's Map that once lived here was retired.

**Settings**:
The one page where a parent sets everything (`/settings`), grouped the way the wall is laid out. It replaced the Keeper's Desk (`/admin`) and the kitchen wall settings (`/wall-settings`).
_Avoid_: Keeper's Desk, admin page, wall settings

**Family name**:
The family's surname, shown at the top of every page ("The Rivera"). Set by `BURROW_FAMILY_NAME` or by the first parent to sign in.

### Tasks & Burrow Koin (`tasks`)

**Task**:
A shared piece of family work (`tasks_tasks`), assigned to one or more people with a schedule and optional steps.
_Avoid_: chore, job

**Occurrence**:
One person's task on one due day and one part of that day. Several parts share one day's habit result.

**Mark**:
A dated decision (`tasks_events`) that an occurrence or one of its steps is done or undone. A correction preserves the earlier decision.
_Avoid_: score

**Burrow Koin**:
The household's configurable append-only reward currency ledger (`tasks_koin`). Every earn, hold, spend, give, or take is an immutable row; a child's balance is `SUM(amount)` over their rows.

**Pardon**:
A parent's dated forgiveness (`tasks_pardons`) of a missed due day so that the person's habit streak continues.

**Send-back**:
A parent's dated request to redo an occurrence or a named step, optionally with a short note.

**Part of day**:
Morning, afternoon, or evening. A task without a part is available any time that day.

**Take turns**:
One person does each due day's task, following the parent's chosen roster order.
_Avoid_: shared check

**Each does it**:
Every assigned person does the task independently and keeps their own marks and habit streak.

**Wall session**:
The brief period after a person enters their PIN when the kitchen wall can act as them.

### The durable record

**Export**:
The set of plain files, readable by a person without the app, that holds everything the family would want to keep if The Burrow stopped running.
_Avoid_: backup, dump, snapshot

**Snapshot**:
A verified copy of the live database file, taken while the server runs.
_Avoid_: backup, export

**Restore**:
Rebuilding a working Burrow database from an export alone.
_Avoid_: import, recovery, reload

**Round trip**:
Restoring an export and exporting the result again; the export survives when the second export is byte-identical to the first.
_Avoid_: re-export, regeneration

**Golden export**:
The family's most recent real export, used as the reference a round trip must reproduce.
_Avoid_: fixture, sample export

**Restore drill**:
A rehearsal that restores an export into a throwaway database and proves nothing was lost against the live one.
_Avoid_: restore test, recovery check
