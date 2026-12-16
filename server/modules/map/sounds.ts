/**
 * The wall's tap sounds, set in Settings › The screen › Tap sounds (approved mockup
 * var/mockup-tap-sounds.html): whether the wall sounds at all, which sound it
 * makes, and whether it keeps quiet in the night hours. One row for the house,
 * carried to the wall on the Map's panel block, so the wall picks a change up
 * at its next read without anyone touching it. The sounds themselves are
 * synthesized on the wall (client/src/wall/sound.ts).
 */
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys, fileText, validIso } from '../../lib/restore.ts';
import type { ExportFile, Route } from '../../module.ts';

export const SOUNDS_MIGRATION = {
  name: 'map/018_tap_sounds.sql',
  sql: `CREATE TABLE IF NOT EXISTS map_tap_sounds (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  on_wall        INTEGER NOT NULL CHECK (on_wall IN (0, 1)),
  voice          TEXT NOT NULL CHECK (voice IN ('look', 'click', 'hud', 'yard', 'chime')),
  quiet_at_night INTEGER NOT NULL CHECK (quiet_at_night IN (0, 1)),
  updated_at     TEXT NOT NULL
);`,
};

export const SOUNDS_EXPORT_PATH = 'map/sounds.json';

/** "look" follows the look the house wears; the others pin one sound for every look. */
export const TAP_SOUND_VOICES = ['look', 'click', 'hud', 'yard', 'chime'] as const;
export type TapSoundVoice = typeof TAP_SOUND_VOICES[number];
export type TapSounds = { on: boolean; voice: TapSoundVoice; quiet_at_night: boolean };

/** A house that never set them sounds as the wall always has: on, in the look's own voice, day and night. */
export const DEFAULT_TAP_SOUNDS: TapSounds = { on: true, voice: 'look', quiet_at_night: false };

const isVoice = (value: unknown): value is TapSoundVoice => typeof value === 'string' && (TAP_SOUND_VOICES as readonly string[]).includes(value);

type SoundsRow = { on_wall: number; voice: string; quiet_at_night: number; updated_at: string };

function row(db: DB): SoundsRow | null {
  return db.query<SoundsRow, []>('SELECT on_wall, voice, quiet_at_night, updated_at FROM map_tap_sounds WHERE id = 1').get();
}

export function readSounds(db: DB): TapSounds {
  const kept = row(db);
  if (!kept) return { ...DEFAULT_TAP_SOUNDS };
  return { on: kept.on_wall === 1, voice: isVoice(kept.voice) ? kept.voice : 'look', quiet_at_night: kept.quiet_at_night === 1 };
}

function writeSounds(db: DB, sounds: TapSounds, at: string = now()): void {
  db.run(
    `INSERT INTO map_tap_sounds (id, on_wall, voice, quiet_at_night, updated_at) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET on_wall = excluded.on_wall, voice = excluded.voice,
       quiet_at_night = excluded.quiet_at_night, updated_at = excluded.updated_at`,
    [Number(sounds.on), sounds.voice, Number(sounds.quiet_at_night), at],
  );
}

/**
 * A change from the settings page: any of the three, the rest kept. Each tap
 * on the page saves one, so a page never sends back a stale other two.
 */
export function changedSounds(old: TapSounds, raw: unknown): TapSounds {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest('tap sounds must be an object');
  const body = raw as Record<string, unknown>;
  const known = ['on', 'voice', 'quiet_at_night'];
  const extra = Object.keys(body).find((key) => !known.includes(key));
  if (extra) throw badRequest(`tap sounds do not have ${extra}`);
  if (!Object.keys(body).length) throw badRequest('say what changes: on, voice or quiet_at_night');
  if (body.on !== undefined && typeof body.on !== 'boolean') throw badRequest('on must be true or false');
  if (body.quiet_at_night !== undefined && typeof body.quiet_at_night !== 'boolean') throw badRequest('quiet_at_night must be true or false');
  if (body.voice !== undefined && !isVoice(body.voice)) throw badRequest(`voice must be one of ${TAP_SOUND_VOICES.join(', ')}`);
  return {
    on: (body.on as boolean | undefined) ?? old.on,
    voice: (body.voice as TapSoundVoice | undefined) ?? old.voice,
    quiet_at_night: (body.quiet_at_night as boolean | undefined) ?? old.quiet_at_night,
  };
}

export const soundsRoutes: Route[] = [
  {
    method: 'GET', path: '/sounds', scope: 'map:read', admin: true,
    handler: (ctx) => readSounds(ctx.db),
  },
  {
    method: 'PUT', path: '/sounds', scope: 'map:write', admin: true,
    handler: async (ctx) => {
      const body = await ctx.body<unknown>();
      const next = changedSounds(readSounds(ctx.db), body);
      writeSounds(ctx.db, next);
      audit(ctx.db, ctx.actor, 'map.sounds', next.voice, { on: next.on, quiet_at_night: next.quiet_at_night });
      return next;
    },
  },
];

/** The export holds the house's choice once a parent has made one. */
export function exportSounds(db: DB): ExportFile[] {
  const kept = row(db);
  if (!kept) return [];
  const sounds = readSounds(db);
  return [{ path: SOUNDS_EXPORT_PATH, content: JSON.stringify({ ...sounds, updated_at: kept.updated_at }, null, 2) + '\n' }];
}

export function restoreSounds(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === SOUNDS_EXPORT_PATH)) return;
  const content = fileText(files, SOUNDS_EXPORT_PATH);
  if (content === undefined) throw new Error(`${SOUNDS_EXPORT_PATH} is not a plain file`);
  const parsed: unknown = JSON.parse(content);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
    || !exactKeys(parsed as Record<string, unknown>, ['on', 'voice', 'quiet_at_night', 'updated_at'])) {
    throw new Error(`${SOUNDS_EXPORT_PATH} must hold exactly on, voice, quiet_at_night and updated_at`);
  }
  const value = parsed as Record<string, unknown>;
  if (typeof value.on !== 'boolean' || typeof value.quiet_at_night !== 'boolean') throw new Error(`${SOUNDS_EXPORT_PATH}: on and quiet_at_night must be true or false`);
  if (!isVoice(value.voice)) throw new Error(`${SOUNDS_EXPORT_PATH}: voice is not a tap sound`);
  if (typeof value.updated_at !== 'string' || !validIso(value.updated_at)) throw new Error(`${SOUNDS_EXPORT_PATH}: updated_at is not a time`);
  writeSounds(db, { on: value.on, voice: value.voice, quiet_at_night: value.quiet_at_night }, value.updated_at);
}
