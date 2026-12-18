/**
 * AMAZON MUSIC on the phone's Music page (approved mockup var/mockup-music-amazon.html, frame P3):
 * the family's Amazon playlists and stations, and a search Alexa plays from, played on one Echo
 * at a time. Everything here is asked of an Echo in words (server/modules/music/amazon.ts); what
 * the Echo then plays can't be read back, so the bar at the foot shows what Alexa was asked for.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type AlexaControl, type AmazonView, type MusicItem, type MusicSections } from '../api.ts';
import { musicFailure } from '../music-errors.ts';
import { scheduleMusicSearch } from '../music-search.ts';
import { Icon } from '../icons.tsx';

const KIND = { track: 'Song', album: 'Album', artist: 'Artist', playlist: 'Playlist', radio: 'Station' };

function Row({ item, pending, ask }: { item: MusicItem; pending: boolean; ask: (item: MusicItem) => void }) {
  return (
    <div className="mu-row" data-alexa="true">
      <button className="mu-item" disabled={pending} onClick={() => ask(item)}>
        <div className="mu-art">{item.art ? <img src={item.art} alt="" /> : <span aria-hidden="true">{item.title.slice(0, 2) || '♫'}</span>}</div>
        <span className="mu-text"><b>{item.title}</b><small><span className="mu-alexa">Alexa</span>{item.id.startsWith('alexa://') ? item.subtitle : `${KIND[item.type]}${item.subtitle ? ` · ${item.subtitle}` : ''}`}</small></span>
      </button>
      <button className="mu-play mu-row-play" aria-label={`Ask Alexa to play ${item.title}`} disabled={pending} onClick={() => ask(item)}><Icon name="play" /></button>
    </div>
  );
}

export function MusicAmazon({ view, onView }: { view: AmazonView; onView: (next: AmazonView) => void }) {
  const [echo, setEcho] = useState<string | null>(view.now?.echo ?? view.home);
  const [query, setQuery] = useState('');
  const [sections, setSections] = useState<MusicSections | null>(null);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!query.trim()) { setSections(null); setSearching(false); return; }
    setSearching(true); setSections(null);
    return scheduleMusicSearch(query, (value, signal) => {
      api.musicSearch(value, signal).then((result) => { if (!signal.aborted) setSections(result.sections); })
        .catch((error) => { if (!signal.aborted) setMessage(musicFailure('search', error)); })
        .finally(() => { if (!signal.aborted) setSearching(false); });
    });
  }, [query]);
  const echoName = view.echos.find((e) => e.id === echo)?.name ?? '';
  const refresh = async () => { try { const next = await api.amazonView(); if (mounted.current) onView(next); } catch { /* the page keeps what it showed */ } };
  const ask = async (item: MusicItem, shuffle = false) => {
    if (!echo) { setMessage('Choose an Echo first.'); return; }
    setPending(true); setMessage(`Asking Alexa in ${echoName}…`);
    try {
      const answer = await api.amazonPlay(item, echo, shuffle);
      if (!mounted.current) return;
      setMessage(answer.ok ? `Asked ${answer.echo_name} for ${answer.item.title}.` : answer.message);
      await refresh();
    } catch (error) { if (mounted.current) setMessage(musicFailure('command', error)); }
    finally { if (mounted.current) setPending(false); }
  };
  const control = async (action: AlexaControl) => {
    if (!view.now) return;
    setPending(true);
    try {
      const result = await api.amazonControl(view.now.echo, action);
      if (!mounted.current) return;
      setMessage(result.message);
      onView({ ...view, now: result.now });
    } catch (error) { if (mounted.current) setMessage(musicFailure('command', error)); }
    finally { if (mounted.current) setPending(false); }
  };
  const found = sections ? [...sections.songs, ...sections.albums, ...sections.artists] : [];
  return (
    <section className="mu-amazon" aria-label="Amazon Music">
      <p className="mu-crumb">Browse › Amazon Music</p>
      <p className="mu-feedback" role="status" aria-live="polite">{message}</p>
      {!view.echos.length ? <p>Home Assistant has no Echos yet, so Alexa has nowhere to play.</p> : (
        <div className="mu-filters" role="group" aria-label="Plays in">
          {view.echos.map((e) => <button key={e.id} aria-pressed={e.id === echo} onClick={() => setEcho(e.id)}>{e.id === echo ? `Plays in: ${e.name}` : e.name}</button>)}
        </div>
      )}
      <label className="mu-search">⌕ <input aria-label="Find something for Alexa to play" placeholder="Find something for Alexa to play" maxLength={120} value={query} onChange={(e) => { const value = e.currentTarget.value; setQuery(value); }} /><button onClick={() => setQuery('')}>Clear</button></label>
      {query ? (searching ? <p role="status">Searching…</p> : sections ? (found.length ? <div className="mu-list">{found.map((item) => <Row key={item.id} item={item} pending={pending} ask={(i) => void ask(i)} />)}</div> : <p>Nothing found. Try an artist or song name.</p>) : null) : (
        <>
          <h2>Our playlists &amp; stations</h2>
          {view.picks.length ? <div className="mu-list">{view.picks.map((item) => <Row key={item.id} item={item} pending={pending} ask={(i) => void ask(i)} />)}</div>
            : <p>No Amazon playlists yet. A parent adds them in Settings › The House › Amazon Music. Search above in the meantime.</p>}
        </>
      )}
      {view.now ? (
        <div className="mu-alexa-now" data-music="alexa-now">
          <span className="mu-text"><b>{view.now.item.title}</b><small>Asked Alexa · {view.now.echo_name}</small></span>
          <button className="mu-icon" aria-label="Previous" disabled={pending} onClick={() => void control('previous')}>⏮︎</button>
          <button className="mu-play" aria-label={view.now.paused ? 'Play' : 'Pause'} disabled={pending} onClick={() => void control(view.now!.paused ? 'resume' : 'pause')}><Icon name={view.now.paused ? 'play' : 'pause'} /></button>
          <button className="mu-icon" aria-label="Next" disabled={pending} onClick={() => void control('next')}>⏭︎</button>
        </div>
      ) : null}
    </section>
  );
}
