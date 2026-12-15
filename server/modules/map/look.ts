/**
 * The house's look (Wall settings → Theme), kept by the Map, the module that is
 * the house on the wall: one row, the parents' choice and the Christmas look.
 *
 * The Map answers the app's season hook from it, so the wall, every portal
 * page and the served document all wear the same theme. "Automatic" is read
 * against the house's calendar day (houseDayOf), never the server's.
 */
import type { DB } from '../../db.ts';
import type { ExportFile, Route, SeasonAnswer, SeasonCtx } from '../../module.ts';
import { audit } from '../../audit.ts';
import { badRequest } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys, fileText, validIso } from '../../lib/restore.ts';
import {
  DEFAULT_HOUSE_LOOK, houseSeasonOn, isChristmasLook, isHouseThemeChoice, type HouseLook,
} from '../../../shared/themes.ts';
import { houseDayOf } from './weather.ts';
import { wornPack } from './look-pack.ts';
import { seasonOfTheme } from '../../../shared/christmas.ts';

export const LOOK_EXPORT_PATH = 'map/look.json';

type LookRow = { choice: string; christmas_look: string };

/** The house's look; a house that never chose (or holds a word this build does not know) wears Everyday. */
export function readLook(db: DB): HouseLook {
  const row = db.query<LookRow, []>('SELECT choice, christmas_look FROM map_look WHERE id = 1').get();
  if (!row) return DEFAULT_HOUSE_LOOK;
  return {
    choice: isHouseThemeChoice(row.choice) ? row.choice : DEFAULT_HOUSE_LOOK.choice,
    christmasLook: isChristmasLook(row.christmas_look) ? row.christmas_look : DEFAULT_HOUSE_LOOK.christmasLook,
  };
}

export function writeLook(db: DB, look: HouseLook, at: string = now()): void {
  db.run(
    `INSERT INTO map_look (id, choice, christmas_look, updated_at) VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET choice = excluded.choice, christmas_look = excluded.christmas_look, updated_at = excluded.updated_at`,
    [look.choice, look.christmasLook, at],
  );
}

/** A look from a request or an export, or an error naming what is wrong. */
export function parseLook(raw: unknown, where: string): HouseLook {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${where} must be an object`);
  const value = raw as Record<string, unknown>;
  if (!isHouseThemeChoice(value.choice)) throw new Error(`${where}: choice is not a theme the house can wear`);
  if (!isChristmasLook(value.christmas_look)) throw new Error(`${where}: christmas_look is not a Christmas look`);
  return { choice: value.choice, christmasLook: value.christmas_look };
}

/** The season hook: the same theme for every viewer, by the house's day. */
export function lookSeason(ctx: SeasonCtx): SeasonAnswer {
  // A worn look pack wears its base look all year, the way choosing that look would.
  const pack = wornPack(ctx.db);
  const packSeason = pack ? seasonOfTheme(pack.base) : null;
  if (packSeason) return packSeason.theme === packSeason.name ? { name: packSeason.name } : { name: packSeason.name, look: packSeason.theme };
  const season = houseSeasonOn(readLook(ctx.db), houseDayOf(ctx.today));
  return season.theme === season.name ? { name: season.name } : { name: season.name, look: season.theme };
}

/** What the Theme page reads and writes: the choice, the Christmas look, and what today means. */
function lookPage(db: DB) {
  const look = readLook(db);
  const pack = wornPack(db);
  const packSeason = pack ? seasonOfTheme(pack.base) : null;
  return {
    choice: look.choice,
    christmas_look: look.christmasLook,
    today: packSeason ?? houseSeasonOn(look, houseDayOf(new Date())),
    // A worn look pack wears over the choice until it is taken off (look-pack.ts).
    ...(pack && packSeason ? { pack: { id: pack.id, name: pack.name } } : {}),
  };
}

export const lookRoutes: Route[] = [
  {
    method: 'GET',
    path: '/look',
    scope: 'map:read',
    admin: true,
    handler: (ctx) => lookPage(ctx.db),
  },
  {
    method: 'PUT',
    path: '/look',
    scope: 'map:write',
    admin: true,
    handler: async (ctx) => {
      const body = await ctx.body<Record<string, unknown>>();
      let look: HouseLook;
      try {
        look = parseLook(body, 'theme');
      } catch (error) {
        throw badRequest((error as Error).message);
      }
      writeLook(ctx.db, look);
      audit(ctx.db, ctx.actor, 'map.look', look.choice, { christmas_look: look.christmasLook });
      return lookPage(ctx.db);
    },
  },
];

/** The look for the export, once a parent has chosen one (Everyday by default is not a choice to keep). */
export function exportLook(db: DB): ExportFile[] {
  const row = db.query<LookRow & { updated_at: string }, []>('SELECT choice, christmas_look, updated_at FROM map_look WHERE id = 1').get();
  if (!row) return [];
  const kept = { choice: row.choice, christmas_look: row.christmas_look, updated_at: row.updated_at };
  return [{ path: LOOK_EXPORT_PATH, content: JSON.stringify(kept, null, 2) + '\n' }];
}

/** Bring the look back from its export file; no file is a house that never chose. */
export function restoreLook(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === LOOK_EXPORT_PATH)) return;
  const content = fileText(files, LOOK_EXPORT_PATH);
  if (content === undefined) throw new Error(`${LOOK_EXPORT_PATH} is not a plain file`);
  const parsed: unknown = JSON.parse(content);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
    || !exactKeys(parsed as Record<string, unknown>, ['choice', 'christmas_look', 'updated_at'])) {
    throw new Error(`${LOOK_EXPORT_PATH} must hold exactly choice, christmas_look and updated_at`);
  }
  const at = (parsed as Record<string, unknown>).updated_at;
  if (typeof at !== 'string' || !validIso(at)) throw new Error(`${LOOK_EXPORT_PATH}: updated_at is not a time`);
  writeLook(db, parseLook(parsed, LOOK_EXPORT_PATH), at);
}
