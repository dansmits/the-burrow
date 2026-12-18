import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type AmazonView, type MusicEntry, type MusicFolder, type MusicItem, type MusicOpened, type MusicSections, type WallMusicList } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import {
  WALL_BROWSE_GROUP_ROWS, WALL_BROWSE_SONGS, WALL_BROWSE_TILES, WALL_SEARCH_WAIT_MS,
  wallGenreEntries, wallInitials, wallSourceOrder, wallKind, wallOpens, wallPage, wallQuickMatches, wallSearchGroups, wallSource, wallTileLine,
  alexaCan, alexaHears, alexaSearchGroups, viaAlexa,
} from './music-browse.ts';

/**
 * BROWSE on the kitchen wall (approved mockup var/mockup-music-browse.html, Dan 2026-12-14):
 * Music Assistant's own sources (Spotify, SiriusXM, the library), a level at a time, with
 * search across all of them on the wall's own keyboard and the wall's last five plays as
 * "Jump back in". The family's hearted lists open from a Hearted tile beside the sources (moved
 * off the card, approved mockup var/mockup-music.html, Dan 2026-12-14). Every list is paged, so nothing scrolls; every button is at least 64 px.
 * Playing goes back to the card (`onPlay`), which sends it to the chosen rooms and asks
 * before replacing a family member's music. It closes by itself after the wall's idle wait.
 */

type Level =
  | { kind: 'home' }
  | { kind: 'amazon' }
  | { kind: 'folder'; path: string; title: string }
  | { kind: 'open'; item: MusicItem }
  | { kind: 'hearted' }
  | { kind: 'search' };

const PLAY = <svg viewBox="0 0 24 24" aria-hidden="true" className="wb-fill"><path d="M7 4v16l13-8z" /></svg>;
const BACK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>;
const CHEVRON = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;
const SEARCH = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>;
const SHUFFLE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3" /></svg>;

function Art({ art, title, round = false }: { art: string | null; title: string; round?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [art]);
  return (
    <span className="wb-art" data-round={round ? 'true' : undefined}>
      {art && !failed ? <img src={art} alt="" draggable={false} onError={() => setFailed(true)} /> : <b aria-hidden="true">{wallInitials(title)}</b>}
    </span>
  );
}

function Pager({ page, pages, words, onPage }: { page: number; pages: number; words: string; onPage: (next: number) => void }) {
  if (pages <= 1) return <div className="wb-foot" />;
  return (
    <div className="wb-foot">
      <button type="button" className="wb-btn wb-round" aria-label="Previous page" data-music="browse-prev" disabled={page === 0} onClick={() => onPage(page - 1)}>‹</button>
      <span className="wb-page">{words}</span>
      <button type="button" className="wb-btn wb-round" aria-label="Next page" data-music="browse-next" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>›</button>
    </div>
  );
}

function Tile({ entry, busy, onFolder, onOpen, onPlay }: {
  entry: MusicEntry; busy: boolean; onFolder: (path: string, title: string) => void; onOpen: (item: MusicItem) => void; onPlay: (item: MusicItem) => void;
}) {
  if (entry.kind === 'folder') {
    return (
      <div className="wb-tile" data-music="browse-folder">
        <button type="button" className="wb-tile-open" onClick={() => onFolder(entry.path, entry.title)}>
          <Art art={entry.art} title={entry.title} />
          <span className="wb-t">{entry.title}</span>
          <span className="wb-s">{entry.subtitle || 'Folder'}</span>
        </button>
        <span className="wb-tile-mark" aria-hidden="true">{CHEVRON}</span>
      </div>
    );
  }
  const { item } = entry;
  const opens = wallOpens(item) && !item.id.startsWith('alexa://');
  return (
    <div className="wb-tile" data-music="browse-item" data-alexa={viaAlexa(item) ? 'true' : undefined}>
      <button type="button" className="wb-tile-open" disabled={!opens && busy} onClick={() => opens ? onOpen(item) : onPlay(item)} aria-label={opens ? `Open ${item.title}` : `Play ${item.title}`}>
        <Art art={item.art} title={item.title} round={item.type === 'artist'} />
        {viaAlexa(item) ? <span className="wb-tile-alexa">Alexa</span> : null}
        <span className="wb-t">{item.title}</span>
        <span className="wb-s">{viaAlexa(item) && !item.id.startsWith('alexa://') ? `Amazon Music · ${wallKind(item).toLowerCase()}` : wallTileLine(item)}</span>
      </button>
      <button type="button" className="wb-tile-play" data-music="browse-play" aria-label={`Play ${item.title}`} disabled={busy} onClick={() => onPlay(item)}>{PLAY}</button>
    </div>
  );
}

function Row({ item, busy, number, alexa = false, onOpen, onPlay }: { item: MusicItem; busy: boolean; number?: number; alexa?: boolean; onOpen: (item: MusicItem) => void; onPlay: (item: MusicItem) => void }) {
  const opens = wallOpens(item);
  const source = alexa ? { key: 'alexa', name: 'Alexa' } : wallSource(item.id);
  return (
    <button type="button" className="wb-row" data-music={opens ? 'browse-row-open' : 'browse-row-play'} disabled={!opens && busy} onClick={() => opens ? onOpen(item) : onPlay(item)}>
      {number !== undefined ? <span className="wb-n">{number}</span> : null}
      <Art art={item.art} title={item.title} round={item.type === 'artist'} />
      <span className="wb-w">
        <b>{item.title}</b>
        <small>{number === undefined ? <span className="wb-badge" data-source={source.key}>{source.name}</span> : null}{item.subtitle || wallKind(item)}</small>
      </span>
      <span className={opens ? 'wb-chev' : 'wb-go'} aria-hidden="true">{opens ? CHEVRON : PLAY}</span>
    </button>
  );
}

function Waiting({ words }: { words: string }) {
  return <div className="wb-state" role="status"><h3>{words}</h3></div>;
}
function Problem({ title, words, onRetry }: { title: string; words: string; onRetry?: () => void }) {
  return (
    <div className="wb-state" role="alert">
      <h3>{title}</h3>
      <p>{words}</p>
      {onRetry ? <button type="button" className="wb-btn" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}

type Loaded =
  | { key: string; folder: MusicFolder }
  | { key: string; opened: MusicOpened }
  | { key: string; problem: string };
const levelKey = (level: Level) => level.kind === 'folder' ? `folder:${level.path}` : level.kind === 'open' ? `open:${level.item.id}` : level.kind;

export function MusicBrowse({ recents, lists = [], where, busy, problem, onPlay, onRooms, onClose, amazon, echoName = '', onAskAlexa, onEchos }: {
  /** The wall's last five plays, newest first. */
  recents: MusicItem[];
  /** The family's hearted lists, hearted first, then saved playlists. */
  lists?: WallMusicList[];
  /** Where a tap plays, in words: "Kitchen", "Kitchen + Study". */
  where: string;
  busy: boolean;
  problem: string;
  onPlay: (item: MusicItem, shuffle: boolean) => void;
  onRooms: () => void;
  onClose: () => void;
  /** Amazon Music played by Alexa (approved mockup var/mockup-music-amazon.html): the parent's picks and the Echos. */
  amazon?: AmazonView;
  /** The Echo Alexa plays in, in words. */
  echoName?: string;
  onAskAlexa?: (item: MusicItem, shuffle: boolean) => void;
  onEchos?: () => void;
}) {
  const [stack, setStack] = useState<Level[]>([{ kind: 'home' }]);
  const level = stack[stack.length - 1]!;
  const [page, setPage] = useState(0);
  const [genre, setGenre] = useState<string | null>(null);
  const [chipPage, setChipPage] = useState(0);
  const [root, setRoot] = useState<MusicFolder | null>(null);
  const [rootProblem, setRootProblem] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(true);
  const [sections, setSections] = useState<MusicSections | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchProblem, setSearchProblem] = useState('');
  const [groupPages, setGroupPages] = useState<Record<string, number>>({});
  const [touched, setTouched] = useState(0);
  useWallHold(true, 'music browse', touched);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const id = setTimeout(() => close.current(), WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [touched]);

  // The sources, read once each time Browse opens.
  useEffect(() => {
    const controller = new AbortController();
    api.panelMusicFolder('', controller.signal)
      .then((folder) => { if (!controller.signal.aborted) { setRoot(folder); setRootProblem(''); } })
      .catch(() => { if (!controller.signal.aborted) setRootProblem('The music library is not answering. Try again in a moment.'); });
    return () => controller.abort();
  }, [retry]);

  // A folder or an opened playlist, album or artist: read when the level opens.
  const key = levelKey(level);
  useEffect(() => {
    if (level.kind !== 'folder' && level.kind !== 'open') return;
    const controller = new AbortController();
    const read = level.kind === 'folder'
      ? api.panelMusicFolder(level.path, controller.signal).then((folder): Loaded => ({ key, folder }))
      : api.panelMusicOpen(level.item.id, controller.signal).then((opened): Loaded => ({ key, opened }));
    read.then((next) => { if (!controller.signal.aborted) setLoaded(next); })
      .catch((error) => { if (!controller.signal.aborted) setLoaded({ key, problem: error instanceof Error && error.message ? error.message : 'The music library is not answering.' }); });
    return () => controller.abort();
    // The level's key names what to read; the level object itself is new on every render.
  }, [key, retry]);

  // Search as the keys are typed, once they stop for a moment.
  useEffect(() => {
    if (level.kind !== 'search') return;
    const words = query.trim();
    setGroupPages({});
    if (words.length < 2) { setSections(null); setSearching(false); setSearchProblem(''); return; }
    setSearching(true);
    const controller = new AbortController();
    const id = setTimeout(() => {
      api.panelMusicSearch(words, controller.signal)
        .then((result) => { if (!controller.signal.aborted) { setSections(result.sections); setSearchProblem(result.message ?? ''); } })
        .catch((error) => { if (!controller.signal.aborted) setSearchProblem(error instanceof Error && error.message ? error.message : 'Search is not answering.'); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, WALL_SEARCH_WAIT_MS);
    return () => { clearTimeout(id); controller.abort(); };
  }, [query, level.kind]);

  const go = (next: Level) => { setStack((s) => [...s, next]); setPage(0); setGenre(null); setChipPage(0); setLoaded(null); };
  const back = () => { setStack((s) => s.length > 1 ? s.slice(0, -1) : s); setPage(0); setGenre(null); setChipPage(0); setLoaded(null); };
  const openFolder = (path: string, title: string) => go({ kind: 'folder', path, title });
  const openItem = (item: MusicItem) => go({ kind: 'open', item });
  // Inside Amazon Music everything is asked of Alexa; a pick or an earlier Alexa play is, wherever it shows.
  const alexa = stack.some((l) => l.kind === 'amazon');
  const play = (item: MusicItem, shuffle = false) => (alexa || viaAlexa(item)) && onAskAlexa ? onAskAlexa(item, shuffle) : onPlay(item, shuffle);
  const startSearch = () => { setQuery(''); setTyping(true); setSections(null); go({ kind: 'search' }); };

  const crumbs = stack.slice(1).map((l) => l.kind === 'folder' ? l.title : l.kind === 'open' ? l.item.title : l.kind === 'hearted' ? 'Hearted' : l.kind === 'amazon' ? 'Amazon Music' : query.trim() && !typing ? `Search › “${query.trim()}”` : 'Search');
  const ready = loaded && loaded.key === key ? loaded : null;

  let body: ReactNode;
  if (level.kind === 'home') {
    const sources = wallSourceOrder(root?.entries.filter((e): e is Extract<MusicEntry, { kind: 'folder' }> => e.kind === 'folder') ?? []).slice(0, 4);
    const amazonOn = !!amazon?.on && !!onAskAlexa;
    const count = sources.length + (lists.length ? 1 : 0) + (amazonOn ? 1 : 0);
    const amazonSource = amazonOn ? (
      <button type="button" className="wb-src" data-music="browse-amazon" onClick={() => go({ kind: 'amazon' })}>
        <span className="wb-logo" data-source="alexa" aria-hidden="true">a♪</span>
        <span className="wb-src-words"><b>Amazon Music</b><small>Played by Alexa on an Echo</small></span>
        <span className="wb-chev" aria-hidden="true">{CHEVRON}</span>
      </button>
    ) : null;
    const hearted = lists.length ? (
      <button type="button" className="wb-src" data-music="browse-hearted" onClick={() => go({ kind: 'hearted' })}>
        <span className="wb-logo" data-source="hearted" aria-hidden="true">♥</span>
        <span className="wb-src-words"><b>Hearted</b><small>{`${lists.length} ${lists.length === 1 ? 'list' : 'lists'} the family loves`}</small></span>
        <span className="wb-chev" aria-hidden="true">{CHEVRON}</span>
      </button>
    ) : null;
    body = (
      <>
        <button type="button" className="wb-searchbar" data-music="browse-search" onClick={startSearch}>{SEARCH}<span>Search songs, artists, albums, playlists and stations</span></button>
        <div className="wb-colhead">Sources</div>
        {rootProblem ? <>{hearted ? <div className="wb-sources" data-count={1}>{hearted}</div> : null}<p className="wb-note" role="alert">{rootProblem} <button type="button" className="wb-btn" onClick={() => setRetry((n) => n + 1)}>Try again</button></p></>
          : !root ? <p className="wb-note" role="status">Finding your sources…</p>
          : root.message ? <>{hearted ? <div className="wb-sources" data-count={1}>{hearted}</div> : null}<p className="wb-note">{root.message}</p></>
          : (
            <div className="wb-sources" data-count={count} style={{ gridTemplateColumns: `repeat(${count === 4 ? 2 : count > 4 ? 3 : Math.max(1, count)}, minmax(0, 1fr))` }}>
              {hearted}
              {amazonSource}
              {sources.map((source) => {
                const from = wallSource(source.path);
                return (
                  <button key={source.path} type="button" className="wb-src" data-music="browse-source" onClick={() => openFolder(source.path, source.title)}>
                    <span className="wb-logo" data-source={from.key} aria-hidden="true">{from.mark}</span>
                    <span className="wb-src-words"><b>{source.title}</b><small>{source.subtitle}</small></span>
                    <span className="wb-chev" aria-hidden="true">{CHEVRON}</span>
                  </button>
                );
              })}
            </div>
          )}
        <div className="wb-colhead">Jump back in <em>recently played on the wall</em></div>
        {recents.length ? (
          <div className="wb-tiles" data-rows="1">
            {recents.slice(0, 5).map((item) => <Tile key={item.id} entry={{ kind: 'item', item, genres: [] }} busy={busy} onFolder={openFolder} onOpen={openItem} onPlay={play} />)}
          </div>
        ) : <p className="wb-note">What you play from the wall shows here, so it is one tap to play again.</p>}
      </>
    );
  } else if (level.kind === 'amazon') {
    const picks = amazon?.picks ?? [];
    const { shown, page: at, pages } = wallPage(picks, page, WALL_BROWSE_TILES);
    body = (
      <>
        <button type="button" className="wb-searchbar" data-music="browse-search" onClick={startSearch}>{SEARCH}<span>Find a song, album or artist for Alexa to play</span></button>
        <div className="wb-colhead">Our Amazon playlists &amp; stations <em>▶ asks Alexa</em></div>
        {!amazon?.echos.length ? <Problem title="No Echos yet" words="Home Assistant has no Echos, so Alexa has nowhere to play. A parent can check Home Assistant's Alexa Devices integration." />
          : picks.length ? (
            <>
              <div className="wb-tiles">
                {shown.map((item) => <Tile key={item.id} entry={{ kind: 'item', item, genres: [] }} busy={busy} onFolder={openFolder} onOpen={(i) => play(i)} onPlay={play} />)}
              </div>
              <Pager page={at} pages={pages} words={`Page ${at + 1} of ${pages}`} onPage={setPage} />
            </>
          ) : <Problem title="No Amazon playlists yet" words="A parent adds the ones the family plays in Settings › The House › Amazon Music, by the name the Amazon Music app shows. Until then, search above and Alexa will find it." />}
      </>
    );
  } else if (level.kind === 'hearted') {
    const items = lists.map((list): MusicEntry => ({ kind: 'item', item: { ...list, art: null }, genres: [] }));
    const { shown, page: at, pages } = wallPage(items, page, WALL_BROWSE_TILES);
    body = items.length ? (
      <>
        <div className="wb-tiles">
          {shown.map((entry) => entry.kind === 'item' ? <Tile key={entry.item.id} entry={entry} busy={busy} onFolder={openFolder} onOpen={openItem} onPlay={play} /> : null)}
        </div>
        <Pager page={at} pages={pages} words={`Page ${at + 1} of ${pages}`} onPage={setPage} />
      </>
    ) : <Problem title="Nothing hearted yet" words="Heart a playlist or album in Music and it shows here." />;
  } else if (level.kind === 'folder') {
    if (!ready) body = <Waiting words="Opening…" />;
    else if ('problem' in ready) body = <Problem title="This source isn't answering" words={ready.problem} onRetry={() => setRetry((n) => n + 1)} />;
    else if (!('folder' in ready)) body = <Waiting words="Opening…" />;
    else {
      const folder = ready.folder;
      const chips = folder.genres.slice(chipPage * 7, chipPage * 7 + 7);
      const list = wallGenreEntries(folder.entries, genre);
      const { shown, page: at, pages } = wallPage(list, page, WALL_BROWSE_TILES);
      body = folder.message && !folder.entries.length ? <Problem title="Nothing here yet" words={folder.message} /> : (
        <>
          {folder.genres.length ? (
            <div className="wb-chips" role="group" aria-label="Genres">
              <button type="button" className="wb-btn wb-chip" aria-pressed={genre === null} onClick={() => { setGenre(null); setPage(0); }}>All</button>
              {chips.map((g) => <button key={g} type="button" className="wb-btn wb-chip" data-music="browse-genre" aria-pressed={genre === g} onClick={() => { setGenre(g); setPage(0); }}>{g}</button>)}
              {folder.genres.length > 7 ? <button type="button" className="wb-btn wb-chip wb-quiet" onClick={() => setChipPage((chipPage + 1) % Math.ceil(folder.genres.length / 7))}>More ›</button> : null}
            </div>
          ) : null}
          <div className="wb-tiles">
            {shown.map((entry) => <Tile key={entry.kind === 'folder' ? entry.path : entry.item.id} entry={entry} busy={busy} onFolder={openFolder} onOpen={openItem} onPlay={play} />)}
          </div>
          <Pager page={at} pages={pages} words={`Page ${at + 1} of ${pages}`} onPage={setPage} />
        </>
      );
    }
  } else if (level.kind === 'open') {
    const item = level.item;
    const opened = ready && 'opened' in ready ? ready.opened : null;
    const songs = opened?.songs ?? [];
    const albums = opened?.entries.flatMap((e) => e.kind === 'item' ? [e.item] : []) ?? [];
    const list = item.type === 'artist' ? albums : songs;
    const { shown, page: at, pages } = wallPage(list, page, WALL_BROWSE_SONGS);
    const count = item.type === 'artist' ? `${albums.length} ${albums.length === 1 ? 'album' : 'albums'}` : `${songs.length}${songs.length === 100 ? '+' : ''} ${songs.length === 1 ? 'song' : 'songs'}`;
    body = (
      <>
        <div className="wb-hero">
          <Art art={item.art} title={item.title} round={item.type === 'artist'} />
          <div className="wb-hero-words">
            <h2>{item.title}</h2>
            <p>{[alexa ? 'Amazon Music' : wallSource(item.id).key === 'library' ? null : wallSource(item.id).name, wallKind(item), opened ? count : null, item.subtitle || null].filter(Boolean).join(' · ')}</p>
            {alexa ? <p className="wb-says" data-music="alexa-hears"><span className="wb-who">Alexa hears</span><q>{alexaHears(item)}</q></p> : null}
            <div className="wb-acts">
              <button type="button" className="wb-btn wb-primary" data-music="browse-play-all" disabled={busy} onClick={() => play(item)}>{PLAY}{alexa ? 'Ask Alexa' : 'Play'}</button>
              <button type="button" className="wb-btn" data-music="browse-shuffle" disabled={busy} onClick={() => play(item, true)}>{SHUFFLE}Shuffle</button>
            </div>
          </div>
        </div>
        {!ready ? <Waiting words={item.type === 'artist' ? 'Finding their albums…' : 'Finding the songs…'} />
          : 'problem' in ready ? <Problem title="The songs aren't answering" words={`${ready.problem} Play still starts it.`} onRetry={() => setRetry((n) => n + 1)} />
          : !list.length ? <p className="wb-note">{opened?.message ?? 'Play starts it.'}</p>
          : (
            <>
              <div className="wb-rows">
                {shown.map((song, i) => <Row key={`${song.id}-${i}`} item={song} busy={busy} alexa={alexa} number={item.type === 'artist' ? undefined : at * WALL_BROWSE_SONGS + i + 1} onOpen={openItem} onPlay={play} />)}
              </div>
              <Pager page={at} pages={pages} onPage={setPage}
                words={`${item.type === 'artist' ? 'Albums' : 'Songs'} ${at * WALL_BROWSE_SONGS + 1}–${at * WALL_BROWSE_SONGS + shown.length} of ${list.length}`} />
            </>
          )}
      </>
    );
  } else {
    const words = query.trim();
    const searchbar = (
      <div className="wb-searchbar" data-typing={typing ? 'true' : 'false'}>
        {SEARCH}
        <span className="wb-typed">{query || <em>{alexa ? 'Type a song, album or artist for Alexa' : 'Type a song, artist or station'}</em>}{typing ? <i className="wb-caret" aria-hidden="true" /> : null}</span>
        {typing ? (
          <>
            <button type="button" className="wb-btn wb-quiet" disabled={!query} onClick={() => setQuery('')}>Clear</button>
            <button type="button" className="wb-btn wb-primary" data-music="browse-see-all" disabled={words.length < 2} onClick={() => setTyping(false)}>See all</button>
          </>
        ) : <button type="button" className="wb-btn wb-quiet" data-music="browse-edit" onClick={() => setTyping(true)}>{SEARCH}Edit</button>}
      </div>
    );
    if (typing) {
      const quick = alexa ? wallQuickMatches(sections ? { ...sections, playlists: [], radio: [] } : null).filter(alexaCan) : wallQuickMatches(sections);
      body = (
        <>
          {searchbar}
          <div className="wb-quick" aria-live="polite">
            {quick.length ? quick.map((item) => <Row key={item.id} item={item} busy={busy} alexa={alexa} onOpen={(i) => { setTyping(false); openItem(i); }} onPlay={play} />)
              : <p className="wb-note">{searchProblem || (searching ? 'Searching…' : words.length >= 2 && sections ? 'Nothing found yet. Keep typing.' : 'Top matches show here as you type.')}</p>}
          </div>
          <div className="wb-keys"><Keyboard value={query} onChange={setQuery} max={60} label="Keyboard for music search" /></div>
        </>
      );
    } else {
      const groups = sections ? (alexa ? alexaSearchGroups(sections) : wallSearchGroups(sections)) : [];
      body = (
        <>
          {searchbar}
          {searching ? <Waiting words="Searching…" />
            : searchProblem ? <Problem title="Search isn't answering" words={searchProblem} />
            : !groups.some((g) => g.items.length) ? <Problem title={`Nothing found for “${words}”`} words="Check the spelling, or try an artist or station name." />
            : (
              <div className="wb-groups" data-alexa={alexa ? 'true' : undefined}>
                {groups.map((group) => {
                  const { shown, page: at, pages } = wallPage(group.items, groupPages[group.key] ?? 0, WALL_BROWSE_GROUP_ROWS);
                  return (
                    <div key={group.key} className="wb-group" data-music="browse-group">
                      <div className="wb-colhead">{group.title}</div>
                      {shown.length ? shown.map((item) => <Row key={item.id} item={item} busy={busy} alexa={alexa} onOpen={openItem} onPlay={play} />)
                        : <p className="wb-note">None found.</p>}
                      {Array.from({ length: Math.max(0, WALL_BROWSE_GROUP_ROWS - shown.length) }, (_, i) => <span key={`gap-${i}`} className="wb-row-gap" aria-hidden="true" />)}
                      {pages > 1 ? <button type="button" className="wb-btn wb-quiet wb-more" onClick={() => setGroupPages({ ...groupPages, [group.key]: (at + 1) % pages })}>{at === pages - 1 ? 'Back to the top' : 'More ›'}</button> : <span className="wb-more" aria-hidden="true" />}
                    </div>
                  );
                })}
              </div>
            )}
        </>
      );
    }
  }

  return (
    <div className="wall-music-sheet wb" data-music="browse" role="dialog" aria-modal="true" aria-label="Browse music">
      <button type="button" className="wall-music-backdrop" data-no-press="" aria-label="Close Browse" onClick={onClose} />
      <div className="wall-music-sheet-card wb-card" onPointerDown={() => setTouched((n) => n + 1)}>
        <div className="wb-head">
          {stack.length > 1 ? <button type="button" className="wb-btn wb-round" aria-label="Back" data-music="browse-back" onClick={back}>{BACK}</button> : <span className="wb-title">Browse</span>}
          <span className="wb-crumbs">
            {stack.length > 1 ? <>Browse{crumbs.map((c, i) => <span key={i}><i> › </i>{i === crumbs.length - 1 ? <b>{c}</b> : c}</span>)}</> : null}
          </span>
          {level.kind !== 'home' && level.kind !== 'search' && level.kind !== 'amazon' ? <button type="button" className="wb-btn wb-quiet wb-round" aria-label="Search" onClick={startSearch}>{SEARCH}</button> : null}
          {alexa ? <button type="button" className="wb-btn wb-where" data-music="browse-echos" onClick={onEchos}><em>Plays in</em>{echoName || 'Choose an Echo'}</button>
            : <button type="button" className="wb-btn wb-where" data-music="browse-rooms" onClick={onRooms}><em>Plays in</em>{where}</button>}
          <button type="button" className="wb-btn" data-music="browse-done" onClick={onClose}>Done</button>
        </div>
        <div className="wb-body">{body}</div>
        {problem ? <p className="wall-music-line" role="alert">{problem}</p> : null}
      </div>
    </div>
  );
}
