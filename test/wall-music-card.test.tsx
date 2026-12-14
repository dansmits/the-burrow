import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import type { WallMusicRoom, WallMusicState } from '../client/src/api.ts';
import { MusicCard } from '../client/src/wall/home/MusicCard.tsx';
import { MusicSheet } from '../client/src/wall/home/MusicSheet.tsx';
import {
  WALL_MUSIC_POLL_MS, wallNowPlaying, wallPickRoom, wallPlayRooms, wallShownRooms, wallTakeoverWords, wallToggleRoom, wallVolumeStep, wallVolumeWords, wallWhere,
} from '../client/src/wall/home/music-live.ts';
import type { WallMusic } from '../client/src/wall/home/useWallMusic.ts';

// The kitchen wall's Music card, pass 2 (run ISA burrow-wall-command-center F5).

const KITCHEN = 'media_player.starter_kitchen';
const STUDY = 'media_player.starter_study';
const kids_2 = 'media_player.starter_kids_room_1';
const room = (id: string, name: string, extra: Partial<WallMusicRoom> = {}): WallMusicRoom => ({
  id, name, state: 'Idle', playable: true, reason: null, title: '', artist: '', volume: 0.3, members: [id], group_names: [name], ...extra,
});
const lists = Array.from({ length: 9 }, (_, i) => ({ id: `spotify:playlist:${String(i).padStart(22, '0')}`, type: 'playlist' as const, title: `List ${i}`, subtitle: 'Family' }));
const house = (rooms: WallMusicRoom[]): WallMusicState => ({ connected: true, rooms, lists, home: KITCHEN });
const idleHouse = () => house([
  room(KITCHEN, 'Kitchen'), room(STUDY, 'Study'),
  room(kids_2, 'Kids 2', { state: 'Offline', playable: false, reason: "Not answering · check it's plugged in" }),
]);
const live = (state: WallMusicState | null, extra: Partial<WallMusic> = {}): WallMusic => ({ state, busy: false, problem: '', question: null, starting: false, run: () => {}, ...extra });
const card = (state: WallMusicState | null) => renderToStaticMarkup(createElement(MusicCard, { map: null, busy: false, problem: '', onMedia: () => {}, music: live(state) }));

test('now playing: a group shows once by its leader with its title, and the card reads the speakers every 4 s', () => {
  expect(WALL_MUSIC_POLL_MS).toBeLessThan(5_000);
  const state = house([
    room(KITCHEN, 'Kitchen', { state: 'Playing', title: 'Carol of the Bells', artist: 'Pentatonix', members: [KITCHEN, STUDY] }),
    room(STUDY, 'Study', { state: 'Playing', title: 'Carol of the Bells', artist: 'Pentatonix', members: [KITCHEN, STUDY] }),
  ]);
  expect(wallNowPlaying(state)).toMatchObject({ room: KITCHEN, title: 'Carol of the Bells', by: 'Pentatonix', rooms: 'Kitchen + 1 room', state: 'playing' });
  const html = card(state);
  expect(html).toContain('Carol of the Bells');
  expect(html).toContain('Kitchen + 1 room · Playing');
  expect(html).toContain('data-playing="true"');
});

test('controls: back, pause and next are on the card while music plays, each a labelled button', () => {
  const html = card(house([room(KITCHEN, 'Kitchen', { state: 'Playing', title: 'Psalm 23' })]));
  for (const label of ['Back', 'Pause', 'Next']) expect(html).toContain(`aria-label="${label}"`);
  expect(card(house([room(KITCHEN, 'Kitchen', { state: 'Paused', title: 'Psalm 23' })]))).toContain('aria-label="Play"');
});

test('idle: with nothing playing the card says "Nothing playing" in words and offers no player buttons', () => {
  const html = card(idleHouse());
  expect(html).toContain('Nothing playing');
  expect(html).not.toContain('aria-label="Pause"');
  expect(html).not.toContain('aria-label="Next"');
});

test('simple card: under what plays there is only Browse and "Plays in" with the room, no lists or rooms chips', () => {
  const html = card(idleHouse());
  expect(html).toContain('Browse to play something');
  expect(html).toContain('data-music="browse-open"');
  expect(html).toMatch(/data-music="rooms"[^>]*>.*?Plays in.*?Kitchen/s);
  expect(html).not.toContain('data-music="list"');
  expect(html).not.toContain('data-music="more"');
  expect(wallPlayRooms(idleHouse(), [])).toBeUndefined();
  expect(wallWhere(idleHouse(), [])).toBe('Kitchen');
  expect(wallWhere(idleHouse(), [STUDY, kids_2])).toBe('Study');
});

test('plays in: a tap makes that room the only one, so a room chosen earlier never stays chosen out of sight', () => {
  const state = idleHouse();
  // The bug (Dan 2026-12-14): Family Room stayed chosen behind a later pick, and music went there too.
  expect(wallPickRoom(state, [STUDY], KITCHEN, false)).toEqual([KITCHEN]);
  expect(wallPickRoom(state, [KITCHEN], KITCHEN, false)).toEqual([KITCHEN]);
  expect(wallPickRoom(state, [STUDY], kids_2, false)).toEqual([STUDY]);
  // "Several rooms" adds and removes instead.
  expect(wallPickRoom(state, [KITCHEN], STUDY, true)).toEqual([KITCHEN, STUDY]);
  expect(wallPickRoom(state, [KITCHEN, STUDY], KITCHEN, true)).toEqual([STUDY]);
  // With none chosen, the wall's own room shows as chosen, because that is where music goes.
  expect(wallShownRooms(state, [])).toEqual([KITCHEN]);
  const html = renderToStaticMarkup(createElement(MusicSheet, {
    state, live: live(state), nowPlaying: null, chosen: [], onChosen: () => {}, onClose: () => {},
  }));
  expect(html).toMatch(/data-room="media_player.starter_kitchen" data-picked="true"/);
  expect(html).toMatch(/data-room="media_player.starter_study" data-picked="false"/);
  expect(html).toContain('data-music="several"');
  expect(html).not.toContain('data-music="sheet-list"');
});

test('playlist: a list goes to the chosen rooms the house can reach', () => {
  expect(wallPlayRooms(idleHouse(), [STUDY, kids_2])).toEqual([STUDY]);
});

test('rooms and unavailable: the sheet lists every speaker in words, and one the house cannot reach cannot be chosen', () => {
  const state = idleHouse();
  expect(wallToggleRoom(state, [], kids_2)).toEqual([]);
  expect(wallToggleRoom(state, [], STUDY)).toEqual([STUDY]);
  expect(wallToggleRoom(state, [STUDY], STUDY)).toEqual([]);
  const html = renderToStaticMarkup(createElement(MusicSheet, {
    state, live: live(state), nowPlaying: null, chosen: [STUDY], onChosen: () => {}, onClose: () => {},
  }));
  expect(html).toContain('Kids 2');
  expect(html).toMatch(/data-room="media_player.starter_kids_room_1"[^>]*data-unavailable="true"/);
  expect(html).toContain("Not answering · check it&#x27;s plugged in");
  expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Study: Idle, chosen"/);
});

test('volume: − and + step by 5% between silent and full, with no ceiling, and say the level in words', () => {
  expect(wallVolumeStep(0.3, 1)).toBe(0.35);
  expect(wallVolumeStep(0.98, 1)).toBe(1);
  expect(wallVolumeStep(0.02, -1)).toBe(0);
  expect(wallVolumeWords(1)).toBe('100%');
  const state = idleHouse();
  const html = renderToStaticMarkup(createElement(MusicSheet, {
    state, live: live(state), nowPlaying: null, chosen: [], onChosen: () => {}, onClose: () => {},
  }));
  expect(html).toContain('aria-label="Kitchen louder"');
  expect(html).toContain('aria-label="Kitchen quieter"');
  expect(html).not.toContain('aria-label="Kids 2 louder"');
});

test('takeover: the question names whose music it is and what will play instead', () => {
  const words = wallTakeoverWords({ outcome: 'takeover', confirmation: 'c', question: { people: [{ room: 'Kitchen', name: 'Nora', title: 'Song', tv: false }], requested: 'Worship', rooms: ['Kitchen'], grouped_message: null } });
  expect(words).toBe("Nora's music is playing in Kitchen. Play Worship instead?");
});

test('no announce: the wall card only ever calls the music routes for play, control and group', () => {
  const source = ['MusicCard.tsx', 'MusicSheet.tsx', 'useWallMusic.ts', 'music-live.ts']
    .map((f) => readFileSync(new URL(`../client/src/wall/home/${f}`, import.meta.url), 'utf8')).join('\n');
  expect(source).toContain('panelMusicPlay');
  expect(source).not.toMatch(/announce|tts|dinner|spell/i);
});

test('now playing: reads start every 4 s, so a slow answer is followed at once and a change shows within 5 s', async () => {
  const { wallNextRead } = await import('../client/src/wall/home/music-live.ts');
  expect(wallNextRead(0, 300)).toBe(3_700);
  expect(wallNextRead(0, 6_000)).toBe(0);
});

test('controls: with two rooms playing, Pause keeps the card on the room it paused, so the next tap plays that room again', async () => {
  const { wallKeepRoom } = await import('../client/src/wall/home/music-live.ts');
  const BEDROOM = 'media_player.starter_primary_bedroom';
  const both = house([
    room(KITCHEN, 'Kitchen', { state: 'Paused', title: 'Carol of the Bells' }),
    room(BEDROOM, 'Master Bedroom', { state: 'Playing', title: 'Hamilton' }),
  ]);
  const now = 1_000_000;
  const keep = wallKeepRoom(both, KITCHEN, { room: KITCHEN, at: now - 2_000 }, now);
  expect(keep).toBe(KITCHEN);
  expect(wallNowPlaying(both, KITCHEN, keep)).toMatchObject({ room: KITCHEN, state: 'paused' });
  // Without the wall's own pause, or long after it, the playing room comes first as before.
  expect(wallKeepRoom(both, KITCHEN, null, now)).toBeNull();
  expect(wallKeepRoom(both, KITCHEN, { room: KITCHEN, at: now - 11 * 60_000 }, now)).toBeNull();
  expect(wallNowPlaying(both, KITCHEN, null)).toMatchObject({ room: BEDROOM, state: 'playing' });
  // A room the card shows while it plays stays first even when another room started later.
  const playing = house([room(KITCHEN, 'Kitchen', { state: 'Playing', title: 'A' }), room(BEDROOM, 'Master Bedroom', { state: 'Playing', title: 'B' })]);
  expect(wallNowPlaying(playing, BEDROOM, wallKeepRoom(playing, BEDROOM, null, now))).toMatchObject({ room: BEDROOM });
});

test('starting: while a play is on its way the card says where it is starting, with the bars, instead of a problem', () => {
  const state = { connected: true, rooms: [], lists: [], home: 'media_player.kitchen' } as WallMusicState;
  const html = renderToStaticMarkup(createElement(MusicCard, { map: null, busy: false, problem: '', onMedia: () => {}, music: live(state, { starting: true, problem: 'The command was sent; the speaker result is unknown.' }) }));
  expect(html).toContain('data-music="starting"');
  expect(html).toContain('Starting in the Kitchen…');
  expect(html).toContain('class="wall-eq"');
  expect(html).not.toContain('speaker result is unknown');
});
