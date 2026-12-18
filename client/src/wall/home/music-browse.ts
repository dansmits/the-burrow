import type { MusicEntry, MusicItem, MusicSections } from '../../api.ts';
import { musicSource, musicSourceOrder, type MusicSource } from '../../music-source.ts';

/**
 * Browse and search on the kitchen wall (approved mockup var/mockup-music-browse.html,
 * Dan 2026-12-14). Nothing scrolls on the wall, so every list here is paged: ten tiles,
 * six songs, five rows in each search column.
 */
export const WALL_BROWSE_TILES = 10;
export const WALL_BROWSE_SONGS = 6;
export const WALL_BROWSE_GROUP_ROWS = 5;
/** How long the wall waits after the last key before it searches. */
export const WALL_SEARCH_WAIT_MS = 450;

/** One page of a list, and how many pages there are; a page past the end shows the last one. */
export function wallPage<T>(list: readonly T[], page: number, size: number): { shown: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { shown: list.slice(at * size, (at + 1) * size), page: at, pages };
}

/** The entries under one genre chip; no chip shows them all. */
export function wallGenreEntries(entries: readonly MusicEntry[], genre: string | null): MusicEntry[] {
  return genre === null ? [...entries] : entries.filter((e) => e.kind === 'item' && e.genres.includes(genre));
}

export type WallSource = MusicSource;
/** Where a folder path or item id comes from, said in words with a short mark for its tile. */
export const wallSource = musicSource;
/** Sources in the order a family reaches for them: Spotify, SiriusXM, the library, then the rest. */
export const wallSourceOrder = musicSourceOrder;

const KIND: Record<MusicItem['type'], string> = { track: 'Song', album: 'Album', artist: 'Artist', playlist: 'Playlist', radio: 'Station' };
/** What a thing is, in words: "Playlist", "Station". */
export const wallKind = (item: MusicItem): string => KIND[item.type];

/** A tile's second line: who made it, or what it is and where it is from. */
export function wallTileLine(item: MusicItem): string {
  if (item.subtitle) return item.subtitle;
  return `${wallSource(item.id).name} · ${wallKind(item).toLowerCase()}`;
}

/** Opening a playlist, album or artist shows what is inside; a song or station only plays. */
export const wallOpens = (item: MusicItem): boolean => item.type === 'playlist' || item.type === 'album' || item.type === 'artist';

/** Two letters for a tile with no picture. */
export function wallInitials(title: string): string {
  const words = title.replace(/['’]/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean);
  if (!words.length) return '♪';
  return (words.length === 1 ? words[0]!.slice(0, 2) : words[0]!.charAt(0) + words[1]!.charAt(0)).toUpperCase();
}

/** The three best matches shown above the keyboard while typing: an artist, a song and a station first. */
export function wallQuickMatches(sections: MusicSections | null): MusicItem[] {
  if (!sections) return [];
  const firsts = [sections.artists[0], sections.songs[0], sections.radio?.[0]];
  const rest = [...sections.songs.slice(1), ...sections.playlists, ...sections.albums, ...(sections.radio ?? []).slice(1), ...sections.artists.slice(1)];
  const picked: MusicItem[] = [];
  for (const item of [...firsts, ...rest]) {
    if (item && !picked.some((p) => p.id === item.id)) picked.push(item);
    if (picked.length === 3) break;
  }
  return picked;
}

export type WallSearchGroup = { key: 'songs' | 'artists' | 'collections' | 'radio'; title: string; items: MusicItem[] };
/** Search results in four columns, every source mixed in: songs, artists, albums with playlists, stations. */
export function wallSearchGroups(sections: MusicSections): WallSearchGroup[] {
  return [
    { key: 'songs', title: 'Songs', items: sections.songs },
    { key: 'artists', title: 'Artists', items: sections.artists },
    { key: 'collections', title: 'Albums & playlists', items: [...sections.albums, ...sections.playlists] },
    { key: 'radio', title: 'Radio', items: sections.radio ?? [] },
  ];
}

// ---- Amazon Music played by Alexa (approved mockup var/mockup-music-amazon.html) ----

/** Something Alexa is asked for: one of a parent's Amazon picks, or anything played that way before. */
export const viaAlexa = (item: MusicItem): boolean => item.via === 'alexa' || item.id.startsWith('alexa://');

/** What Alexa can be asked for from the catalogue: songs, albums and artists (Spotify's playlists and stations it can't find by name). */
export const alexaCan = (item: MusicItem): boolean => item.type === 'track' || item.type === 'album' || item.type === 'artist';

/** Search results inside Amazon Music: songs, artists and albums only. */
export function alexaSearchGroups(sections: MusicSections): WallSearchGroup[] {
  return [
    { key: 'songs', title: 'Songs', items: sections.songs },
    { key: 'collections', title: 'Albums', items: sections.albums },
    { key: 'artists', title: 'Artists', items: sections.artists },
  ];
}

/** A name as Alexa hears it, the way the server says it (server/modules/music/amazon.ts `spokenName`). */
export function alexaSpoken(raw: string): string {
  return [...raw.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0]!.replace(/&/g, ' and ').replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}' .]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 80).join('').trim();
}

/** The sentence an Echo will hear, as the server builds it (`amazonSentence`), to show before it is sent. */
export function alexaHears(item: MusicItem, shuffle = false): string {
  const name = alexaSpoken(item.title);
  const by = alexaSpoken(item.subtitle.split(',')[0] ?? '');
  const verb = shuffle ? 'shuffle' : 'play';
  if (item.id.startsWith('alexa://')) {
    if (item.subtitle === 'Amazon station') return `play the ${name} station on Amazon Music`;
    if (item.subtitle === 'Amazon genre') return `play ${name} music on Amazon Music`;
    return `${verb} the playlist ${name} on Amazon Music`;
  }
  if (item.type === 'track') return by ? `play ${name} by ${by} on Amazon Music` : `play ${name} on Amazon Music`;
  if (item.type === 'album') return by ? `${verb} the album ${name} by ${by} on Amazon Music` : `${verb} the album ${name} on Amazon Music`;
  return `${verb} songs by ${name} on Amazon Music`;
}
