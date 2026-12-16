/**
 * Whose turn (approved mockup var/mockup-family-page.html, frame A,
 * 2026-12-15): FAMILY's second page lists every chore the children take turns
 * at, with who has it on its next due day (today, when it is due today) and who
 * has it after. Nothing new is stored: a task set to take turns already passes
 * along its roster each due day (turns.ts).
 */
import type { DB } from '../../db.ts';
import { namePeople } from '../../lib/guests.ts';
import { shiftDay } from '../calendar/time.ts';
import { ruleWords } from '../../../shared/tasks-words.ts';
import { family, tasksIn, type Task } from './model.ts';
import { isDue } from './rules.ts';
import { turnFor } from './turns.ts';

/** How far ahead a turn is looked for: past a year, the chore is not coming round. */
const LOOK_AHEAD_DAYS = 400;

export type TurnPerson = { id: string; name: string; glyph: string };
export type TurnRow = { task_id: string; name: string; picture: string; repeat: string; day: string; now: TurnPerson; next: TurnPerson | null };

/** The first day from `from` on which the task is due, or null within the look-ahead. */
function nextDue(task: Task, from: string): string | null {
  let day = from;
  for (let i = 0; i < LOOK_AHEAD_DAYS; i += 1, day = shiftDay(day, 1)) {
    if (isDue(task.rule, task.anchor, day)) return day;
  }
  return null;
}

/** Every live chore that takes turns, by its next due day and then its name. */
export function turnsBoard(db: DB, today: string): TurnRow[] {
  const people = new Map(namePeople(db, family(db), null).map((p) => [p.id, { id: p.id, name: p.name, glyph: p.glyph }]));
  const rows: TurnRow[] = [];
  for (const task of tasksIn(db)) {
    if (task.archived_at || task.mode !== 'turns' || task.rule.freq === 'once' || task.who.length < 2) continue;
    const day = nextDue(task, today);
    if (!day) continue;
    const nowId = turnFor(task, day);
    const now = nowId ? people.get(nowId) : undefined;
    if (!now) continue;
    const after = nextDue(task, shiftDay(day, 1));
    const nextId = after ? turnFor(task, after) : null;
    rows.push({ task_id: task.id, name: task.name, picture: task.picture, repeat: ruleWords(task.rule), day, now, next: (nextId && people.get(nextId)) || null });
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));
}
