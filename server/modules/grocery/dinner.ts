/**
 * DINNER: ONE LINE A DAY (run ISA wall-kit F10, ISC-91 to
 * ISC-94; Alex, Q14: "One line a day").
 *
 * A dinner is shared, like the grocery list it rides: one row per house day
 * (`grocery_dinners`), for the whole family. It is set in two ways only:
 *
 * - typed on a signed-in phone by a parent (the parents' wall settings,
 *   `PUT /dinner/:day`, `DELETE /dinner/:day`; a parent's own agent reaches
 *   the same routes through `grocery:keeper`, as every grown-up route allows);
 * - said to Pat, "Hey Pat, dinner tonight is tacos": Home Assistant calls
 *   `POST /dinner/voice` with Pat's own house account's token. That route is
 *   one of Pat's voice doors and calls their one gate first (`patDoor` in
 *   `server/lib/pat.ts`): Pat's named token holding exactly her scopes, from
 *   the wall's own networks, never through the public door. A parent's own
 *   agent sets dinner through the parents' routes above instead.
 *
 * Today and the next seven days may be set; a day gone by or past that is
 * refused. The wall reads the same window in its panel block (`dinner`), and
 * a day with no row is simply absent, so a day with no dinner says nothing
 * about dinner and yesterday's line is never today's (the panel counts from
 * its own instant, and the wall's one day rule, `todaysPanel`, withholds the
 * field from a panel held from another house day).
 *
 * Every write is audited in its handler; the audit row names the day and how
 * it was set, never the dish.
 */
import type { DB } from '../../db.ts';
import { audit } from '../../audit.ts';
import { agentPerson } from '../../actor.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { patDoor } from '../../lib/pat.ts';
import { isDemoMode } from '../../demo/index.ts';
import { now } from '../../lib/ids.ts';
import { encodeMarker } from '../../lib/marker.ts';
import { exactKeys, markerRowsByLine, remapUser, validDay, validIso } from '../../lib/restore.ts';
import type { Ctx, ExportFile, PanelApiCtx, RestorePeople, Route, ViewCtx } from '../../module.ts';
import { inNets } from '../../lib/nets.ts';
import { nameFor, namePeople } from '../../lib/guests.ts';
import { houseTimeZone } from '../calendar/time.ts';
import { addPersonItem, addWallItem, listedNorms, norm } from './wall-item.ts';

/** The days a dinner may be set for: today and the next seven (ISC-91). */
export const DINNER_DAYS_AHEAD = 7;
/** The longest line, in characters; the wall's place fits it at its smallest type with an ellipsis past that. */
export const DISH_MAX = 60;
/** How many dishes the phone offers as "had before". */
export const RECENT_DISHES = 8;

export type DinnerVia = 'phone' | 'voice' | 'wall';
/** Who cooks a dinner (005_dinner_board.sql): a family member, everyone, or no one at home. */
export type CookKind = 'person' | 'together' | 'out';
export type DinnerCook = { kind: 'person'; id: string; name: string } | { kind: 'together' } | { kind: 'out' };
/** One thing a dish needs, and whether it is on the grocery list now. */
export type DinnerNeed = { name: string; norm: string; listed: boolean };
/** The days the board shows and "Add all" counts, today first (the wall's WEEK_DAYS). */
export const BOARD_DAYS = 7;
/** The most a dish may remember. */
export const NEEDS_MAX = 18;
/** How many names bought before the board hands the wall's keyboard to suggest from (approved mockup dinner-suggest). */
export const BOUGHT_MAX = 400;
export type GroceryDinner = { day: string; dish: string; cook?: DinnerCook | null };

// ---------------------------------------------------------------- the house day

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** The house day an instant falls on, YYYY-MM-DD, in the family's zone (the calendar's BURROW_TZ rule). */
export function houseDayOf(at: Date): string {
  const zone = houseTimeZone();
  let format = dayFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    dayFormats.set(zone, format);
  }
  return format.format(at);
}

/** A YYYY-MM-DD day `n` days on (or back), by the calendar alone: no clock, no zone, no 24-hour assumption. */
export function addDays(day: string, n: number): string {
  const at = new Date(`${day}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/** Today and the next DINNER_DAYS_AHEAD days, in order. */
export function dinnerWindow(today: string): string[] {
  return Array.from({ length: DINNER_DAYS_AHEAD + 1 }, (_, index) => addDays(today, index));
}

let clock: () => Date = () => new Date();
/** Tests only: the instant the routes read as now. Pass nothing to go back to the real clock. */
/** Today's house day, by the dinner clock (a test may set it). */
export function dinnerToday(): string {
  return houseDayOf(clock());
}

export function setDinnerClock(next?: () => Date): void {
  clock = next ?? (() => new Date());
}

// ---------------------------------------------------------------- the line

const PICTURE = /[\p{Extended_Pictographic}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;
const INVISIBLE = /[\p{Cc}\p{Cf}]/u;

/**
 * One dinner line from what was typed or said: spaces collapsed and trimmed,
 * at least one character and at most DISH_MAX. The kitchen wall has no emoji
 * font, so a picture character is refused in words rather than drawn as an
 * empty box; so is anything invisible.
 */
export function dishText(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('dinner needs a line of words');
  const dish = value.replace(/\s+/g, ' ').trim();
  if (!dish) throw badRequest('dinner needs a line of words');
  if (PICTURE.test(dish)) throw badRequest('dinner is words only: the kitchen wall cannot draw emoji');
  if (INVISIBLE.test(dish)) throw badRequest('dinner is words only');
  // The export writes a dish on its own line beside its `<!-- grocery-dinner:… -->` marker, so a dish may never open a comment.
  if (dish.includes('<!--')) throw badRequest('dinner is words only');
  if ([...dish].length > DISH_MAX) throw badRequest(`dinner is one short line: ${DISH_MAX} letters at most`);
  return dish;
}

/** A dish's name folded for its remembered list: the same dinner, however it was capitalised. */
export function dishKey(dish: string): string {
  return dish.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** One thing a dish needs, by dishText's rules: one short line of words. */
export function needText(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('an item is a line of words');
  try {
    return dishText(value);
  } catch (error) {
    throw badRequest((error as Error).message.replace(/^dinner/, 'an item'));
  }
}

/** A day a dinner may be set for, against today's house day; refused in words otherwise. */
export function dinnerDay(value: unknown, today: string): string {
  if (!validDay(value)) throw badRequest('a dinner day is written YYYY-MM-DD');
  if (value < today) throw badRequest('that day has gone by');
  if (value > addDays(today, DINNER_DAYS_AHEAD)) throw badRequest(`dinner can be set ${DINNER_DAYS_AHEAD} days ahead at most`);
  return value;
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const weekdayOf = (day: string) => new Date(`${day}T00:00:00.000Z`).getUTCDay();

/**
 * The day Pat heard: nothing, "today" or "tonight" is today; "tomorrow" is
 * tomorrow; a weekday's name is the next such day, today included; a
 * YYYY-MM-DD is itself. Each is then held to the window.
 */
export function spokenDay(value: unknown, today: string): string {
  if (value === undefined || value === null || value === '') return today;
  if (typeof value !== 'string') throw badRequest('a dinner day is a word or YYYY-MM-DD');
  const word = value.trim().toLowerCase();
  if (word === 'today' || word === 'tonight') return today;
  if (word === 'tomorrow') return addDays(today, 1);
  const weekday = WEEKDAYS.indexOf(word as (typeof WEEKDAYS)[number]);
  if (weekday !== -1) return addDays(today, (weekday - weekdayOf(today) + 7) % 7);
  return dinnerDay(word, today);
}

/** What Pat says back: "Dinner tonight is tacos." */
export function saidBack(day: string, today: string, dish: string): string {
  const ahead = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const name = WEEKDAYS[weekdayOf(day)]!;
  const when = ahead === 0 ? 'tonight'
    : ahead === 1 ? 'tomorrow'
      : ahead === 7 ? `next ${name[0]!.toUpperCase()}${name.slice(1)}`
        : `on ${name[0]!.toUpperCase()}${name.slice(1)}`;
  return `Dinner ${when} is ${dish}.`;
}

// ---------------------------------------------------------------- the store

/** `set_by` is null only for a dinner written at the kitchen wall, which is no one's (004_dinner_wall.sql). */
type DinnerRow = {
  day: string; dish: string; via: DinnerVia; set_by: string | null; set_at: string;
  /** 005_dinner_board.sql: who cooks; `cook_id` names a person only when `cook` is 'person'. */
  cook?: CookKind | null; cook_id?: string | null;
};
type NeedRow = { dish_key: string; norm_name: string; name: string; position: number; created_at: string };

/** The dinners set for today and the next seven days, by day; a day with none is absent. */
export function dinnersAhead(db: DB, today: string): GroceryDinner[] {
  // guests: filtered by helper: the cook's name goes through nameFor for the bare wall ('')
  const rows = db
    .query<{ day: string; dish: string; cook: CookKind | null; cook_id: string | null; cook_name: string | null }, [string, string]>(
      `SELECT d.day, d.dish, d.cook, d.cook_id, u.name AS cook_name
         FROM grocery_dinners d LEFT JOIN users u ON u.id = d.cook_id
        WHERE d.day >= ? AND d.day <= ? ORDER BY d.day`,
    )
    .all(today, addDays(today, DINNER_DAYS_AHEAD))
    .map(({ day, dish, cook, cook_id, cook_name }): GroceryDinner => {
      // The dinner board's cook rides along only when one is set, so a panel with none reads as it did.
      if (!cook) return { day, dish };
      if (cook === 'person') return cook_id && cook_name ? { day, dish, cook: { kind: 'person', id: cook_id, name: nameFor(db, cook_id, cook_name, '') } } : { day, dish };
      return { day, dish, cook: { kind: cook } };
    });
  if (rows.length === 0 && isDemoMode()) {
    const anyRow = db.query<{ one: number }, []>('SELECT 1 AS one FROM grocery_dinners LIMIT 1').get();
    if (!anyRow) {
      return [
        { day: today, dish: 'Crispy beef tacos with cilantro lime rice' },
        { day: addDays(today, 1), dish: 'Wood-fired margherita pizza night' },
        { day: addDays(today, 2), dish: 'Lemon herb roast chicken and potatoes' },
      ];
    }
  }
  return rows;
}

/** The wall's `dinner` field: the window's dinners, or nothing at all when none is set. */
export function panelDinner(ctx: ViewCtx): GroceryDinner[] | undefined {
  const dinners = dinnersAhead(ctx.db, houseDayOf(ctx.today));
  return dinners.length ? dinners : undefined;
}

/**
 * Writes a day's line and, in the same transaction, `record`: the handler's own
 * audit call (the repo's audit sweep reads `audit(` in each mutating handler).
 */
function writeDinner(db: DB, row: DinnerRow, record: () => void): void {
  db.transaction(() => {
    db.query(
      `INSERT INTO grocery_dinners (day, dish, via, set_by, set_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET dish = excluded.dish, via = excluded.via,
         set_by = excluded.set_by, set_at = excluded.set_at`,
    ).run(row.day, row.dish, row.via, row.set_by, row.set_at);
    record();
  }).immediate();
}

/** Who set it: the signed-in parent, or the person an agent's token is bound to. */
function setter(ctx: Ctx): string {
  return ctx.actor.kind === 'user' ? ctx.actor.user.id : agentPerson(ctx.db, ctx.actor, null);
}

/** What a dish needs, in the order it was remembered. */
export function dishNeeds(db: DB, dish: string): NeedRow[] {
  return db
    .query<NeedRow, [string]>('SELECT dish_key, norm_name, name, position, created_at FROM grocery_dish_needs WHERE dish_key = ? ORDER BY position, norm_name')
    .all(dishKey(dish));
}

/**
 * The names the house has bought before, for the wall keyboard's suggestions
 * (approved mockup var/mockup-dinner-suggest.html): every grocery item ever
 * listed, bought or not, and every dish's needs, each name once, most used
 * first. A name keeps its latest spelling.
 */
export function boughtBefore(db: DB, max = BOUGHT_MAX): string[] {
  const rows = db
    .query<{ norm_name: string; name: string; at: string }, []>(
      `SELECT norm_name, name, created_at AS at FROM grocery_items
       UNION ALL
       SELECT norm_name, name, created_at AS at FROM grocery_dish_needs`,
    )
    .all();
  const tally = new Map<string, { name: string; at: string; uses: number }>();
  for (const { norm_name, name, at } of rows) {
    if (!norm_name || !name.trim()) continue;
    const held = tally.get(norm_name);
    if (!held) tally.set(norm_name, { name: name.trim(), at, uses: 1 });
    else {
      held.uses += 1;
      if (at > held.at) { held.at = at; held.name = name.trim(); }
    }
  }
  return [...tally.values()]
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
    .slice(0, max)
    .map(({ name }) => name);
}

/** The phone's view: the window, each day with its line or none, and the dishes had before. */
function dinnerState(db: DB, today: string, viewer = '') {
  type Held = { day: string; dish: string; via: DinnerVia | null; cook: CookKind | null; cook_id: string | null; cook_name: string | null };
  const set = new Map<string, Held>(
    db
      // guests: filtered by helper: each cook's name goes through nameFor for this viewer (the bare wall is '')
      .query<Held, [string, string]>(
        `SELECT d.day, d.dish, d.via, d.cook, d.cook_id, u.name AS cook_name
           FROM grocery_dinners d LEFT JOIN users u ON u.id = d.cook_id
          WHERE d.day >= ? AND d.day <= ?`,
      )
      .all(today, addDays(today, DINNER_DAYS_AHEAD))
      .map((row) => [row.day, row]),
  );
  // The demo's sample dinners (dinnersAhead), shown in memory only while the house has never set one.
  if (set.size === 0) {
    for (const { day, dish } of dinnersAhead(db, today)) set.set(day, { day, dish, via: null, cook: null, cook_id: null, cook_name: null });
  }
  const listed = listedNorms(db);
  const needsOf = (dish: string): DinnerNeed[] => dishNeeds(db, dish).map(({ name, norm_name }) => ({ name, norm: norm_name, listed: listed.has(norm_name) }));
  const cookOf = (row: Held | undefined): DinnerCook | null =>
    !row?.cook ? null
      : row.cook === 'person' ? (row.cook_id && row.cook_name ? { kind: 'person', id: row.cook_id, name: nameFor(db, row.cook_id, row.cook_name, viewer) } : null)
        : { kind: row.cook };
  const before = db
    .query<{ dish: string }, [string]>('SELECT dish FROM grocery_dinners WHERE day < ? ORDER BY day DESC')
    .all(today)
    .map(({ dish }) => dish);
  const recent: string[] = [];
  const seen = new Set<string>();
  for (const dish of before) {
    const key = dish.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(dish);
    if (recent.length === RECENT_DISHES) break;
  }
  // guests: filtered by helper: SQL role clause, and every name handed out goes through namePeople for this viewer
  const people = namePeople(db, db
    .query<{ id: string; name: string }, []>("SELECT id, name FROM users WHERE role IN ('admin', 'member') AND disabled_at IS NULL ORDER BY sort, name, id")
    .all(), viewer);
  return {
    today,
    people,
    days: dinnerWindow(today).map((day) => {
      const row = set.get(day);
      return { day, dish: row?.dish ?? null, via: row?.via ?? null, cook: cookOf(row), needs: row ? needsOf(row.dish) : [] };
    }),
    recent,
    bought: boughtBefore(db),
  };
}

export type DinnerState = ReturnType<typeof dinnerState>;

/** Whose names the answer is written for: the signed-in person, or no one. */
function viewerOf(ctx: Ctx): string {
  return ctx.actor.kind === 'user' ? ctx.actor.user.id : '';
}

/** The phone's hand on the board: the parent (or the person an agent's token is bound to), audited by `record`. */
function phoneHand(ctx: Ctx, record: BoardHand['record']): BoardHand {
  return { via: 'phone', person: setter(ctx), record };
}

async function boardBody(ctx: Ctx): Promise<Record<string, unknown>> {
  const body = await ctx.body<unknown>();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('the dinner board needs a body');
  return body as Record<string, unknown>;
}

async function objectBody(ctx: Ctx): Promise<Record<string, unknown>> {
  const body = await ctx.body<unknown>();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('dinner needs a line of words');
  return body as Record<string, unknown>;
}

export const dinnerRoutes: Route[] = [
  {
    method: 'GET',
    path: '/dinner',
    scope: 'grocery:read',
    handler: (ctx) => dinnerState(ctx.db, houseDayOf(clock()), viewerOf(ctx)),
  },
  {
    method: 'PUT',
    path: '/dinner/:day',
    scope: 'grocery:write',
    admin: true,
    handler: async (ctx) => {
      const body = await objectBody(ctx);
      const today = houseDayOf(clock());
      const day = dinnerDay(ctx.params.day, today);
      const dish = dishText(body.dish);
      // The day and the way it was set; never the dish.
      writeDinner(ctx.db, { day, dish, via: 'phone', set_by: setter(ctx), set_at: now() },
        () => audit(ctx.db, ctx.actor, 'grocery.dinner.set', day, { via: 'phone' }));
      return dinnerState(ctx.db, today, viewerOf(ctx));
    },
  },
  {
    method: 'DELETE',
    path: '/dinner/:day',
    scope: 'grocery:write',
    admin: true,
    handler: (ctx) => {
      const today = houseDayOf(clock());
      const day = dinnerDay(ctx.params.day, today);
      ctx.db.transaction(() => {
        const cleared = ctx.db.query('DELETE FROM grocery_dinners WHERE day = ?').run(day).changes;
        audit(ctx.db, ctx.actor, 'grocery.dinner.clear', day, { cleared: cleared > 0 });
      }).immediate();
      return dinnerState(ctx.db, today, viewerOf(ctx));
    },
  },
  // The dinner board on a parent's phone (approved mockup dinner-phone v1): the wall's own writes
  // (shopBoard, setCook, changeNeed, shopDay), audited here as the parent; the items they add are theirs.
  {
    method: 'POST',
    path: '/dinner/shop',
    scope: 'grocery:write',
    admin: true,
    handler: (ctx) => {
      const today = houseDayOf(clock());
      const added = shopBoard(ctx.db, today, phoneHand(ctx, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta)));
      return { ...dinnerState(ctx.db, today, viewerOf(ctx)), added };
    },
  },
  {
    method: 'PUT',
    path: '/dinner/:day/cook',
    scope: 'grocery:write',
    admin: true,
    handler: async (ctx) => {
      const body = await boardBody(ctx);
      const today = houseDayOf(clock());
      setCook(ctx.db, dinnerDay(ctx.params.day, today), body, phoneHand(ctx, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta)));
      return dinnerState(ctx.db, today, viewerOf(ctx));
    },
  },
  {
    method: 'POST',
    path: '/dinner/:day/needs',
    scope: 'grocery:write',
    admin: true,
    handler: async (ctx) => {
      const body = await boardBody(ctx);
      const today = houseDayOf(clock());
      changeNeed(ctx.db, dinnerDay(ctx.params.day, today), body.name, true, phoneHand(ctx, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta)));
      return dinnerState(ctx.db, today, viewerOf(ctx));
    },
  },
  {
    method: 'POST',
    path: '/dinner/:day/needs/remove',
    scope: 'grocery:write',
    admin: true,
    handler: async (ctx) => {
      const body = await boardBody(ctx);
      const today = houseDayOf(clock());
      changeNeed(ctx.db, dinnerDay(ctx.params.day, today), body.name, false, phoneHand(ctx, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta)));
      return dinnerState(ctx.db, today, viewerOf(ctx));
    },
  },
  {
    method: 'POST',
    path: '/dinner/:day/shop',
    scope: 'grocery:write',
    admin: true,
    handler: async (ctx) => {
      const body = await boardBody(ctx);
      const today = houseDayOf(clock());
      const added = shopDay(ctx.db, dinnerDay(ctx.params.day, today), body.have, phoneHand(ctx, (action, target, meta) => audit(ctx.db, ctx.actor, action, target, meta)));
      return { ...dinnerState(ctx.db, today, viewerOf(ctx)), added };
    },
  },
  {
    method: 'POST',
    path: '/dinner/voice',
    scope: 'grocery:write',
    handler: async (ctx) => {
      // Pat's voice doors share one gate (server/lib/pat.ts).
      const person = patDoor(ctx);
      const body = await objectBody(ctx);
      const today = houseDayOf(clock());
      const dish = dishText(body.dish);
      const day = spokenDay(body.day, today);
      // The day and the way it was set; never the dish.
      writeDinner(ctx.db, { day, dish, via: 'voice', set_by: person, set_at: now() },
        () => audit(ctx.db, ctx.actor, 'grocery.dinner.set', day, { via: 'voice' }));
      return { day, dish, said: saidBack(day, today, dish) };
    },
  },
];

// ---------------------------------------------------------------- export and restore

export const DINNER_FILE = 'grocery/dinner.md';
const DINNER_KEYS = ['day', 'dish', 'set_at', 'set_by', 'via'];
/** An export from before the dinner board has no cook; from it on, every dinner says who cooks, or null. */
const DINNER_BOARD_KEYS = ['cook', 'cook_by', 'day', 'dish', 'set_at', 'set_by', 'via'];
const NEED_KEYS = ['created_at', 'dish_key', 'name', 'norm_name', 'position'];
const COOK_WORDS: Record<CookKind, string> = { person: '', together: 'everyone, together', out: 'no one: eating out' };

/** `grocery/dinner.md`: every dinner the house has set, by day, each with its marker. None set, no file. */
export function exportDinners(db: DB): ExportFile[] {
  const rows = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<DinnerRow & { cook_by: string | null }, []>(
      `SELECT d.day, d.dish, d.via, u.name AS set_by, d.set_at, d.cook, c.name AS cook_by
         FROM grocery_dinners d LEFT JOIN users u ON u.id = d.set_by LEFT JOIN users c ON c.id = d.cook_id
        ORDER BY d.day`,
    )
    .all();
  const needs = db
    .query<NeedRow, []>('SELECT dish_key, norm_name, name, position, created_at FROM grocery_dish_needs ORDER BY dish_key, position, norm_name')
    .all();
  if (rows.length === 0 && needs.length === 0) return [];
  const inline = (value: string) => value.replace(/\s+/g, ' ').trim();
  const body = rows.map(({ cook, cook_by, ...row }) =>
    `## ${row.day}\n\n${inline(row.dish)}\n\n` +
    `- Set by: ${row.set_by === null ? 'the kitchen wall' : `${inline(row.set_by)}, ${row.via === 'voice' ? 'said to Pat' : 'typed on a phone'}`}\n` +
    (cook ? `- Cooks: ${cook === 'person' ? inline(cook_by ?? '') : COOK_WORDS[cook]}\n` : '') +
    `- Set: ${row.set_at}\n\n` +
    `<!-- grocery-dinner:${encodeMarker({ ...row, cook: cook ?? null, cook_by: cook === 'person' ? cook_by : null })} -->`,
  ).join('\n\n');
  const dishes = [...new Set(needs.map(({ dish_key }) => dish_key))];
  const remembered = dishes.length === 0 ? '' : `\n\n# What each dinner needs\n\n` + dishes.map((dish) =>
    `## ${dish}\n\n` + needs.filter(({ dish_key }) => dish_key === dish).map((need) =>
      `- ${inline(need.name)}\n\n<!-- grocery-dish-need:${encodeMarker(need)} -->`).join('\n\n'),
  ).join('\n\n');
  return [{ path: DINNER_FILE, content: `# Dinner\n\nOne line a day, the family's own record of what was for dinner.\n\n${body}${remembered}\n` }];
}

/** The reader of `exportDinners`: every row checked as a write would check it, before any is written. */
export function readDinners(content: string, people: RestorePeople): DinnerRow[] {
  const rows = markerRowsByLine(content, 'grocery-dinner', (index) => `grocery dinner marker ${index} is malformed`);
  const days = new Set<string>();
  return rows.map((row, index) => {
    const malformed = `grocery dinner marker ${index} is malformed`;
    const board = exactKeys(row, DINNER_BOARD_KEYS);
    if (!(board || exactKeys(row, DINNER_KEYS)) || !validDay(row.day) || typeof row.dish !== 'string'
      || (board && !(row.cook === null || row.cook === 'person' || row.cook === 'together' || row.cook === 'out'))
      || (board && (row.cook === 'person') !== (typeof row.cook_by === 'string'))
      || (board && row.cook !== 'person' && row.cook_by !== null)
      || (row.via !== 'phone' && row.via !== 'voice' && row.via !== 'wall') || !validIso(row.set_at)
      // A wall row names no one; every other row names its person.
      || (row.via === 'wall') !== (row.set_by === null)) {
      throw new Error(malformed);
    }
    let dish: string;
    try {
      dish = dishText(row.dish);
    } catch {
      throw new Error(malformed);
    }
    if (dish !== row.dish || days.has(row.day)) throw new Error(malformed);
    days.add(row.day);
    const setBy = row.via === 'wall' ? null : remapUser(people, row.set_by, malformed);
    if (row.via !== 'wall' && !setBy) throw new Error(malformed);
    const cook = board ? (row.cook as CookKind | null) : null;
    const cookId = cook === 'person' ? remapUser(people, row.cook_by, malformed) : null;
    if (cook === 'person' && !cookId) throw new Error(malformed);
    return { day: row.day, dish, via: row.via, set_by: setBy ?? null, set_at: row.set_at as string, cook, cook_id: cookId ?? null };
  });
}

/** The remembered lists in `grocery/dinner.md`, each checked as a write would check it. */
export function readDishNeeds(content: string): NeedRow[] {
  const rows = markerRowsByLine(content, 'grocery-dish-need', (index) => `grocery dish need marker ${index} is malformed`);
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const malformed = `grocery dish need marker ${index} is malformed`;
    if (!exactKeys(row, NEED_KEYS) || typeof row.dish_key !== 'string' || typeof row.name !== 'string'
      || typeof row.norm_name !== 'string' || !Number.isInteger(row.position) || !validIso(row.created_at)) {
      throw new Error(malformed);
    }
    let name: string;
    try {
      name = needText(row.name);
    } catch {
      throw new Error(malformed);
    }
    const key = `${row.dish_key}\u0000${row.norm_name}`;
    if (name !== row.name || norm(name) !== row.norm_name || !row.dish_key || dishKey(row.dish_key) !== row.dish_key || seen.has(key)) {
      throw new Error(malformed);
    }
    seen.add(key);
    return { dish_key: row.dish_key, norm_name: row.norm_name, name, position: row.position as number, created_at: row.created_at as string };
  });
}

/** Writes rows `readDishNeeds` returned; the caller holds the transaction. */
export function insertDishNeeds(db: DB, rows: readonly NeedRow[]): void {
  for (const row of rows) {
    db.query('INSERT INTO grocery_dish_needs (dish_key, norm_name, name, position, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(row.dish_key, row.norm_name, row.name, row.position, row.created_at);
  }
}

/** Writes rows `readDinners` returned; the caller holds the transaction. */
export function insertDinners(db: DB, rows: readonly DinnerRow[]): void {
  for (const row of rows) {
    db.query('INSERT INTO grocery_dinners (day, dish, via, set_by, set_at, cook, cook_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.day, row.dish, row.via, row.set_by, row.set_at, row.cook ?? null, row.cook_id ?? null);
  }
}

// ---------------------------------------------------------------- the kitchen wall

// ---------------------------------------------------------------- the board's writes

/**
 * Who changes the board, and how it is audited: the kitchen wall (no one's;
 * an item it adds names no person) or a parent on a phone (the items they add
 * are theirs, as on the phone's own grocery list). `record` is the handler's
 * own audit call, run inside each write's transaction.
 */
export type BoardHand = {
  via: 'wall' | 'phone';
  person: string | null;
  record: (action: string, target: string, meta: Record<string, unknown>) => void;
};

/** Puts `names` on the grocery list that are not on it; returns how many it added. The caller holds the transaction. */
function shopNames(db: DB, names: readonly string[], hand: BoardHand): number {
  let added = 0;
  for (const name of names) {
    const put = hand.person
      ? addPersonItem(db, name, hand.person, (action, id) => hand.record(action, id, { user: hand.person }))
      : addWallItem(db, name, null, (action, id) => hand.record(action, id, {}));
    if (put.added) added += 1;
  }
  return added;
}

/** "Add all": what every dinner of the board's days still needs, each once. Returns how many it added. */
export function shopBoard(db: DB, today: string, hand: BoardHand): number {
  return db.transaction(() => {
    const listed = listedNorms(db);
    const wanted = new Map<string, string>();
    const days = db
      .query<{ dish: string }, [string, string]>('SELECT dish FROM grocery_dinners WHERE day >= ? AND day <= ? ORDER BY day')
      .all(today, addDays(today, BOARD_DAYS - 1));
    for (const { dish } of days) {
      for (const need of dishNeeds(db, dish)) if (!listed.has(need.norm_name) && !wanted.has(need.norm_name)) wanted.set(need.norm_name, need.name);
    }
    const count = shopNames(db, [...wanted.values()], hand);
    hand.record('grocery.dinner.shop', today, { via: hand.via, days: BOARD_DAYS, added: count });
    return count;
  }).immediate();
}

/** A day's dinner, which the cook, the shopping and the remembered list all belong to; refused in words when there is none. */
function dinnerOn(db: DB, day: string): { dish: string } {
  const dinner = db.query<{ dish: string }, [string]>('SELECT dish FROM grocery_dinners WHERE day = ?').get(day);
  if (!dinner) throw badRequest('that day has no dinner yet: save one first');
  return dinner;
}

/** Sets or clears who cooks a day's dinner: `{cook: null | 'together' | 'out' | 'person', person?}`. */
export function setCook(db: DB, day: string, body: Record<string, unknown>, hand: BoardHand): void {
  dinnerOn(db, day);
  const cook = body.cook;
  if (cook !== null && cook !== 'person' && cook !== 'together' && cook !== 'out') throw badRequest('a cook is a person, together, out, or no one');
  let person: string | null = null;
  if (cook === 'person') {
    const asked = typeof body.person === 'string' ? body.person : '';
    // guests: returns no other person's name: an id check, and a guest is never a cook (SQL role clause)
    person = db
      .query<{ id: string }, [string]>("SELECT id FROM users WHERE id = ? AND role IN ('admin', 'member') AND disabled_at IS NULL")
      .get(asked)?.id ?? null;
    if (!person) throw badRequest('the cook is one of the family');
  }
  db.transaction(() => {
    db.query('UPDATE grocery_dinners SET cook = ?, cook_id = ? WHERE day = ?').run(cook, person, day);
    hand.record('grocery.dinner.cook', day, { via: hand.via, cook });
  }).immediate();
}

/** Puts what a day's dinner still needs on the grocery list, less what the house has this time (`have`). Returns how many it added. */
export function shopDay(db: DB, day: string, have: unknown, hand: BoardHand): number {
  const dinner = dinnerOn(db, day);
  const kept = new Set(Array.isArray(have) ? have.filter((name): name is string => typeof name === 'string').map(norm) : []);
  return db.transaction(() => {
    const listed = listedNorms(db);
    const count = shopNames(db, dishNeeds(db, dinner.dish).filter((need) => !listed.has(need.norm_name) && !kept.has(need.norm_name)).map(({ name }) => name), hand);
    hand.record('grocery.dinner.shop', day, { via: hand.via, days: 1, added: count });
    return count;
  }).immediate();
}

/** Remembers (`add`) or forgets one thing a day's dish needs; the list is the dish's, so the next time it is on, it is there. */
export function changeNeed(db: DB, day: string, value: unknown, add: boolean, hand: BoardHand): void {
  const dinner = dinnerOn(db, day);
  const name = needText(value);
  const key = dishKey(dinner.dish);
  db.transaction(() => {
    if (add) {
      const held = db.query<{ n: number; last: number | null }, [string]>(
        'SELECT COUNT(*) AS n, MAX(position) AS last FROM grocery_dish_needs WHERE dish_key = ?',
      ).get(key)!;
      const fresh = !db.query('SELECT 1 FROM grocery_dish_needs WHERE dish_key = ? AND norm_name = ?').get(key, norm(name));
      if (fresh && held.n >= NEEDS_MAX) throw badRequest(`a dinner remembers ${NEEDS_MAX} things at most`);
      db.query(
        `INSERT INTO grocery_dish_needs (dish_key, norm_name, name, position, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(dish_key, norm_name) DO NOTHING`,
      ).run(key, norm(name), name, (held.last ?? -1) + 1, now());
      hand.record('grocery.dinner.need.add', day, { via: hand.via });
    } else {
      const forgot = db.query('DELETE FROM grocery_dish_needs WHERE dish_key = ? AND norm_name = ?').run(key, norm(name)).changes;
      hand.record('grocery.dinner.need.remove', day, { via: hand.via, forgot: forgot > 0 });
    }
  }).immediate();
}

/**
 * The wall's dinner week (approved mockup var/mockup-wall-next.html, frame C,
 * Dan 2026-12-15), in place of the family's dry-erase board, and its board
 * (approved mockup var/mockup-dinner-board.html v1, Dan 2026-12-15): read the
 * window with the dishes had before; write or clear a day; say who cooks it;
 * remember what its dish needs; and put what is missing on the grocery list,
 * for one day or the whole board. Anyone at the wall may write, as anyone may
 * write on a board, so no PIN; but only from the house's own network
 * (BURROW_WALL_NETS): anywhere else these routes do not exist. A wall row
 * names no person. `record` audits through the grocery module's panel actor,
 * inside each write's own transaction; no audit names a dish or an item.
 *
 *   GET    /dinner                      the board
 *   PUT    /dinner/:day                 { dish }
 *   DELETE /dinner/:day
 *   PUT    /dinner/:day/cook            { cook: null | 'together' | 'out' | 'person', person? }
 *   POST   /dinner/:day/needs           { name }   remember one more thing the dish needs
 *   POST   /dinner/:day/needs/remove    { name }   forget one
 *   POST   /dinner/:day/shop            { have? }  put the dish's missing things on the list
 *   POST   /dinner/shop                            the same for every dinner on the board
 */
export async function dinnerPanelApi(
  ctx: PanelApiCtx,
  record: (action: string, target: string, meta: Record<string, unknown>) => void,
): Promise<Response | null> {
  const route = /^\/dinner(?:\/([^/]+)(\/cook|\/needs|\/needs\/remove|\/shop)?)?$/.exec(ctx.subPath);
  if (!route) return null;
  const [, rawDay, tail] = route;
  const shopAll = rawDay === 'shop' && !tail;
  const known = (ctx.method === 'GET' && !rawDay)
    || (shopAll && ctx.method === 'POST')
    || (!shopAll && rawDay && !tail && (ctx.method === 'PUT' || ctx.method === 'DELETE'))
    || (rawDay && tail === '/cook' && ctx.method === 'PUT')
    || (rawDay && (tail === '/needs' || tail === '/needs/remove' || tail === '/shop') && ctx.method === 'POST');
  if (!known) return null;
  if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw notFound('no such panel route');
  const today = houseDayOf(clock());
  if (ctx.method === 'GET') return json(dinnerState(ctx.db, today));

  const objectOf = async (message: string) => {
    const body = await ctx.body<unknown>();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest(message);
    return body as Record<string, unknown>;
  };
  const hand: BoardHand = { via: 'wall', person: null, record };

  if (shopAll) {
    const added = shopBoard(ctx.db, today, hand);
    return json({ ...dinnerState(ctx.db, today), added });
  }

  const day = dinnerDay(decodeURIComponent(rawDay!), today);
  if (!tail && ctx.method === 'PUT') {
    const dish = dishText((await objectOf('dinner needs a line of words')).dish);
    // The day and the way it was set; never the dish.
    writeDinner(ctx.db, { day, dish, via: 'wall', set_by: null, set_at: now() },
      () => record('grocery.dinner.set', day, { via: 'wall' }));
    return json(dinnerState(ctx.db, today));
  }
  if (!tail) {
    ctx.db.transaction(() => {
      const cleared = ctx.db.query('DELETE FROM grocery_dinners WHERE day = ?').run(day).changes;
      record('grocery.dinner.clear', day, { via: 'wall', cleared: cleared > 0 });
    }).immediate();
    return json(dinnerState(ctx.db, today));
  }

  // The rest belong to a day's dinner: there must be one to cook, to shop for, or to remember for.
  const body = await objectOf('the dinner board needs a body');
  if (tail === '/cook') setCook(ctx.db, day, body, hand);
  else if (tail === '/shop') {
    const added = shopDay(ctx.db, day, body.have, hand);
    return json({ ...dinnerState(ctx.db, today), added });
  }
  else changeNeed(ctx.db, day, body.name, tail === '/needs', hand);
  return json(dinnerState(ctx.db, today));
}
