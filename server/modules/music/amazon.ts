/**
 * AMAZON MUSIC, PLAYED BY ALEXA (approved mockup var/mockup-music-amazon.html, Dan 2026-12-18).
 *
 * Amazon has no API, so the Burrow never talks to Amazon. It finds music two ways and asks an
 * Echo for it in words, exactly as if someone had said it, through Home Assistant's Alexa
 * Devices integration (`alexaMusic` in server/ha.ts):
 *
 * - the family's own Amazon playlists, stations and genres, which a parent types in by the name
 *   the Amazon Music app shows (Settings › The House › Amazon Music); and
 * - anything Browse or search found in Music Assistant's catalogue (Spotify's): a song, an album
 *   or an artist. Playlists and stations from there are never sent: Alexa can't find
 *   Spotify's or SiriusXM's by name.
 *
 * Every sentence is built here from a fixed pattern ("play the album X by Y on Amazon Music"),
 * from words the server itself holds: a parent's pick, or an item a Browse or search answer
 * offered in the last hour (`offerAlexa`), or one already in the wall's Jump back in. The words
 * a request carries are never used. Names lose bracketed notes, "- Remastered" tails and every
 * character but letters, digits, spaces, apostrophes and full stops.
 *
 * Alexa plays in one Echo at a time. The Echos are the ones Home Assistant has (the intercom's
 * list, named as a parent named them there). What the Echo then plays can't be read back, so the
 * card shows what was asked for (`alexaNow`), kept in memory until something else is played
 * from the Burrow or four hours pass.
 */
import type { DB } from '../../db.ts';
import { ALEXA_MUSIC_SENTENCE, HA_ALEXA_COMMANDS, type HAAlexaCommand, type HomeAssistantClient } from '../../ha.ts';
import { badRequest, HttpError } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { exactKeys } from '../../lib/restore.ts';
import { intercomPage } from '../map/intercom.ts';
import type { MusicItem } from './store.ts';

export const AMAZON_MIGRATION = { name: 'music-amazon', sql: `
  CREATE TABLE music_amazon_picks (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('playlist','station','genre')),
    sort INTEGER NOT NULL,
    added_at TEXT NOT NULL
  );
  CREATE TABLE music_amazon_setup (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    on_wall INTEGER NOT NULL CHECK (on_wall IN (0, 1))
  );
` };

export type AmazonKind = 'playlist' | 'station' | 'genre';
export const AMAZON_KINDS: readonly AmazonKind[] = ['playlist', 'station', 'genre'];
/** The most picks a parent keeps, and a pick's longest name. */
export const AMAZON_PICKS_MAX = 40;
export const AMAZON_NAME_MAX = 80;
/** How long the card shows what Alexa was asked for. */
export const ALEXA_NOW_MS = 4 * 60 * 60_000;

export type AmazonPick = { id: number; name: string; kind: AmazonKind };
export type AmazonEcho = { id: string; name: string };
export type AlexaNow = { echo: string; echo_name: string; item: MusicItem; paused: boolean; at: string };

/** A parent's pick as Browse shows it: Alexa's own id scheme, so it can never be sent to Music Assistant. */
export function pickItem(pick: AmazonPick): MusicItem {
  return {
    id: `alexa://${pick.kind === 'playlist' ? 'playlist' : 'radio'}/${pick.id}`,
    type: pick.kind === 'playlist' ? 'playlist' : 'radio',
    title: pick.name,
    subtitle: pick.kind === 'playlist' ? 'Amazon playlist' : pick.kind === 'station' ? 'Amazon station' : 'Amazon genre',
    art: null,
    via: 'alexa',
  };
}
export const isAlexaId = (id: string) => /^alexa:\/\//.test(id);

/** A name as Alexa should hear it: no bracketed notes or "- Remastered" tails, only plain words. */
export function spokenName(raw: string): string {
  const words = raw
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .split(/\s[-–—]\s/)[0]!
    .replace(/&/g, ' and ')
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}' .]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...words].slice(0, AMAZON_NAME_MAX).join('').trim();
}
const hasWord = (text: string) => /[\p{L}\p{N}]/u.test(text);
const firstArtist = (subtitle: string) => spokenName(subtitle.split(',')[0] ?? '');

/** The sentence an Echo hears for one item, or null when Alexa could not be asked for it. */
export function amazonSentence(item: MusicItem, kind: AmazonKind | null, shuffle = false): string | null {
  const name = spokenName(item.title);
  if (!hasWord(name)) return null;
  const by = firstArtist(item.subtitle);
  const verb = shuffle ? 'shuffle' : 'play';
  let sentence: string | null = null;
  if (kind === 'playlist') sentence = `${verb} the playlist ${name} on Amazon Music`;
  else if (kind === 'station') sentence = `play the ${name} station on Amazon Music`;
  else if (kind === 'genre') sentence = `play ${name} music on Amazon Music`;
  else if (item.type === 'track') sentence = hasWord(by) ? `play ${name} by ${by} on Amazon Music` : `play ${name} on Amazon Music`;
  else if (item.type === 'album') sentence = hasWord(by) ? `${verb} the album ${name} by ${by} on Amazon Music` : `${verb} the album ${name} on Amazon Music`;
  else if (item.type === 'artist') sentence = `${verb} songs by ${name} on Amazon Music`;
  return sentence && ALEXA_MUSIC_SENTENCE.test(sentence) ? sentence : null;
}

// ---- items Browse and search offered: the only catalogue words a sentence is built from ----

const OFFERED_MS = 60 * 60_000;
const OFFERED_MAX = 4000;
const offered = new Map<string, { at: number; item: MusicItem }>();
/** Remember what a Browse or search answer showed, so a later "Ask Alexa" uses the server's own words. */
export function offerAlexa(items: readonly MusicItem[], at = Date.now()): void {
  for (const item of items) {
    if (item.type !== 'track' && item.type !== 'album' && item.type !== 'artist') continue;
    offered.delete(item.id);
    offered.set(item.id, { at, item: { ...item, via: undefined } });
  }
  while (offered.size > OFFERED_MAX) offered.delete(offered.keys().next().value!);
}
function offeredItem(id: string, at = Date.now()): MusicItem | null {
  const kept = offered.get(id);
  return kept && at - kept.at < OFFERED_MS ? kept.item : null;
}
export function forgetOffered(): void { offered.clear(); }

// ---- the parent's picks ----

export function amazonOn(db: DB): boolean {
  return db.query<{ on_wall: number }, []>('SELECT on_wall FROM music_amazon_setup WHERE id = 1').get()?.on_wall === 1;
}
export function amazonPicks(db: DB): AmazonPick[] {
  return db.query<AmazonPick, []>('SELECT id, name, kind FROM music_amazon_picks ORDER BY sort, id').all();
}
export function setAmazonOn(db: DB, on: boolean): void {
  db.query('INSERT INTO music_amazon_setup VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET on_wall = excluded.on_wall').run(on ? 1 : 0);
}
/** A pick's name as typed: one line, spaces folded, at most AMAZON_NAME_MAX letters, and Alexa must be able to say it. */
export function pickName(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('Type the name as the Amazon Music app shows it.');
  const name = [...value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, AMAZON_NAME_MAX).join('').trim();
  if (!hasWord(spokenName(name))) throw badRequest('Type the name as the Amazon Music app shows it.');
  return name;
}
export function pickKind(value: unknown): AmazonKind {
  if (typeof value !== 'string' || !(AMAZON_KINDS as readonly string[]).includes(value)) throw badRequest('Choose Playlist, Station or Genre.');
  return value as AmazonKind;
}
export function addPick(db: DB, name: string, kind: AmazonKind): AmazonPick {
  return db.transaction(() => {
    const count = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM music_amazon_picks').get()!.n;
    if (count >= AMAZON_PICKS_MAX) throw badRequest(`Keep at most ${AMAZON_PICKS_MAX}. Take one off first.`);
    const same = db.query<{ id: number }, [string, string]>('SELECT id FROM music_amazon_picks WHERE lower(name) = lower(?) AND kind = ?').get(name, kind);
    if (same) throw badRequest('That one is already on the list.');
    const sort = db.query<{ s: number | null }, []>('SELECT MAX(sort) AS s FROM music_amazon_picks').get()!.s ?? 0;
    const id = Number(db.query('INSERT INTO music_amazon_picks (name, kind, sort, added_at) VALUES (?, ?, ?, ?)').run(name, kind, sort + 1, now()).lastInsertRowid);
    return { id, name, kind };
  }).immediate();
}
export function removePick(db: DB, id: number): boolean {
  return db.query('DELETE FROM music_amazon_picks WHERE id = ?').run(id).changes > 0;
}
function pickById(db: DB, id: number): AmazonPick | null {
  return db.query<AmazonPick, [number]>('SELECT id, name, kind FROM music_amazon_picks WHERE id = ?').get(id) ?? null;
}

// ---- the Echos ----

/** The Echos Alexa can play in: every one Home Assistant has, named as a parent named it for the intercom. */
export function amazonEchos(db: DB, ha: HomeAssistantClient | undefined): AmazonEcho[] {
  const page = intercomPage(db, ha);
  return page.echos.filter((echo) => !echo.gone).map((echo) => ({ id: echo.entity_id, name: echo.name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
/** The Echo a play goes to when none is chosen: the one named like the wall's own room, or the first. */
export function homeEcho(echos: readonly AmazonEcho[], room: string | undefined): string | null {
  const wanted = room?.trim().toLowerCase();
  return (wanted ? echos.find((echo) => echo.name.trim().toLowerCase() === wanted) : undefined)?.id ?? echos[0]?.id ?? null;
}

// ---- what Alexa was last asked for ----

let current: AlexaNow | null = null;
export function alexaNow(at = Date.now()): AlexaNow | null {
  if (current && at - Date.parse(current.at) >= ALEXA_NOW_MS) current = null;
  return current;
}
/** Something else was played from the Burrow: the card stops showing Alexa's. */
export function forgetAlexaNow(): void { current = null; }

// ---- asking ----

export type AlexaAsk = { item?: unknown; echo?: unknown; shuffle?: unknown };
export type AlexaAnswer = { ok: true; item: MusicItem; echo: string; echo_name: string; sentence: string } | { ok: false; message: string };

/** The item a request names, in the server's own words: a parent's pick, an offered item, or one the wall played before. */
export function resolveAsk(db: DB, raw: unknown, played: readonly MusicItem[] = []): { item: MusicItem; kind: AmazonKind | null } {
  const ask = raw as { id?: unknown } | null;
  const id = typeof ask?.id === 'string' && ask.id.length <= 200 ? ask.id : null;
  if (!id) throw badRequest('Choose something for Alexa to play.');
  const pick = /^alexa:\/\/(?:playlist|radio)\/([1-9][0-9]{0,9})$/.exec(id);
  if (pick) {
    const found = pickById(db, Number(pick[1]));
    if (!found) throw badRequest('That Amazon pick is no longer on the list.');
    return { item: pickItem(found), kind: found.kind };
  }
  const item = offeredItem(id) ?? played.find((p) => p.id === id && p.via === 'alexa') ?? null;
  if (!item) throw badRequest('Find it again in Browse or search, then ask Alexa.');
  return { item: { ...item, via: 'alexa' }, kind: null };
}

function echoOf(echos: readonly AmazonEcho[], raw: unknown): AmazonEcho {
  const echo = echos.find((e) => e.id === raw);
  if (!echo) throw badRequest('Choose an Echo for Alexa to play in.');
  return echo;
}

/** Ask an Echo for one item. The answer says what was asked, never whether Alexa found it. */
export async function askAlexa(db: DB, ha: HomeAssistantClient | undefined, actor: string, body: AlexaAsk, played: readonly MusicItem[] = [], trying = false): Promise<AlexaAnswer> {
  if (!trying && !amazonOn(db)) throw badRequest('Amazon Music is turned off. A parent can turn it on in Settings.');
  if (body.shuffle !== undefined && typeof body.shuffle !== 'boolean') throw badRequest('Choose Play or Shuffle.');
  const { item, kind } = resolveAsk(db, body.item, played);
  if (!ha) throw new HttpError(503, 'The house is not connected, so Alexa can’t be asked.');
  const echo = echoOf(amazonEchos(db, ha), body.echo);
  const sentence = amazonSentence(item, kind, body.shuffle === true);
  if (!sentence) throw badRequest('Alexa can’t be asked for that one by name.');
  let result;
  try { result = await ha.alexaMusic(actor, echo.id, sentence); } catch { result = null; }
  if (!result?.ok) return { ok: false, message: `${echo.name} didn’t answer. Try again.` };
  current = { echo: echo.id, echo_name: echo.name, item, paused: false, at: new Date().toISOString() };
  return { ok: true, item, echo: echo.id, echo_name: echo.name, sentence };
}

export const ALEXA_CONTROLS = ['pause', 'resume', 'next', 'previous', 'volume_up', 'volume_down', 'stop'] as const satisfies readonly HAAlexaCommand[];
export type AlexaControl = typeof ALEXA_CONTROLS[number];

/** One of the card's controls, said to an Echo. */
export async function controlAlexa(db: DB, ha: HomeAssistantClient | undefined, actor: string, raw: unknown): Promise<{ ok: boolean; message: string; now: AlexaNow | null }> {
  const body = raw as { echo?: unknown; action?: unknown } | null;
  if (typeof body?.action !== 'string' || !(ALEXA_CONTROLS as readonly string[]).includes(body.action) || !Object.hasOwn(HA_ALEXA_COMMANDS, body.action)) throw badRequest('That control is not for Alexa.');
  if (!ha) throw new HttpError(503, 'The house is not connected, so Alexa can’t be asked.');
  const action = body.action as AlexaControl;
  const echo = echoOf(amazonEchos(db, ha), body.echo);
  let ok = false;
  try { ok = (await ha.alexaCommand(actor, echo.id, action)).ok; } catch { ok = false; }
  if (ok && current?.echo === echo.id) {
    if (action === 'pause') current = { ...current, paused: true };
    else if (action === 'resume') current = { ...current, paused: false };
    else if (action === 'stop') current = null;
  }
  return { ok, message: ok ? '' : `${echo.name} didn’t answer. Try again.`, now: alexaNow() };
}

/** What Browse and the phone need to show Amazon Music. */
export function amazonView(db: DB, ha: HomeAssistantClient | undefined, homeRoom: string | undefined) {
  const on = amazonOn(db);
  if (!on) return { on, connected: !!ha, echos: [] as AmazonEcho[], home: null, picks: [] as MusicItem[], now: null };
  const echos = amazonEchos(db, ha);
  return { on, connected: !!ha && ha.getSync().last_success !== null, echos, home: homeEcho(echos, homeRoom), picks: amazonPicks(db).map(pickItem), now: alexaNow() };
}

// ---- export and restore: music/amazon.json ----

export const AMAZON_EXPORT_FILE = 'amazon.json';
export function exportAmazon(db: DB): { on: boolean; picks: { name: string; kind: AmazonKind }[] } | null {
  const setup = db.query<{ on_wall: number }, []>('SELECT on_wall FROM music_amazon_setup WHERE id = 1').get();
  const picks = amazonPicks(db).map(({ name, kind }) => ({ name, kind }));
  if (!setup && !picks.length) return null;
  return { on: setup?.on_wall === 1, picks };
}
export function restoreAmazon(db: DB, raw: unknown): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !exactKeys(raw as Record<string, unknown>, ['on', 'picks'])) throw new Error('music/amazon.json is malformed');
  const { on, picks } = raw as { on: unknown; picks: unknown };
  if (typeof on !== 'boolean' || !Array.isArray(picks) || picks.length > AMAZON_PICKS_MAX) throw new Error('music/amazon.json is malformed');
  setAmazonOn(db, on);
  picks.forEach((row, index) => {
    if (!row || typeof row !== 'object' || !exactKeys(row as Record<string, unknown>, ['name', 'kind'])) throw new Error(`music/amazon.json row ${index} is malformed`);
    const r = row as { name: unknown; kind: unknown };
    db.query('INSERT INTO music_amazon_picks (name, kind, sort, added_at) VALUES (?, ?, ?, ?)').run(pickName(r.name), pickKind(r.kind), index + 1, now());
  });
}
