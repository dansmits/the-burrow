/**
 * The family's surname: the name at the top of every page (2026-12-16, Dan:
 * "always be set as the Family Surname which will be setup when the app is
 * deployed as an environment variable or upon first login after deployment").
 *
 * BURROW_FAMILY_NAME, when set, is the name and the page cannot change it.
 * Otherwise a parent sets it, on first sign-in (the app asks while it is
 * unset) or later in Settings › Household › Family name. It is kept by the
 * House module, beside the house's look, so it travels in the export.
 */
import type { DB } from '../../db.ts';
import type { ExportFile, Route } from '../../module.ts';
import { audit } from '../../audit.ts';
import { badRequest } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys, fileText, validIso } from '../../lib/restore.ts';

export const FAMILY_NAME_EXPORT_PATH = 'map/family-name.json';
export const FAMILY_NAME_ENV = 'BURROW_FAMILY_NAME';
/** Long enough for any double-barrelled surname, short enough for the sidebar's wordmark. */
export const FAMILY_NAME_MAX = 30;

/** A usable surname, or null: one line of letters, spaces, apostrophes, hyphens and dots, at most FAMILY_NAME_MAX. */
export function cleanFamilyName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name || Array.from(name).length > FAMILY_NAME_MAX) return null;
  return /^\p{L}[\p{L}\p{M} '’.-]*$/u.test(name) ? name : null;
}

/** The surname set by the deployment, or null. */
export function envFamilyName(env: Record<string, string | undefined> = process.env): string | null {
  return cleanFamilyName(env[FAMILY_NAME_ENV]);
}

function hasTable(db: DB): boolean {
  return db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'map_family_name'").get()!.n > 0;
}

/** The surname a parent saved, or null. */
export function storedFamilyName(db: DB): string | null {
  if (!hasTable(db)) return null;
  return db.query<{ surname: string }, []>('SELECT surname FROM map_family_name WHERE id = 1').get()?.surname ?? null;
}

/** The family's surname: the deployment's, else the one a parent saved, else null (not set yet). */
export function familyName(db: DB, env: Record<string, string | undefined> = process.env): string | null {
  return envFamilyName(env) ?? storedFamilyName(db);
}

export function writeFamilyName(db: DB, surname: string, at: string = now()): void {
  db.run(
    `INSERT INTO map_family_name (id, surname, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET surname = excluded.surname, updated_at = excluded.updated_at`,
    [surname, at],
  );
}

/** What the Family name page reads: the name, and whether the deployment fixed it. */
export type FamilyNamePage = { surname: string | null; from_env: boolean };

function page(db: DB): FamilyNamePage {
  const env = envFamilyName();
  return { surname: env ?? storedFamilyName(db), from_env: env !== null };
}

export const familyNameRoutes: Route[] = [
  {
    method: 'GET',
    path: '/family-name',
    scope: 'map:read',
    admin: true,
    handler: (ctx) => page(ctx.db),
  },
  {
    method: 'PUT',
    path: '/family-name',
    scope: 'map:write',
    admin: true,
    handler: async (ctx) => {
      const body = await ctx.body<Record<string, unknown>>();
      if (envFamilyName()) throw badRequest(`the family name is set by ${FAMILY_NAME_ENV} on the server`);
      const surname = cleanFamilyName(body?.surname);
      if (!surname) throw badRequest(`a family name is one line of letters, at most ${FAMILY_NAME_MAX}`);
      writeFamilyName(ctx.db, surname);
      audit(ctx.db, ctx.actor, 'map.family_name', surname, {});
      return page(ctx.db);
    },
  },
];

/** The saved surname for the export; one set only by the deployment stays in the deployment. */
export function exportFamilyName(db: DB): ExportFile[] {
  if (!hasTable(db)) return [];
  const row = db.query<{ surname: string; updated_at: string }, []>('SELECT surname, updated_at FROM map_family_name WHERE id = 1').get();
  if (!row) return [];
  return [{ path: FAMILY_NAME_EXPORT_PATH, content: JSON.stringify({ surname: row.surname, updated_at: row.updated_at }, null, 2) + '\n' }];
}

/** Bring the surname back from its export file; no file is a house that never saved one. */
export function restoreFamilyName(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === FAMILY_NAME_EXPORT_PATH)) return;
  const content = fileText(files, FAMILY_NAME_EXPORT_PATH);
  if (content === undefined) throw new Error(`${FAMILY_NAME_EXPORT_PATH} is not a plain file`);
  const parsed: unknown = JSON.parse(content);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
    || !exactKeys(parsed as Record<string, unknown>, ['surname', 'updated_at'])) {
    throw new Error(`${FAMILY_NAME_EXPORT_PATH} must hold exactly surname and updated_at`);
  }
  const value = parsed as Record<string, unknown>;
  const surname = cleanFamilyName(value.surname);
  if (!surname) throw new Error(`${FAMILY_NAME_EXPORT_PATH}: surname is not a family name`);
  if (typeof value.updated_at !== 'string' || !validIso(value.updated_at)) throw new Error(`${FAMILY_NAME_EXPORT_PATH}: updated_at is not a time`);
  writeFamilyName(db, surname, value.updated_at);
}
