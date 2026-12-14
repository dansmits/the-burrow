export type MusicType = 'track' | 'album' | 'artist' | 'playlist' | 'radio';

/**
 * Schemes that name a place on the network or disk, never a Music Assistant provider: an id
 * spelled with one of them could make Music Assistant stream an arbitrary address. Music
 * Assistant's own ids are `<provider>://<type>/<item>`, the provider a lowercase domain with an
 * optional `--<instance>` suffix (`spotify--PXx32vFw`, `siriusxm`, `library`); Home Assistant's
 * `media-source://` (announcements, cameras) cannot be spelled that way at all.
 */
const ADDRESS_SCHEMES = new Set(['http', 'https', 'file', 'ftp', 'ftps', 'sftp', 'smb', 'nfs', 'rtsp', 'rtmp', 'rtp', 'udp', 'tcp', 'ws', 'wss', 'data', 'blob', 'javascript', 'media', 'icecast', 'mms']);

export function musicIdType(id: unknown): MusicType | null {
  if (typeof id !== 'string' || id.length > 200) return null;
  const spotify = /^spotify:(track|album|artist|playlist):[A-Za-z0-9]{22}$/.exec(id);
  if (spotify) return spotify[1] as MusicType;
  const ma = /^([a-z][a-z0-9_]{0,39}(?:--[A-Za-z0-9]{1,32})?):\/\/(track|album|artist|playlist|radio)\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(id);
  if (!ma || ADDRESS_SCHEMES.has(ma[1]!)) return null;
  // Spotify is spelled `spotify:<type>:<id>` so hearts outlive a re-added account; its Music Assistant spelling never stands alone.
  if (/^spotify(?:--|$)/.test(ma[1]!)) return null;
  if (ma[1] === 'library' && !(/^[1-9][0-9]{0,15}$/.test(ma[3]!) && Number.isSafeInteger(Number(ma[3])))) return null;
  return ma[2] as MusicType;
}

/** A Spotify item from the configured provider is spelled `spotify:<type>:<id>`, so hearts and recents match across doors; any other Music Assistant id stays as Music Assistant spells it. */
export function normalizeMusicId(uri: unknown, provider = process.env.BURROW_MUSIC_ASSISTANT_PROVIDER ?? 'spotify--sample'): string | null {
  if (typeof uri !== 'string') return null;
  if (/^spotify:/.test(uri)) return musicIdType(uri) ? uri : null;
  const match = /^([^:]+):\/\/(track|album|artist|playlist)\/([A-Za-z0-9]{22})$/.exec(uri);
  if (match && match[1] === provider) return `spotify:${match[2]}:${match[3]}`;
  return musicIdType(uri) ? uri : null;
}

/** The art Music Assistant's image proxy serves, read through the Burrow so the page never talks to Music Assistant itself. */
export const MUSIC_ART_PATH = '/api/m/music/art?id=';
export const PANEL_MUSIC_ART_PATH = '/api/panel/m/music/art?id=';

export function musicArtwork(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  if (/^https:\/\/(?:(?:i|mosaic)\.scdn\.co|(?:pickasso|image-cdn-ak)\.spotifycdn\.com)\/[A-Za-z0-9/_-]+$/.test(url)) return url;
  return /^\/api\/(?:panel\/)?m\/music\/art\?id=[0-9a-f]{64}$/.test(url) ? url : null;
}

/** The same art as the wall asks for it: the wall reads through its own LAN-only door. */
export const panelArtwork = (art: string | null): string | null => art?.startsWith(MUSIC_ART_PATH) ? PANEL_MUSIC_ART_PATH + art.slice(MUSIC_ART_PATH.length) : art;
/** Art as it is stored: always the family's door, whichever door it came through. */
export const portalArtwork = (art: string | null): string | null => art?.startsWith(PANEL_MUSIC_ART_PATH) ? MUSIC_ART_PATH + art.slice(PANEL_MUSIC_ART_PATH.length) : art;
