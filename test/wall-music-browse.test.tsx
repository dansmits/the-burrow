import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import type { MusicEntry, MusicItem, MusicSections } from '../client/src/api.ts';
import { MusicBrowse } from '../client/src/wall/home/MusicBrowse.tsx';
import {
  WALL_BROWSE_GROUP_ROWS, WALL_BROWSE_SONGS, WALL_BROWSE_TILES, wallGenreEntries, wallInitials, wallOpens, wallPage,
  wallQuickMatches, wallSearchGroups, wallSource, wallSourceOrder, wallTileLine,
} from '../client/src/wall/home/music-browse.ts';
import { KEYBOARD_BOX } from '../client/src/wall/kit/Keyboard.tsx';

// Browse on the kitchen wall (approved mockup var/mockup-music-browse.html, Dan 2026-12-14).

const item = (id: string, type: MusicItem['type'], title: string, subtitle = ''): MusicItem => ({ id, type, title, subtitle, art: null });
const hits1 = item('siriusxm://radio/hits1', 'radio', 'SiriusXM Hits 1', 'Pop');
const pop90 = item('library://playlist/22', 'playlist', '90s Pop', 'Spotify');
const song = item('spotify:track:1234567890123456789012', 'track', 'Wannabe', 'Spice Girls');
const artist = item('library://artist/6', 'artist', 'Taylor Swift');

test('paging: ten tiles, six songs, five rows a search column, and a page past the end shows the last', () => {
  expect([WALL_BROWSE_TILES, WALL_BROWSE_SONGS, WALL_BROWSE_GROUP_ROWS]).toEqual([10, 6, 5]);
  const list = Array.from({ length: 23 }, (_, i) => i);
  expect(wallPage(list, 0, 10)).toEqual({ shown: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], page: 0, pages: 3 });
  expect(wallPage(list, 9, 10)).toMatchObject({ shown: [20, 21, 22], page: 2 });
  expect(wallPage([], 0, 10)).toEqual({ shown: [], page: 0, pages: 1 });
});

test('genres: a chip shows only its stations, folders and all; no chip shows everything', () => {
  const entries: MusicEntry[] = [
    { kind: 'item', item: hits1, genres: ['Pop'] },
    { kind: 'item', item: item('siriusxm://radio/nfl', 'radio', 'NFL'), genres: ['Play-by-Play'] },
    { kind: 'folder', path: 'siriusxm://more', title: 'More', subtitle: '', art: null },
  ];
  expect(wallGenreEntries(entries, 'Pop')).toEqual([entries[0]!]);
  expect(wallGenreEntries(entries, null)).toHaveLength(3);
});

test('sources: Spotify, SiriusXM, the library, then the rest, each named in words', () => {
  const order = wallSourceOrder([{ path: 'ambient_sounds://' }, { path: 'builtin://' }, { path: 'siriusxm://' }, { path: 'spotify--PXx32vFw://' }]);
  expect(order.map((s) => wallSource(s.path).name)).toEqual(['Spotify', 'SiriusXM', 'Library', 'Ambient sounds']);
  expect(wallSource('spotify:track:1234567890123456789012').key).toBe('spotify');
  expect(wallTileLine(item('siriusxm://radio/x', 'radio', 'X'))).toBe('SiriusXM · station');
  expect(wallTileLine(pop90)).toBe('Spotify');
  expect(wallInitials('SiriusXM Hits 1')).toBe('SH');
  expect(wallOpens(pop90) && wallOpens(artist) && !wallOpens(hits1) && !wallOpens(song)).toBe(true);
});

test('search: three quick matches while typing (an artist, a song, a station first) and four columns after', () => {
  const sections: MusicSections = { songs: [song, item('spotify:track:2234567890123456789012', 'track', 'Torn')], artists: [artist], albums: [], playlists: [pop90], radio: [hits1] };
  expect(wallQuickMatches(sections).map((i) => i.title)).toEqual(['Taylor Swift', 'Wannabe', 'SiriusXM Hits 1']);
  expect(wallQuickMatches({ ...sections, artists: [], radio: [] }).map((i) => i.title)).toEqual(['Wannabe', 'Torn', '90s Pop']);
  expect(wallQuickMatches(null)).toEqual([]);
  expect(wallSearchGroups(sections).map((g) => [g.title, g.items.length])).toEqual([['Songs', 2], ['Artists', 1], ['Albums & playlists', 1], ['Radio', 1]]);
});

const browse = (recents: MusicItem[]) => renderToStaticMarkup(createElement(MusicBrowse, {
  recents, where: 'Kitchen + Study', busy: false, problem: '', onPlay: () => {}, onRooms: () => {}, onClose: () => {},
}));

test('home: search across the top, where it plays, and Jump back in with a play button on each of the last plays', () => {
  const html = browse([hits1, pop90]);
  expect(html).toContain('Search songs, artists, albums, playlists and stations');
  expect(html).toContain('Plays in</em>Kitchen + Study');
  expect(html).toContain('Jump back in');
  expect((html.match(/data-music="browse-play"/g) ?? []).length).toBe(2);
  expect(html).toContain('aria-label="Open 90s Pop"');
  expect(html).toContain('aria-label="Play SiriusXM Hits 1"');
  expect(browse([])).toContain('What you play from the wall shows here');
});

test('hearted: the family\'s hearted lists moved off the card open from a Hearted tile beside the sources', () => {
  const lists = [{ id: 'spotify:playlist:37i9dQZF1DX4o1oenSJRJd', type: 'playlist' as const, title: '2000s Hip-Hop', subtitle: 'Family' }];
  const withLists = renderToStaticMarkup(createElement(MusicBrowse, {
    recents: [], lists, where: 'Kitchen', busy: false, problem: '', onPlay: () => {}, onRooms: () => {}, onClose: () => {},
  }));
  // Before the sources answer, Browse waits; the Hearted tile sits in the sources grid once they do.
  expect(withLists).toContain('Finding your sources');
  const source = readFileSync(new URL('../client/src/wall/home/MusicBrowse.tsx', import.meta.url), 'utf8');
  expect(source).toContain('data-music="browse-hearted"');
  expect(source).toContain("kind: 'hearted'");
  expect(browse([])).not.toContain('browse-hearted');
});

test('card geometry: Browse and Plays in on the card, and every room button in Plays in, are 64 px or more', () => {
  const css = readFileSync(new URL('../client/src/wall/wall.css', import.meta.url), 'utf8');
  for (const rule of ['.wall-music-big {', '.wall-music-vol {', '.wall-music-several {', '.wall-music-room {']) {
    const body = css.slice(css.indexOf(rule), css.indexOf('}', css.indexOf(rule)));
    const height = /(?:^|[\s;{])height: (\d+)px/.exec(body);
    expect(Number(height?.[1]), rule).toBeGreaterThanOrEqual(64);
  }
});

test('geometry: the keyboard fits inside Browse, and every Browse button is 64 px or more with text 20 px or more', () => {
  const css = readFileSync(new URL('../client/src/wall/wall.css', import.meta.url), 'utf8');
  const card = /\.wb-card \{ width: (\d+)px; padding: \d+px (\d+)px/.exec(css)!;
  expect(Number(card[1]) - 2 * Number(card[2])).toBeGreaterThanOrEqual(KEYBOARD_BOX.width);
  const browseCss = css.slice(css.indexOf('/* Browse (approved mockup'));
  for (const [, px] of browseCss.matchAll(/font(?:-size)?:[^;]*?(\d+)px/g)) expect(Number(px)).toBeGreaterThanOrEqual(20);
  for (const rule of ['.wb-btn {', '.wb-tile-play {', '.wb-go {']) {
    const body = browseCss.slice(browseCss.indexOf(rule), browseCss.indexOf('}', browseCss.indexOf(rule)));
    const height = /(?:^|[\s;{])height: (\d+)px/.exec(body);
    expect(Number(height?.[1]), rule).toBeGreaterThanOrEqual(64);
  }
});

test('no announce: Browse only ever plays music, through the card', () => {
  const source = readFileSync(new URL('../client/src/wall/home/MusicBrowse.tsx', import.meta.url), 'utf8');
  expect(source).not.toMatch(/announce|\btts\b|dinner|\bspells?\b|map_spells/i);
  expect(source).not.toContain('panelMusicPlay');
});

test('starting: a play the server could not confirm counts as started once a room it went to plays something new', async () => {
  const { wallStartFrom, wallStarted } = await import('../client/src/wall/home/music-live.ts');
  const room = (state: 'Playing' | 'Idle', title: string) => ({ id: 'media_player.kitchen', name: 'Kitchen', state, playable: true, reason: null, title, artist: '', volume: .2, members: ['media_player.kitchen'], group_names: ['Kitchen'] });
  const at = (r: ReturnType<typeof room>) => ({ connected: true, rooms: [r], lists: [], home: 'media_player.kitchen' });
  const idle = wallStartFrom(at(room('Idle', '')), ['media_player.kitchen'], 0);
  expect(wallStarted(at(room('Idle', '')), idle)).toBe(false);
  expect(wallStarted(at(room('Playing', 'You May Be Right (80)')), idle)).toBe(true);
  const busy = wallStartFrom(at(room('Playing', 'Old song')), ['media_player.kitchen'], 0);
  expect(wallStarted(at(room('Playing', 'Old song')), busy)).toBe(false);
  expect(wallStarted(at(room('Playing', 'New song')), busy)).toBe(true);
});
