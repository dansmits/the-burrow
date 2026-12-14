import { randomUUID } from 'node:crypto';
import { boundedHABytes } from '../../ha.ts';
import { DEMO_MUSIC_PLAYLISTS, DEMO_TRACKS, isMusicDemo } from '../../demo/index.ts';
import { badRequest, HttpError, tooMany } from '../../lib/http.ts';
import { normalizeLine } from '../../lib/text.ts';
import { MUSIC_ART_PATH, musicArtwork, musicIdType, normalizeMusicId } from '../../lib/music-identity.ts';
import { musicItem, type MusicItem } from './store.ts';

/**
 * MUSIC ASSISTANT'S OWN BROWSE (Dan, 2026-12-14: "list that and then be able to click through
 * the various areas and add a search function as well").
 *
 * Home Assistant's media browser shows only Music Assistant's library, plus Home Assistant's own
 * media sources (announcements, cameras) that must never reach the wall. Every provider's own
 * Browse (Spotify's Genres & Moods, SiriusXM's channels) is only on Music Assistant's API, read
 * here with `BURROW_MUSIC_ASSISTANT_URL` and `_TOKEN`. Reads only: playing still goes through
 * Home Assistant's `music_assistant.play_media`, which `ha.ts` lets name a Music Assistant item
 * and nothing else.
 */

export type MusicEntry =
  | { kind: 'folder'; path: string; title: string; subtitle: string; art: string | null }
  | { kind: 'item'; item: MusicItem; genres: string[] };
/** One Browse level. Its name is the entry the page opened, so the page keeps it. */
export type MusicFolder = { path: string; entries: MusicEntry[]; genres: string[]; message: string | null };
export type MusicOpened = { id: string; songs: MusicItem[]; entries: MusicEntry[]; message: string | null };
export type MusicSearchSections = { songs: MusicItem[]; artists: MusicItem[]; albums: MusicItem[]; playlists: MusicItem[]; radio: MusicItem[] };

type Direct = { origin: string; token: string; fetch: typeof fetch };
let injected: Direct | null = null;
/** Tests point the Browse at a fake Music Assistant; `null` goes back to the environment. */
export function configureMusicAssistant(direct: Direct | null): void { injected = direct; folders.clear(); times.clear(); }

/** Music Assistant's API, when the house has given its address and a token; otherwise `null`. */
export function musicAssistant(): Direct | null {
  if (injected) return injected;
  const raw = process.env.BURROW_MUSIC_ASSISTANT_URL?.trim(); const token = process.env.BURROW_MUSIC_ASSISTANT_TOKEN?.trim();
  if (!raw || !token) return null;
  let url: URL; try { url = new URL(raw); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
  return { origin: url.origin, token, fetch };
}

/** Browse works with Music Assistant's API, or with the in-memory demo when no house is connected. */
export const musicBrowseAvailable = (): boolean => !!musicAssistant() || isMusicDemo();

async function command(direct: Direct, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const response = await direct.fetch(new URL('/api', direct.origin), {
    method: 'POST', redirect: 'error', headers: { authorization: `Bearer ${direct.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message_id: randomUUID(), command: name, args }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Music Assistant answered ${response.status}`);
  // MA's HTTP /api returns the command's result itself (see map/music.ts); a SiriusXM line-up is about 1 MB.
  return JSON.parse(new TextDecoder().decode(await boundedHABytes(response, 8 * 1024 * 1024)));
}

const unavailable = () => new HttpError(503, 'The music library is unavailable. Try again in a moment.');
const notConnected = 'Browse needs the Music Assistant address and token. Ask a parent to add them.';

// Twelve reads in ten seconds per person (or the wall), as search allows: paging is on the page, so this is generous.
const times = new Map<string, number[]>();
export function browseAllowed(who: string): void {
  const recent = (times.get(who) ?? []).filter(t => t > Date.now() - 10_000);
  if (recent.length >= 12) throw tooMany('Give the music library a moment.');
  if (times.size >= 128 && !times.has(who)) times.delete(times.keys().next().value!);
  times.set(who, [...recent, Date.now()]);
}

type RawImage = { type?: unknown; path?: unknown; proxy_id?: unknown } | string;
type Raw = {
  name?: unknown; media_type?: unknown; uri?: unknown; path?: unknown; item_id?: unknown; provider?: unknown;
  artists?: { name?: unknown }[]; owner?: unknown; image?: RawImage | null;
  metadata?: { images?: RawImage[] | null; genres?: unknown } | null;
};
const ADDRESS = new Set(['http', 'https', 'file', 'ftp', 'ftps', 'sftp', 'smb', 'nfs', 'rtsp', 'rtmp', 'ws', 'wss', 'data', 'blob', 'javascript', 'media']);
/** A Browse folder as Music Assistant names it: `<provider>://<where>`. */
export function folderPath(value: unknown): string {
  if (value === '' || value === null || value === undefined) return '';
  const match = typeof value === 'string' && value.length <= 300 ? /^([a-z][a-z0-9_]{0,39}(?:--[A-Za-z0-9]{1,32})?):\/\/([^\x00-\x1f\x7f]*)$/.exec(value) : null;
  if (!match || ADDRESS.has(match[1]!) || match[2]!.includes('..')) throw badRequest('Choose a music folder.');
  return value as string;
}
const text = (value: unknown) => typeof value === 'string' ? normalizeLine(value).slice(0, 200) : '';

function art(raw: Raw): string | null {
  const images = [...(Array.isArray(raw.metadata?.images) ? raw.metadata.images : []), ...(raw.image ? [raw.image] : [])];
  const thumb = images.find(i => typeof i === 'object' && i?.type === 'thumb') ?? images[0];
  if (!thumb) return null;
  if (typeof thumb === 'string') return musicArtwork(thumb);
  const direct = musicArtwork(thumb.path);
  if (direct) return direct;
  return typeof thumb.proxy_id === 'string' && /^[0-9a-f]{64}$/.test(thumb.proxy_id) ? MUSIC_ART_PATH + thumb.proxy_id : null;
}

/** Play-by-play is one chip, not one per league. */
const genre = (value: string) => /Play-by-Play$/.test(value) ? 'Play-by-Play' : value;
function genresOf(raw: Raw): string[] {
  const list = Array.isArray(raw.metadata?.genres) ? raw.metadata.genres : [];
  return [...new Set(list.filter((g): g is string => typeof g === 'string' && g.length <= 60).map(g => genre(normalizeLine(g))))].slice(0, 8);
}

export function itemOf(raw: Raw): MusicItem | null {
  const type = raw?.media_type;
  if (typeof type !== 'string' || !['track', 'album', 'artist', 'playlist', 'radio'].includes(type)) return null;
  const id = normalizeMusicId(raw.uri);
  const title = text(raw.name);
  if (!id || musicIdType(id) !== type || !title) return null;
  const subtitle = type === 'radio' ? (genresOf(raw)[0] ?? '')
    : type === 'playlist' ? text(raw.owner)
    : text(Array.isArray(raw.artists) ? raw.artists.map(a => typeof a?.name === 'string' ? a.name : '').filter(Boolean).join(', ') : '');
  try { return musicItem({ id, type, title, subtitle, art: art(raw) }); } catch { return null; }
}

const SOURCE_NOTES: Record<string, string> = { spotify: 'Playlists, albums, artists', siriusxm: 'Channels by genre', builtin: 'Saved in Music Assistant', ambient_sounds: 'Rain, waves and white noise' };
function entryOf(raw: Raw, top: boolean): MusicEntry | null {
  if (!raw || raw.name === '..' || raw.item_id === 'back') return null;
  if (raw.media_type === 'folder') {
    let path: string; try { path = folderPath(raw.path); } catch { return null; }
    if (!path) return null;
    const domain = path.split('://')[0]!.split('--')[0]!;
    const title = top && domain === 'builtin' ? 'Library' : text(raw.name);
    return title ? { kind: 'folder', path, title, subtitle: top ? SOURCE_NOTES[domain] ?? '' : '', art: art(raw) } : null;
  }
  const item = itemOf(raw);
  return item ? { kind: 'item', item, genres: genresOf(raw) } : null;
}

/** The genre chips for a folder: the twelve most common, each on at least three of its stations. */
function genreChips(entries: MusicEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) if (e.kind === 'item') for (const g of e.genres) counts.set(g, (counts.get(g) ?? 0) + 1);
  return [...counts].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([g]) => g);
}

const FOLDER_MS = 2 * 60_000;
const folders = new Map<string, { at: number; folder: MusicFolder }>();
const MAX_ENTRIES = 600;

// The demo has one source: the demo playlists, each holding the demo songs. Nothing is written.
const DEMO_SOURCE = 'demo://';
function demoFolder(path: string): MusicFolder {
  if (path === '') return { path, entries: [{ kind: 'folder', path: DEMO_SOURCE, title: 'Demo music', subtitle: 'Playlists', art: null }], genres: [], message: null };
  if (path === DEMO_SOURCE) return { path, entries: DEMO_MUSIC_PLAYLISTS.map(item => ({ kind: 'item' as const, item: { ...item }, genres: [] })), genres: [], message: null };
  return { path, entries: [], genres: [], message: 'That folder is not in the demo.' };
}
const demoSongs = (): MusicItem[] => DEMO_TRACKS.map(t => ({ id: t.id, type: 'track', title: t.title, subtitle: t.artist, art: null }));

/** One Browse level: the sources at `''`, then whatever each source keeps in its folders. */
export async function readFolder(rawPath: unknown, signal?: AbortSignal): Promise<MusicFolder> {
  const path = folderPath(rawPath);
  const direct = musicAssistant();
  if (!direct) {
    if (isMusicDemo()) return demoFolder(path);
    return { path, entries: [], genres: [], message: notConnected };
  }
  const kept = folders.get(path);
  if (kept && Date.now() - kept.at < FOLDER_MS) return kept.folder;
  let raw: unknown;
  try { raw = await command(direct, 'music/browse', path ? { path } : {}, signal); } catch { throw unavailable(); }
  if (!Array.isArray(raw)) throw unavailable();
  const entries = raw.slice(0, MAX_ENTRIES + 1).map(r => entryOf(r as Raw, !path)).filter((e): e is MusicEntry => !!e).slice(0, MAX_ENTRIES);
  const folder: MusicFolder = { path, entries, genres: genreChips(entries), message: entries.length ? null : 'Nothing in this folder yet.' };
  if (folders.size >= 64) folders.delete(folders.keys().next().value!);
  folders.set(path, { at: Date.now(), folder });
  return folder;
}

/** The provider and item id Music Assistant's commands take, from an item's uri as the Burrow spells it. */
function address(id: string): { provider: string; itemId: string } | null {
  const spotify = /^spotify:(?:album|artist|playlist|track):([A-Za-z0-9]{22})$/.exec(id);
  if (spotify) return { provider: process.env.BURROW_MUSIC_ASSISTANT_PROVIDER ?? 'spotify', itemId: spotify[1]! };
  const ma = /^([^:]+):\/\/[a-z]+\/(.+)$/.exec(id);
  return ma ? { provider: ma[1]!, itemId: ma[2]! } : null;
}

/**
 * An opened playlist or album: its first hundred songs. An opened artist: their albums (Music
 * Assistant lists no artist songs for Spotify). A song or station has nothing inside it.
 */
export async function openItem(rawId: unknown, signal?: AbortSignal): Promise<MusicOpened> {
  const type = musicIdType(rawId);
  if (!type) throw badRequest('Choose a playlist, album or artist.');
  const id = rawId as string; const item = { id, type };
  if (type === 'track' || type === 'radio') return { id, songs: [], entries: [], message: null };
  const direct = musicAssistant();
  if (!direct) {
    if (isMusicDemo()) return { id, songs: type === 'artist' ? [] : demoSongs(), entries: [], message: null };
    return { id, songs: [], entries: [], message: notConnected };
  }
  const at = address(item.id); if (!at) throw badRequest('Choose a playlist, album or artist.');
  const args = { item_id: at.itemId, provider_instance_id_or_domain: at.provider };
  let raw: unknown;
  try {
    if (item.type === 'playlist') raw = await command(direct, 'music/playlists/playlist_tracks', { ...args, page: 0 }, signal);
    else if (item.type === 'album') raw = await command(direct, 'music/albums/album_tracks', args, signal);
    else {
      raw = await command(direct, 'music/artists/artist_albums', { ...args, in_library_only: false }, signal);
      if (Array.isArray(raw) && !raw.length && at.provider === 'library') {
        // A library artist lists its albums through the provider that found it.
        const full = await command(direct, 'music/item_by_uri', { uri: item.id }, signal) as { provider_mappings?: { provider_instance?: unknown; item_id?: unknown }[] };
        const mapping = full?.provider_mappings?.find(m => typeof m.provider_instance === 'string' && m.provider_instance !== 'library' && typeof m.item_id === 'string');
        if (mapping) raw = await command(direct, 'music/artists/artist_albums', { item_id: mapping.item_id, provider_instance_id_or_domain: mapping.provider_instance, in_library_only: false }, signal);
      }
    }
  } catch { throw unavailable(); }
  if (!Array.isArray(raw)) throw unavailable();
  const found = raw.slice(0, 101).map(r => itemOf(r as Raw)).filter((i): i is MusicItem => !!i).slice(0, 100);
  if (item.type === 'artist') {
    const albums = found.filter(a => a.type === 'album');
    return { id, songs: [], entries: albums.map(a => ({ kind: 'item', item: a, genres: [] })), message: albums.length ? null : 'Play starts this artist.' };
  }
  const songs = found.filter(s => s.type === 'track');
  return { id, songs, entries: [], message: songs.length ? null : 'Play starts this collection.' };
}

const emptySections = (): MusicSearchSections => ({ songs: [], artists: [], albums: [], playlists: [], radio: [] });
/** Search every source Music Assistant has: Spotify, SiriusXM's stations, the library. */
export async function searchEverywhere(query: string, signal?: AbortSignal): Promise<MusicSearchSections> {
  const direct = musicAssistant(); if (!direct) return emptySections();
  let raw: Record<string, unknown>;
  try { raw = await command(direct, 'music/search', { search_query: query, media_types: ['track', 'artist', 'album', 'playlist', 'radio'], limit: 8 }, signal) as Record<string, unknown>; } catch { throw unavailable(); }
  if (!raw || typeof raw !== 'object') throw unavailable();
  const section = (key: string, type: string) => (Array.isArray(raw[key]) ? raw[key] as Raw[] : []).slice(0, 50).map(itemOf).filter((i): i is MusicItem => !!i && i.type === type);
  return { songs: section('tracks', 'track'), artists: section('artists', 'artist'), albums: section('albums', 'album'), playlists: section('playlists', 'playlist'), radio: section('radio', 'radio') };
}

/** One picture from Music Assistant's image proxy, checked by its first bytes. */
export async function readArt(id: unknown): Promise<Response> {
  const direct = musicAssistant();
  if (!direct || typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) return new Response(null, { status: 404 });
  let response: Response;
  try { response = await direct.fetch(new URL(`/imageproxy/${id}?size=256`, direct.origin), { redirect: 'error', signal: AbortSignal.timeout(8_000) }); } catch { return new Response(null, { status: 404 }); }
  if (!response.ok) return new Response(null, { status: 404 });
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await boundedHABytes(response, 3 * 1024 * 1024)); } catch { return new Response(null, { status: 404 }); }
  const type = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 ? 'image/png'
    : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'image/jpeg'
    : String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP' ? 'image/webp'
    : String.fromCharCode(...bytes.slice(0, 4)) === 'GIF8' ? 'image/gif' : null;
  if (!type) return new Response(null, { status: 404 });
  return new Response(Buffer.from(bytes), { headers: { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } });
}
