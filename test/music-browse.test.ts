import { afterEach, expect, test } from 'bun:test';
import { configureHomeAssistant } from '../server/ha.ts';
import { houseFixture } from './music-ha.test.ts';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { sha256 } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { musicIdType } from '../server/lib/music-identity.ts';
import { configureMusicAssistant, readArt } from '../server/modules/music/assistant.ts';
import { WALL_RECENTS } from '../server/modules/music/wall.ts';

// Browse and search through Music Assistant's own API (Dan, 2026-12-14; approved mockup
// var/mockup-music-browse.html): every source, SiriusXM's stations included, on the wall and the phone.

const PROXY = 'a'.repeat(64);
const image = (n = 0) => ({ type: 'thumb', path: `http://art.example/${n}.png`, proxy_id: String(n).repeat(64).slice(0, 64), remotely_accessible: true });
const station = (id: string, name: string, genres: string[]) => ({ item_id: id, provider: 'siriusxm', name, uri: `siriusxm://radio/${id}`, media_type: 'radio', is_playable: true, metadata: { images: [image(1)], genres } });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

type Asked = { command: string; args: Record<string, unknown> };
function fakeMusicAssistant(answers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const asked: Asked[] = [];
  const images: string[] = [];
  configureMusicAssistant({
    origin: 'http://ma.test', token: 'fixture-token',
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.startsWith('/imageproxy/')) {
        images.push(url.pathname);
        return url.pathname.endsWith(PROXY) ? new Response(PNG, { headers: { 'content-type': 'image/png' } }) : new Response('<html>not a picture</html>', { headers: { 'content-type': 'image/png' } });
      }
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture-token');
      const { command, args } = JSON.parse(String(init?.body)) as Asked;
      asked.push({ command, args });
      const answer = answers[command];
      return answer ? Response.json(answer(args)) : new Response('unknown command', { status: 500 });
    }) as typeof fetch,
  });
  return { asked, images };
}
afterEach(() => { configureMusicAssistant(null); configureHomeAssistant(null); });

const ROOT = [
  { name: 'Music Assistant', media_type: 'folder', path: 'builtin://', uri: 'builtin://', item_id: 'root' },
  { name: 'Spotify', media_type: 'folder', path: 'spotify--fixture://', uri: 'spotify--fixture://', item_id: 'root' },
  { name: 'SiriusXM', media_type: 'folder', path: 'siriusxm://', uri: 'siriusxm://', item_id: 'root' },
];
const LINE_UP = [
  { name: '..', media_type: 'folder', path: 'root', uri: 'library://folder/root', item_id: 'back' },
  station('hits1', 'Hits 1', ['Pop', "Today's Hits"]),
  station('9450', 'PopRocks', ['Pop', 'The 90s Decade']),
  station('8208', 'Pop2K', ['Pop', 'The 2000s Decade']),
  station('nfl1', 'NFL 1', ['NFL Play-by-Play']),
  station('mlb1', 'MLB 1', ['MLB Play-by-Play']),
  station('nhl1', 'NHL 1', ['NHL Play-by-Play', 'Sports Talk']),
  station('jazz', 'Jazz', ['Jazz']),
];

function musicApp() {
  const app = createApp(':memory:'); seedUsers(app.db);
  const token = 'music-browse-fixture';
  app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(sha256(token), userId('nora'), new Date().toISOString(), '2099-01-01T00:00:00Z');
  const phone = async (path: string, status = 200) => {
    const r = await app.fetch(new Request(`http://burrow.local/api/m/music${path}`, { headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie: `${COOKIE}=${token}` } }));
    if (status !== 200 || r.headers.get('content-type')?.includes('json')) { const value = await r.json() as any; expect(r.status, JSON.stringify(value)).toBe(status); return value; }
    expect(r.status).toBe(status); return r;
  };
  const wall = async (path: string, body?: unknown, status = 200, headers: Record<string, string> = {}) => {
    const r = await app.fetch(new Request(`http://burrow.local/api/panel/m/music${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers: { host: 'burrow.local', 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    const value = await r.json() as any; expect(r.status, JSON.stringify(value)).toBe(status); return value;
  };
  return { app, phone, wall };
}

test('ids: Music Assistant items can be played; addresses, Home Assistant media and loose Spotify spellings never can', () => {
  expect(musicIdType('siriusxm://radio/siriushits1')).toBe('radio');
  expect(musicIdType('library://album/12')).toBe('album');
  expect(musicIdType('library://artist/6')).toBe('artist');
  expect(musicIdType('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toBe('playlist');
  for (const id of [
    'media-source://tts/cloud?message=Dinner', 'media-source://camera/camera.door', 'https://radio/evil', 'http://track/x', 'file://track/etc',
    'spotify--abc123://track/1234567890123456789012', 'spotify://playlist/37i9dQZF1DXcBWIGoYBM5M', 'library://album/abc', 'library://album/0',
    'siriusxm://radio/../x', 'siriusxm://folder/x', 'siriusxm://radio/', 'SiriusXM://radio/x',
  ]) expect(musicIdType(id), id).toBeNull();
});

test('browse: the sources by name, the built-in one called Library, and ".." never shown', async () => {
  const ma = fakeMusicAssistant({ 'music/browse': args => args.path === 'siriusxm://' ? LINE_UP : ROOT });
  const { app, phone } = musicApp();
  try {
    const root = await phone('/folder?path=');
    expect(root.entries.map((e: any) => [e.kind, e.title, e.path])).toEqual([
      ['folder', 'Library', 'builtin://'], ['folder', 'Spotify', 'spotify--fixture://'], ['folder', 'SiriusXM', 'siriusxm://'],
    ]);
    expect(root.entries[2].subtitle).toBe('Channels by genre');
    const sxm = await phone(`/folder?path=${encodeURIComponent('siriusxm://')}`);
    expect(sxm.entries).toHaveLength(7);
    expect(sxm.entries[0]).toEqual({ kind: 'item', genres: ['Pop', "Today's Hits"], item: { id: 'siriusxm://radio/hits1', type: 'radio', title: 'Hits 1', subtitle: 'Pop', art: `/api/m/music/art?id=${'1'.repeat(64)}` } });
    // A folder is read again only after two minutes.
    await phone(`/folder?path=${encodeURIComponent('siriusxm://')}`);
    expect(ma.asked.filter(a => a.args.path === 'siriusxm://')).toHaveLength(1);
  } finally { app.db.close(); }
});

test('stations: every league\'s play-by-play is one genre chip, and a chip needs three stations', async () => {
  fakeMusicAssistant({ 'music/browse': () => LINE_UP });
  const { app, phone } = musicApp();
  try {
    const sxm = await phone(`/folder?path=${encodeURIComponent('siriusxm://')}`);
    expect(sxm.genres).toEqual(['Play-by-Play', 'Pop']);
    expect(sxm.entries.find((e: any) => e.item?.title === 'NHL 1').genres).toEqual(['Play-by-Play', 'Sports Talk']);
  } finally { app.db.close(); }
});

test('browse: a folder names a Music Assistant provider, never an address or Home Assistant media, and nothing is asked', async () => {
  const ma = fakeMusicAssistant({ 'music/browse': () => [] });
  const { app, phone, wall } = musicApp();
  try {
    for (const path of ['http://evil.example/', 'https://x/', 'media-source://tts', 'file:///etc/passwd', 'spotify--x://../../', 'Spotify://']) {
      await phone(`/folder?path=${encodeURIComponent(path)}`, 400);
      await wall(`/folder?path=${encodeURIComponent(path)}`, undefined, 400);
    }
    expect(ma.asked).toHaveLength(0);
  } finally { app.db.close(); }
});

test('open: a playlist shows its songs, an album its tracks, and a library artist their albums through the provider that found them', async () => {
  const song = (n: number) => ({ name: `Song ${n}`, media_type: 'track', uri: `spotify--fixture://track/${String(n).padStart(22, '0')}`, artists: [{ name: 'Fixture Band' }], metadata: { images: [{ type: 'thumb', path: 'https://i.scdn.co/image/abc123' }] } });
  const ma = fakeMusicAssistant({
    'music/playlists/playlist_tracks': () => [song(1), song(2)],
    'music/albums/album_tracks': () => [song(3)],
    'music/artists/artist_albums': args => args.provider_instance_id_or_domain === 'library' ? [] : [{ name: 'Big Album', media_type: 'album', uri: 'spotify--fixture://album/1111111111111111111111', artists: [{ name: 'Fixture Band' }] }],
    'music/item_by_uri': () => ({ provider_mappings: [{ provider_instance: 'spotify--fixture', item_id: 'ARTIST1234567890123456' }] }),
  });
  process.env.BURROW_MUSIC_ASSISTANT_PROVIDER = 'spotify--fixture';
  const { app, phone } = musicApp();
  try {
    const list = await phone(`/open?id=${encodeURIComponent('library://playlist/22')}`);
    expect(list.songs.map((s: any) => [s.id, s.title, s.subtitle, s.art])).toEqual([
      ['spotify:track:0000000000000000000001', 'Song 1', 'Fixture Band', 'https://i.scdn.co/image/abc123'],
      ['spotify:track:0000000000000000000002', 'Song 2', 'Fixture Band', 'https://i.scdn.co/image/abc123'],
    ]);
    expect(ma.asked.at(-1)).toEqual({ command: 'music/playlists/playlist_tracks', args: { item_id: '22', provider_instance_id_or_domain: 'library', page: 0 } });
    expect((await phone(`/open?id=${encodeURIComponent('spotify:album:1111111111111111111111')}`)).songs).toHaveLength(1);
    expect(ma.asked.at(-1)!.args).toEqual({ item_id: '1111111111111111111111', provider_instance_id_or_domain: 'spotify--fixture' });
    const artist = await phone(`/open?id=${encodeURIComponent('library://artist/6')}`);
    expect(artist.entries.map((e: any) => e.item.title)).toEqual(['Big Album']);
    expect(ma.asked.at(-1)!.args).toMatchObject({ item_id: 'ARTIST1234567890123456', provider_instance_id_or_domain: 'spotify--fixture' });
    // A station or song has nothing inside it to read.
    const before = ma.asked.length;
    expect(await phone(`/open?id=${encodeURIComponent('siriusxm://radio/hits1')}`)).toEqual({ id: 'siriusxm://radio/hits1', songs: [], entries: [], message: null });
    expect(ma.asked).toHaveLength(before);
    await phone(`/open?id=${encodeURIComponent('media-source://tts/x')}`, 400);
  } finally { app.db.close(); delete process.env.BURROW_MUSIC_ASSISTANT_PROVIDER; }
});

test('search: one search reaches every source, stations included', async () => {
  fakeMusicAssistant({ 'music/search': args => {
    expect(args).toEqual({ search_query: 'hits', media_types: ['track', 'artist', 'album', 'playlist', 'radio'], limit: 8 });
    return { tracks: [], artists: [], albums: [], playlists: [], radio: [station('hits1', 'Hits 1', ['Pop'])] };
  } });
  const { app, phone, wall } = musicApp();
  try {
    expect((await phone('/search?q=hits')).sections.radio.map((i: any) => i.id)).toEqual(['siriusxm://radio/hits1']);
    expect((await wall('/search?q=hits')).sections.radio[0].art).toBe(`/api/panel/m/music/art?id=${'1'.repeat(64)}`);
  } finally { app.db.close(); }
});

test('art: pictures come through the Burrow from Music Assistant\'s image proxy, and only real pictures', async () => {
  const ma = fakeMusicAssistant({});
  const ok = await readArt(PROXY);
  expect(ok.status).toBe(200);
  expect(ok.headers.get('content-type')).toBe('image/png');
  expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
  expect((await readArt('b'.repeat(64))).status).toBe(404); // HTML is refused whatever its label says
  for (const bad of ['../etc', 'A'.repeat(64), 'a'.repeat(63), null]) expect((await readArt(bad)).status).toBe(404);
  expect(ma.images).toEqual([`/imageproxy/${PROXY}`, `/imageproxy/${'b'.repeat(64)}`]);
});

test('wall: Browse reads through the wall\'s own door, and a station found there plays in the Kitchen and joins Jump back in', async () => {
  fakeMusicAssistant({ 'music/browse': () => LINE_UP });
  const f = houseFixture(); await f.client.start(); configureHomeAssistant(f.client);
  const { app, wall } = musicApp();
  try {
    const sxm = await wall(`/folder?path=${encodeURIComponent('siriusxm://')}`);
    const hits = sxm.entries[0].item;
    expect(hits.art).toBe(`/api/panel/m/music/art?id=${'1'.repeat(64)}`);
    f.tick();
    const result = await wall('/play', { item: hits });
    expect(['confirmed', 'unknown']).toContain(result.outcome);
    expect(f.calls.filter(c => c.path.endsWith('/play_media')).at(-1)!.body).toMatchObject({ media_id: 'siriusxm://radio/hits1', media_type: 'radio', enqueue: 'replace' });
    const state = await wall('/state');
    expect(state.recents).toEqual([hits]);
    // Stored the family's way, shown the wall's way.
    expect(JSON.parse((app.db.query('SELECT item FROM music_wall_recents').get() as { item: string }).item).art).toBe(`/api/m/music/art?id=${'1'.repeat(64)}`);
  } finally { app.db.close(); f.client.stop(); }
});

test('wall: Jump back in keeps the last five plays, newest first, each once', async () => {
  const { app, wall } = musicApp();
  try {
    const insert = app.db.query('INSERT INTO music_wall_recents VALUES(?,?,?)');
    for (let n = 1; n <= 7; n++) {
      const item = { id: `siriusxm://radio/ch${n}`, type: 'radio', title: `Channel ${n}`, subtitle: '', art: null };
      insert.run(item.id, JSON.stringify(item), new Date(Date.UTC(2026, 11, 14, 8, n)).toISOString());
    }
    const state = await wall('/state');
    expect(state.recents.map((i: any) => i.title)).toEqual(['Channel 7', 'Channel 6', 'Channel 5', 'Channel 4', 'Channel 3']);
    expect(WALL_RECENTS).toBe(5);
  } finally { app.db.close(); }
});

test('wall: an item naming Home Assistant media, an address or a made-up kind is refused, and the house hears nothing', async () => {
  const f = houseFixture(); await f.client.start(); configureHomeAssistant(f.client);
  const { app, wall } = musicApp();
  try {
    f.tick();
    for (const item of [
      { id: 'media-source://tts/cloud?message=Dinner', type: 'radio', title: 'Dinner', subtitle: '', art: null },
      { id: 'https://radio/stream', type: 'radio', title: 'Stream', subtitle: '', art: null },
      { id: 'siriusxm://radio/hits1', type: 'track', title: 'Wrong kind', subtitle: '', art: null },
      { id: 'siriusxm://radio/hits1', type: 'radio', title: 'Bad art', subtitle: '', art: 'https://evil.example/x.png' },
    ]) await wall('/play', { item }, 400);
    await wall('/play', { item: { id: 'siriusxm://radio/hits1', type: 'radio', title: 'Hits 1', subtitle: '', art: null }, shuffle: 'yes' }, 400);
    expect(f.calls.filter(c => c.path.endsWith('/play_media'))).toHaveLength(0);
    expect(app.db.query('SELECT COUNT(*) n FROM music_wall_recents').get()).toEqual({ n: 0 });
  } finally { app.db.close(); f.client.stop(); }
});

test('wall: Browse and its play are LAN-only like every wall route', async () => {
  const f = houseFixture(); await f.client.start(); configureHomeAssistant(f.client);
  fakeMusicAssistant({ 'music/browse': () => ROOT });
  const { app, wall } = musicApp();
  try {
    await wall('/folder?path=', undefined, 404, { 'x-forwarded-for': '203.0.113.9' });
    await wall('/play', { item: { id: 'siriusxm://radio/hits1', type: 'radio', title: 'Hits 1', subtitle: '', art: null } }, 404, { 'cf-connecting-ip': '203.0.113.9' });
    expect(f.calls.filter(c => c.path.endsWith('/play_media'))).toHaveLength(0);
  } finally { app.db.close(); f.client.stop(); }
});

test('wall: a station is confirmed by its queue even though the speaker shows the song on air, not the station', async () => {
  const f = houseFixture(); await f.client.start(); configureHomeAssistant(f.client);
  // The speaker reports the song the station is playing (Dan, 2026-12-14: "80s on 8" showed "You May Be Right (80)").
  f.afterPlay(() => { for (const [, s] of f.states) if (s.state === 'playing') s.attributes.media_title = 'You May Be Right (80)'; });
  const { app, wall } = musicApp();
  try {
    f.tick();
    const result = await wall('/play', { item: { id: 'siriusxm://radio/big80s', type: 'radio', title: '80s on 8', subtitle: '', art: null } });
    expect(result.outcome).toBe('confirmed');
  } finally { app.db.close(); f.client.stop(); }
});

test('wall: a speaker that answers a play with an error and has not started is named, not left unknown, and is not remembered', async () => {
  const f = houseFixture(); await f.client.start(); configureHomeAssistant(f.client);
  const { app, wall } = musicApp();
  try {
    f.tick(); f.playFailure(500);
    const answer = await wall('/play', { item: { id: 'siriusxm://radio/big80s', type: 'radio', title: '80s on 8', subtitle: '', art: null } });
    expect(answer.ok).toBe(false);
    expect(answer.reason).toBe('speaker_error');
    expect(answer.message).toMatch(/^The .+ speaker reported a problem and didn't start\./);
    expect(answer.affected).toHaveLength(1);
    expect((await wall('/state')).recents).toEqual([]);
    const audit = app.db.query("SELECT meta FROM audit_log WHERE action='music.panel.play'").get() as { meta: string };
    expect(JSON.parse(audit.meta).outcome).toBe('speaker_error');
  } finally { app.db.close(); f.client.stop(); }
});
