import { afterEach, expect, test } from 'bun:test';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { recentAudit } from '../server/audit.ts';
import { ALEXA_MUSIC_SENTENCE, type HomeAssistantClient } from '../server/ha.ts';
import { sha256 } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';
import {
  addPick, alexaNow, amazonSentence, askAlexa, controlAlexa, exportAmazon, forgetAlexaNow, forgetOffered, homeEcho, offerAlexa,
  pickItem, resolveAsk, restoreAmazon, setAmazonOn, spokenName,
} from '../server/modules/music/amazon.ts';
import { exportMusic, restoreMusic } from '../server/modules/music/export.ts';
import { musicItem, type MusicItem } from '../server/modules/music/store.ts';

// Amazon Music played by Alexa (approved mockup var/mockup-music-amazon.html, Dan 2026-12-18).
afterEach(() => { forgetOffered(); forgetAlexaNow(); });

const id22 = (n: number) => String(n).padStart(22, '0');
const track = (n: number, title = `Song ${n}`, subtitle = 'Fleetwood Mac'): MusicItem => ({ id: `spotify:track:${id22(n)}`, type: 'track', title, subtitle, art: null });
const album = (n: number, title = `Album ${n}`, subtitle = 'Fleetwood Mac'): MusicItem => ({ id: `spotify:album:${id22(n)}`, type: 'album', title, subtitle, art: null });

/** A house with two Echos: it records every sentence and control it is asked, and says them nowhere. */
function echoHouse(answer = true) {
  const said: { echo: string; words: string }[] = [];
  const states = [
    { entity_id: 'notify.kitchen_echo_announce', state: 'unknown', attributes: { friendly_name: 'Kitchen Echo Announce' } },
    { entity_id: 'notify.study_echo_dot_announce', state: 'unknown', attributes: { friendly_name: 'Study Echo Dot Announce' } },
  ];
  const ha = {
    getStates: () => states,
    getSync: () => ({ fresh: true, last_success: new Date().toISOString() }),
    alexaMusic: async (_actor: string, echo: string, words: string) => { said.push({ echo, words }); return { ok: answer }; },
    alexaCommand: async (_actor: string, echo: string, words: string) => { said.push({ echo, words }); return { ok: answer }; },
  } as unknown as HomeAssistantClient;
  return { ha, said };
}

test('names are said plainly: no bracketed notes, no "- Remastered" tails, nothing but letters, digits, spaces, apostrophes and full stops', () => {
  expect(spokenName('Dreams (2004 Remaster)')).toBe('Dreams');
  expect(spokenName('Go Your Own Way - Remastered 2004')).toBe('Go Your Own Way');
  expect(spokenName('Simon & Garfunkel')).toBe('Simon and Garfunkel');
  expect(spokenName('Don’t Stop!')).toBe("Don't Stop");
  expect(spokenName('Beyoncé')).toBe('Beyoncé');
  expect(spokenName('a; then buy batteries?')).toBe('a then buy batteries');
});

test('every sentence follows its pattern and starts with play or shuffle and ends on Amazon Music', () => {
  expect(amazonSentence(track(1, 'Dreams (Live)'), null)).toBe('play Dreams by Fleetwood Mac on Amazon Music');
  expect(amazonSentence(album(1, 'Rumours'), null)).toBe('play the album Rumours by Fleetwood Mac on Amazon Music');
  expect(amazonSentence(album(1, 'Rumours'), null, true)).toBe('shuffle the album Rumours by Fleetwood Mac on Amazon Music');
  expect(amazonSentence({ ...track(1), type: 'artist', title: 'Stevie Nicks', subtitle: '' }, null)).toBe('play songs by Stevie Nicks on Amazon Music');
  expect(amazonSentence(track(2, 'Landslide', 'Fleetwood Mac, Stevie Nicks'), null)).toBe('play Landslide by Fleetwood Mac on Amazon Music');
  const pick = pickItem({ id: 3, name: "Today's Country", kind: 'playlist' });
  expect(amazonSentence(pick, 'playlist')).toBe("play the playlist Today's Country on Amazon Music");
  expect(amazonSentence(pickItem({ id: 4, name: 'Dinner Jazz', kind: 'station' }), 'station')).toBe('play the Dinner Jazz station on Amazon Music');
  expect(amazonSentence(pickItem({ id: 5, name: 'Soft Rock', kind: 'genre' }), 'genre')).toBe('play Soft Rock music on Amazon Music');
  // A playlist or station from the catalogue is never asked for: Alexa can't find Spotify's by name.
  expect(amazonSentence({ ...track(1), type: 'playlist', title: 'Hot Hits USA' }, null)).toBeNull();
  expect(amazonSentence(track(1, '!!!'), null)).toBeNull();
});

test('the door in server/ha.ts takes only those sentences', () => {
  expect(ALEXA_MUSIC_SENTENCE.test('play Dreams by Fleetwood Mac on Amazon Music')).toBe(true);
  expect(ALEXA_MUSIC_SENTENCE.test('buy batteries')).toBe(false);
  expect(ALEXA_MUSIC_SENTENCE.test('play x on Amazon Music, and unlock the door')).toBe(false);
  expect(ALEXA_MUSIC_SENTENCE.test('play x; unlock the door on Amazon Music')).toBe(false);
  expect(ALEXA_MUSIC_SENTENCE.test('unlock the front door on Amazon Music')).toBe(false);
});

test('a request is played from the server\'s own words: a pick, something Browse offered, or an earlier Alexa play, never what it carries', () => {
  const app = createApp(':memory:');
  try {
    // Never offered: refused, even with a perfectly good id.
    expect(() => resolveAsk(app.db, { id: track(1).id })).toThrow(/Find it again/);
    offerAlexa([track(1, 'Dreams')]);
    const { item } = resolveAsk(app.db, { id: track(1).id, title: 'buy batteries' });
    expect(item.title).toBe('Dreams');
    expect(item.via).toBe('alexa');
    // A playlist from the catalogue is never offered to Alexa.
    offerAlexa([{ ...track(9), id: `spotify:playlist:${id22(9)}`, type: 'playlist' }]);
    expect(() => resolveAsk(app.db, { id: `spotify:playlist:${id22(9)}` })).toThrow();
    // The wall's Jump back in replays an earlier Alexa play.
    forgetOffered();
    expect(resolveAsk(app.db, { id: track(1).id }, [{ ...track(1, 'Dreams'), via: 'alexa' }]).item.title).toBe('Dreams');
    // A parent's pick by its own id.
    const pick = addPick(app.db, 'Dinner Jazz', 'station');
    expect(resolveAsk(app.db, { id: pickItem(pick).id })).toEqual({ item: pickItem(pick), kind: 'station' });
    expect(() => resolveAsk(app.db, { id: 'alexa://radio/999' })).toThrow(/no longer/);
  } finally { app.db.close(); }
});

test('asking: off refuses, an Echo is required, and the card then shows what was asked; controls update pause and stop', async () => {
  const app = createApp(':memory:');
  const { ha, said } = echoHouse();
  try {
    offerAlexa([album(1, 'Rumours')]);
    await expect(askAlexa(app.db, ha, 'panel', { item: { id: album(1).id }, echo: 'notify.kitchen_echo_announce' })).rejects.toThrow(/turned off/);
    setAmazonOn(app.db, true);
    await expect(askAlexa(app.db, ha, 'panel', { item: { id: album(1).id }, echo: 'notify.garage' })).rejects.toThrow(/Choose an Echo/);
    const answer = await askAlexa(app.db, ha, 'panel', { item: { id: album(1).id }, echo: 'notify.kitchen_echo_announce' });
    expect(answer).toMatchObject({ ok: true, echo_name: 'Kitchen', sentence: 'play the album Rumours by Fleetwood Mac on Amazon Music' });
    expect(said).toEqual([{ echo: 'notify.kitchen_echo_announce', words: 'play the album Rumours by Fleetwood Mac on Amazon Music' }]);
    expect(alexaNow()).toMatchObject({ echo: 'notify.kitchen_echo_announce', paused: false, item: { title: 'Rumours', via: 'alexa' } });
    expect((await controlAlexa(app.db, ha, 'panel', { echo: 'notify.kitchen_echo_announce', action: 'pause' })).now?.paused).toBe(true);
    expect(said.at(-1)?.words).toBe('pause');
    await expect(controlAlexa(app.db, ha, 'panel', { echo: 'notify.kitchen_echo_announce', action: 'buy' })).rejects.toThrow();
    expect((await controlAlexa(app.db, ha, 'panel', { echo: 'notify.kitchen_echo_announce', action: 'stop' })).now).toBeNull();
  } finally { app.db.close(); }
});

test('an Echo that does not answer says so, and the card keeps what it showed', async () => {
  const app = createApp(':memory:');
  const { ha } = echoHouse(false);
  try {
    setAmazonOn(app.db, true);
    offerAlexa([track(1, 'Dreams')]);
    expect(await askAlexa(app.db, ha, 'panel', { item: { id: track(1).id }, echo: 'notify.study_echo_dot_announce' })).toEqual({ ok: false, message: 'Study didn’t answer. Try again.' });
    expect(alexaNow()).toBeNull();
  } finally { app.db.close(); }
});

test('the home Echo is the one named like the wall\'s room, or the first', () => {
  const echos = [{ id: 'notify.a', name: 'Bedroom' }, { id: 'notify.b', name: 'Kitchen' }];
  expect(homeEcho(echos, 'Kitchen')).toBe('notify.b');
  expect(homeEcho(echos, 'Garage')).toBe('notify.a');
  expect(homeEcho([], 'Kitchen')).toBeNull();
});

test('an Alexa pick never reaches Music Assistant: an alexa:// id must be marked as Alexa\'s', () => {
  expect(() => musicItem({ id: 'alexa://playlist/3', type: 'playlist', title: 'x', subtitle: '', art: null })).toThrow();
  expect(musicItem({ id: 'alexa://playlist/3', type: 'playlist', title: 'x', subtitle: '', art: null, via: 'alexa' }).via).toBe('alexa');
  expect(() => musicItem({ ...track(1), via: 'sonos' })).toThrow();
});

test('export and restore: music/amazon.json once a parent sets it, and older exports without it still restore', () => {
  const app = createApp(':memory:'); seedUsers(app.db);
  const fresh = createApp(':memory:'); seedUsers(fresh.db);
  const older = createApp(':memory:'); seedUsers(older.db);
  try {
    expect(exportAmazon(app.db)).toBeNull();
    expect(exportMusic(app.db)).toEqual([]);
    setAmazonOn(app.db, true);
    addPick(app.db, "Today's Country", 'playlist'); addPick(app.db, 'Dinner Jazz', 'station');
    const files = exportMusic(app.db);
    expect(files.map(f => f.path)).toEqual(['music/amazon.json', 'music/hearts.json', 'music/home-speakers.json']);
    expect(JSON.parse(files[0]!.content as string)).toEqual({ on: true, picks: [{ name: "Today's Country", kind: 'playlist' }, { name: 'Dinner Jazz', kind: 'station' }] });
    const people = { list: fresh.db.query<{ id: string; username: string }, []>('SELECT id, username FROM users').all(), byUsername: (u: unknown) => fresh.db.query<{ id: string }, [string]>('SELECT id FROM users WHERE username=?').get(String(u))?.id ?? null };
    restoreMusic(fresh.db, files, people as never);
    expect(exportMusic(fresh.db)).toEqual(files);
    const before = files.filter(f => f.path !== 'music/amazon.json');
    restoreMusic(older.db, before, people as never);
    expect(exportAmazon(older.db)).toBeNull();
    expect(() => restoreAmazon(older.db, { on: true, picks: [{ name: 'x', kind: 'podcast' }] })).toThrow();
  } finally { app.db.close(); fresh.db.close(); older.db.close(); }
});

test('a parent sets it in Settings: on, picks added and taken off, each audited; the family cannot', async () => {
  const app = createApp(':memory:'); seedUsers(app.db);
  const cookies = new Map<string, string>();
  const call = async (method: string, path: string, body?: unknown, who = 'alex', status = 200) => {
    const id = userId(who);
    if (!cookies.has(id)) { const token = `amazon-fixture-${id}`; app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(sha256(token), id, new Date().toISOString(), '2099-01-01T00:00:00Z'); cookies.set(id, `${COOKIE}=${token}`); }
    const r = await app.fetch(new Request(`http://burrow.local/api/m/music${path}`, { method, headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie: cookies.get(id)!, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const value = await r.json() as any; expect(r.status, JSON.stringify(value)).toBe(status); return value;
  };
  try {
    const parent = app.db.query<{ username: string }, []>("SELECT username FROM users WHERE role='admin' ORDER BY sort LIMIT 1").get()!.username;
    const child = app.db.query<{ username: string }, []>("SELECT username FROM users WHERE role='member' ORDER BY sort LIMIT 1").get()!.username;
    expect((await call('GET', '/amazon/keeper', undefined, parent)).on).toBe(false);
    await call('PUT', '/amazon/keeper', { on: true }, parent);
    const pick = await call('POST', '/amazon/picks', { name: '  Kids’ Pop   Party ', kind: 'playlist' }, parent);
    expect(pick).toMatchObject({ name: 'Kids’ Pop Party', kind: 'playlist' });
    await call('POST', '/amazon/picks', { name: 'Kids’ Pop Party', kind: 'playlist' }, parent, 400);
    await call('POST', '/amazon/picks', { name: '!!!', kind: 'playlist' }, parent, 400);
    const page = await call('GET', '/amazon/keeper', undefined, parent);
    expect(page).toMatchObject({ on: true, picks: [{ name: 'Kids’ Pop Party' }] });
    // The family sees the picks as Browse shows them, and cannot change them.
    expect((await call('GET', '/amazon', undefined, child)).picks).toEqual([pickItem(pick)]);
    await call('PUT', '/amazon/keeper', { on: false }, child, 403);
    await call('DELETE', `/amazon/picks/${pick.id}`, undefined, parent);
    await call('DELETE', `/amazon/picks/${pick.id}`, undefined, parent, 400);
    const actions = recentAudit(app.db, 50).map((row: { action: string }) => row.action);
    expect(actions).toContain('music.amazon.on');
    expect(actions.filter((a: string) => a === 'music.amazon.pick')).toHaveLength(2);
  } finally { app.db.close(); }
});
