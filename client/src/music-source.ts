/** Where a Music Assistant folder path or item id comes from, in words, with a short mark for its picture. */
export type MusicSource = { key: 'spotify' | 'siriusxm' | 'library' | 'other'; name: string; mark: string };
export function musicSource(pathOrId: string): MusicSource {
  const scheme = pathOrId.split(':')[0]!.split('--')[0]!;
  if (scheme === 'spotify') return { key: 'spotify', name: 'Spotify', mark: '♫' };
  if (scheme === 'siriusxm') return { key: 'siriusxm', name: 'SiriusXM', mark: 'SXM' };
  if (scheme === 'library' || scheme === 'builtin' || scheme === 'demo') return { key: 'library', name: 'Library', mark: '❖' };
  const words = scheme.replace(/_/g, ' ');
  return { key: 'other', name: words.charAt(0).toUpperCase() + words.slice(1), mark: words.charAt(0).toUpperCase() || '♪' };
}

const ORDER: Record<MusicSource['key'], number> = { spotify: 0, siriusxm: 1, library: 2, other: 3 };
/** Sources in the order a family reaches for them: Spotify, SiriusXM, the library, then the rest as Music Assistant lists them. */
export function musicSourceOrder<T extends { path: string }>(sources: readonly T[]): T[] {
  return sources.map((s, i) => [s, i] as const).sort((a, b) => ORDER[musicSource(a[0].path).key] - ORDER[musicSource(b[0].path).key] || a[1] - b[1]).map(([s]) => s);
}
