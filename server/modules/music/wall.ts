import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { DEMO_MUSIC_PLAYLISTS, isMusicDemo, sharedMusicHomeAssistant as sharedHomeAssistant } from '../../demo/index.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import type { Ctx, PanelApiCtx } from '../../module.ts';
import { savedPlaylists, searchCatalogue } from './catalogue.ts';
import { browseAllowed, openItem, readArt, readFolder, type MusicEntry } from './assistant.ts';
import { panelArtwork } from '../../lib/music-identity.ts';
import { controlMusic, groupMusic, playMusic } from './commands.ts';
import { pairedMusicPlayers, roomState } from './state.ts';
import { musicItem, ROOM_NAMES, roomId, type MusicItem } from './store.ts';
import { amazonView, askAlexa, controlAlexa, offerAlexa } from './amazon.ts';

/**
 * MUSIC ON THE KITCHEN WALL (run ISA burrow-wall-command-center F5, pass 2).
 *
 * Login-free routes under `/api/panel/m/music/`, the same LAN-only door as
 * every wall route (`server/app.ts` refuses a panel request through the
 * tunnel). They are a face of the Music page's own commands, never a second
 * path to the speakers: play, control and group run `commands.ts` with the
 * wall as `null`, which owns nothing and asks before replacing a family
 * member's music (ISC-215).
 *
 * The card's quick picks are what someone in the family has hearted, as a
 * playlist or an album (Alex, 2026-11-24: "Everyone's hearts"; ISC-64,
 * ISC-216), then the house's saved playlists in its Music Assistant library.
 * Browse and search (Dan, 2026-12-14) reach every Music Assistant source, so
 * the wall also plays any Music Assistant item: `musicItem` accepts only
 * Music Assistant's own ids, so no request from the wall can name an
 * announcement, a dinner call, a camera or any other media (ISC-68). Volume
 * has no ceiling below the phone's (Alex: "No limits").
 */

const WALL_ACTOR = {
  kind: 'agent',
  id: 'panel',
  name: 'Kitchen panel',
  scopes: [],
} as const satisfies Actor;

/** The room the wall hangs in: a list tapped with no room chosen plays here (ISC-214). */
export const WALL_HOME_ROOM = 'media_player.starter_kitchen';

export function wallHomeRoom(): string {
  const ids = Object.keys(ROOM_NAMES);
  return ids.includes(WALL_HOME_ROOM) ? WALL_HOME_ROOM : (ids[0] ?? WALL_HOME_ROOM);
}

export type WallList = Pick<MusicItem, 'id' | 'type' | 'title' | 'subtitle'>;

export type WallRoom = {
  id: string;
  name: string;
  state: 'Offline' | 'TV audio' | 'Playing' | 'Paused' | 'Idle';
  playable: boolean;
  reason: string | null;
  title: string;
  artist: string;
  volume: number;
  members: string[];
  group_names: string[];
};

/** How long the wall keeps the library's saved playlists before asking again (the wall polls every 45 s). */
export const WALL_SAVED_LISTS_MS = 5 * 60_000;
const savedLists = new WeakMap<object, { at: number; lists: WallList[] }>();

/**
 * The house's saved playlists in its Music Assistant library, by name, read at most
 * every five minutes per house connection. A failed read keeps the last good list,
 * or none: the wall never shows an error for a library that is briefly away.
 */
export async function wallSavedLists(now = Date.now()): Promise<WallList[]> {
  if (isMusicDemo()) return [];
  const client = await sharedHomeAssistant();
  if (!client) return [];
  const kept = savedLists.get(client);
  if (kept && now - kept.at < WALL_SAVED_LISTS_MS) return kept.lists;
  const { playlists, message } = await savedPlaylists();
  if (message) return kept?.lists ?? [];
  const lists = playlists.map(({ id, type, title, subtitle }): WallList => ({ id, type, title, subtitle }));
  savedLists.set(client, { at: now, lists });
  return lists;
}

/** Every playlist and album a family member has hearted, newest heart first, then the house's saved playlists; each once. */
export function wallLists(db: DB, saved: WallList[] = []): WallList[] {
  // guests: returns no other person's name: reads only the family's hearted lists (guests left out by role), and no name or person id leaves it
  const rows = db.query<{ spotify_id: string; item: string }, []>(
    `SELECT h.spotify_id, h.item FROM music_hearts h JOIN users u ON u.id = h.user_id
     WHERE u.disabled_at IS NULL AND u.role IN ('member','admin')
     ORDER BY h.at DESC, h.spotify_id`,
  ).all();
  const seen = new Set<string>();
  const lists: WallList[] = [];
  for (const row of rows) {
    if (seen.has(row.spotify_id)) continue;
    let item: MusicItem;
    try { item = JSON.parse(row.item) as MusicItem; } catch { continue; }
    if (item.type !== 'playlist' && item.type !== 'album') continue;
    seen.add(row.spotify_id);
    lists.push({ id: item.id, type: item.type, title: item.title, subtitle: item.subtitle });
  }
  for (const list of saved) {
    if (seen.has(list.id) || list.type !== 'playlist') continue;
    seen.add(list.id);
    lists.push(list);
  }
  if (lists.length === 0 && isMusicDemo()) {
    return DEMO_MUSIC_PLAYLISTS.map((p) => ({
      id: p.id,
      type: p.type as 'playlist' | 'album',
      title: p.title,
      subtitle: p.subtitle,
    }));
  }
  return lists;
}

/** The wall's last five plays, newest first: Browse's "Jump back in" row. */
export const WALL_RECENTS = 5;
export function wallRecents(db: DB): MusicItem[] {
  return db.query<{ item: string }, [number]>('SELECT item FROM music_wall_recents ORDER BY at DESC, id LIMIT ?').all(WALL_RECENTS)
    .flatMap(row => { try { return [musicItem(JSON.parse(row.item))]; } catch { return []; } });
}
function rememberWallPlay(db: DB, item: MusicItem): void {
  db.transaction(() => {
    db.query('INSERT INTO music_wall_recents VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET item=excluded.item,at=excluded.at').run(item.id, JSON.stringify(item), new Date().toISOString());
    db.query('DELETE FROM music_wall_recents WHERE id NOT IN (SELECT id FROM music_wall_recents ORDER BY at DESC, id LIMIT ?)').run(WALL_RECENTS);
  }).immediate();
}
const onWall = (item: MusicItem): MusicItem => ({ ...item, art: panelArtwork(item.art) });
const entryOnWall = (entry: MusicEntry): MusicEntry => entry.kind === 'item' ? { ...entry, item: onWall(entry.item) } : { ...entry, art: panelArtwork(entry.art) };
const WALL_BROWSER = 'panel:wall';

async function wallRooms(): Promise<{ connected: boolean; rooms: WallRoom[] }> {
  const client = await sharedHomeAssistant();
  if (!client) return { connected: false, rooms: [] };
  let players = new Map<string, string>();
  try { players = await pairedMusicPlayers(client); } catch { /* every room then reads not set up */ }
  const rooms = Object.keys(ROOM_NAMES).map((id): WallRoom => {
    const r = roomState(client, id, players.get(id) ?? null);
    return {
      id: r.id, name: r.name, state: r.state as WallRoom['state'], playable: r.playable, reason: r.reason,
      title: r.title, artist: r.artist, volume: r.volume, members: r.members, group_names: r.group_names,
    };
  });
  return { connected: client.getSync().fresh, rooms };
}

/** The wall's own Ctx for the music commands: the panel actor, no person. */
function wallCtx(ctx: PanelApiCtx): Ctx {
  return { db: ctx.db, actor: WALL_ACTOR, req: ctx.req, url: new URL(ctx.req.url), ip: ctx.ip, params: {}, body: ctx.body };
}

function outcomeOf(result: object): string {
  return 'outcome' in result ? String(result.outcome) : 'reason' in result ? String(result.reason) : 'unknown';
}

/** The rooms a wall play or group goes to: the chosen ones the house can reach, never an unavailable one (ISC-66). */
async function reachable(chosen: string[]): Promise<string[]> {
  const { rooms } = await wallRooms();
  return chosen.filter((id) => rooms.find((r) => r.id === id)?.playable);
}

function chosenRooms(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 8) throw badRequest('Choose the rooms to play in.');
  const ids = raw.map(roomId);
  if (new Set(ids).size !== ids.length) throw badRequest('Choose the rooms to play in.');
  return ids;
}

export async function musicPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/state') {
    const amazon = amazonView(ctx.db, await sharedHomeAssistant(), ROOM_NAMES[wallHomeRoom()]);
    return json({ ...await wallRooms(), lists: wallLists(ctx.db, await wallSavedLists()), home: wallHomeRoom(), recents: wallRecents(ctx.db).map(onWall),
      amazon: { ...amazon, now: amazon.now ? { ...amazon.now, item: onWall(amazon.now.item) } : null } });
  }

  if (ctx.method === 'GET' && ctx.subPath === '/folder') {
    browseAllowed(WALL_BROWSER);
    const folder = await readFolder(new URL(ctx.req.url).searchParams.get('path') ?? '', ctx.req.signal);
    offerAlexa(folder.entries.flatMap((e) => e.kind === 'item' ? [e.item] : []));
    return json({ ...folder, entries: folder.entries.map(entryOnWall) });
  }

  if (ctx.method === 'GET' && ctx.subPath === '/open') {
    browseAllowed(WALL_BROWSER);
    const opened = await openItem(new URL(ctx.req.url).searchParams.get('id'), ctx.req.signal);
    offerAlexa([...opened.songs, ...opened.entries.flatMap((e) => e.kind === 'item' ? [e.item] : [])]);
    return json({ ...opened, songs: opened.songs.map(onWall), entries: opened.entries.map(entryOnWall) });
  }

  if (ctx.method === 'GET' && ctx.subPath === '/search') {
    const { sections, message } = await searchCatalogue(WALL_BROWSER, new URL(ctx.req.url).searchParams.get('q') ?? '', ctx.req.signal);
    offerAlexa(Object.values(sections).flat());
    return json({ sections: Object.fromEntries(Object.entries(sections).map(([key, list]) => [key, list.map(onWall)])), message });
  }

  if (ctx.method === 'GET' && ctx.subPath === '/art') {
    return readArt(new URL(ctx.req.url).searchParams.get('id'));
  }

  if (ctx.method === 'POST' && ctx.subPath === '/control') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await ctx.body<{ room?: unknown; action?: unknown; value?: unknown }>();
    if (typeof body?.action !== 'string' || !['play', 'pause', 'next', 'back', 'volume'].includes(body.action)) {
      throw badRequest('That player control is not on the wall.');
    }
    const result = await controlMusic(wallCtx(ctx), { room: body.room, action: body.action, value: body.value });
    audit(ctx.db, WALL_ACTOR, 'music.panel.control', null, { action: body.action, outcome: outcomeOf(result) });
    return json(result);
  }

  if (ctx.method === 'POST' && ctx.subPath === '/play') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await ctx.body<{ id?: unknown; item?: unknown; rooms?: unknown; confirmation?: unknown; shuffle?: unknown }>();
    // A quick pick names its list by id; anything opened in Browse or found in search is sent whole.
    let item: MusicItem;
    if (body?.item !== undefined) item = musicItem(body.item);
    else {
      const list = wallLists(ctx.db, await wallSavedLists()).find((l) => l.id === body?.id);
      if (!list) throw badRequest('That quick pick is no longer on the wall. Choose it again in Browse.');
      item = { ...list, art: null };
    }
    if (body.shuffle !== undefined && typeof body.shuffle !== 'boolean') throw badRequest('Choose Play or Shuffle.');
    const rooms = await reachable(body.rooms === undefined ? [wallHomeRoom()] : chosenRooms(body.rooms));
    if (!rooms.length) throw badRequest("Can't reach those rooms. Check the speakers are plugged in, or choose another room.");
    const result = await playMusic(wallCtx(ctx), null, { room: rooms[0], rooms, item, enqueue: 'replace', shuffle: body.shuffle, confirmation: body.confirmation });
    if ('outcome' in result && (result.outcome === 'confirmed' || result.outcome === 'unknown')) rememberWallPlay(ctx.db, item);
    audit(ctx.db, WALL_ACTOR, 'music.panel.play', null, { rooms: rooms.length, type: item.type, outcome: outcomeOf(result) });
    return json(result);
  }

  // Amazon Music (amazon.ts): ask the chosen Echo for a pick, a found item or one in Jump back in.
  if (ctx.method === 'POST' && ctx.subPath === '/alexa/play') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await ctx.body<{ item?: unknown; echo?: unknown; shuffle?: unknown }>();
    const answer = await askAlexa(ctx.db, await sharedHomeAssistant(), 'panel', body ?? {}, wallRecents(ctx.db));
    if (answer.ok) rememberWallPlay(ctx.db, answer.item);
    audit(ctx.db, WALL_ACTOR, 'music.panel.alexa.play', null, { ok: answer.ok, type: answer.ok ? answer.item.type : null });
    return json(answer.ok ? { ...answer, item: onWall(answer.item) } : answer);
  }

  if (ctx.method === 'POST' && ctx.subPath === '/alexa/control') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await ctx.body<unknown>();
    const result = await controlAlexa(ctx.db, await sharedHomeAssistant(), 'panel', body);
    audit(ctx.db, WALL_ACTOR, 'music.panel.alexa.control', null, { action: (body as { action?: unknown })?.action ?? null, ok: result.ok });
    return json({ ...result, now: result.now ? { ...result.now, item: onWall(result.now.item) } : null });
  }

  if (ctx.method === 'POST' && ctx.subPath === '/group') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await ctx.body<{ room?: unknown; rooms?: unknown; confirmation?: unknown }>();
    const room = roomId(body?.room);
    const rooms = await reachable([...new Set([room, ...chosenRooms(body.rooms)])]);
    if (!rooms.includes(room)) throw badRequest("Can't reach that room. Check it's plugged in.");
    const result = await groupMusic(wallCtx(ctx), null, { room, rooms, confirmation: body.confirmation });
    audit(ctx.db, WALL_ACTOR, 'music.panel.group', null, { rooms: rooms.length, outcome: outcomeOf(result) });
    return json(result);
  }

  return null;
}
