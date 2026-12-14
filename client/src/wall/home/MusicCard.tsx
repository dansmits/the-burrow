import { useEffect, useState } from 'react';
import { api, type MapPanelBlock, type MusicItem } from '../../api.ts';
import { musicCard } from './music.ts';
import { wallKeepRoom, wallNowPlaying, wallPlayRooms, wallWhere } from './music-live.ts';
import { useWallMusic, type WallMusic } from './useWallMusic.ts';
import { MusicAsk, MusicSheet } from './MusicSheet.tsx';
import { MusicBrowse } from './MusicBrowse.tsx';

const BACK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h2.5v14H6zM20 5v14L9.5 12z" /></svg>;
const NEXT = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z" /></svg>;
const PAUSE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4.5v14H6zM13.5 5H18v14h-4.5z" /></svg>;
const PLAY = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7z" /></svg>;
const BROWSE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7" /><circle cx="18" cy="16" r="3" /><path d="m20.2 18.2 2 2" /></svg>;

/**
 * MUSIC on the home board. Pass 2 (run ISA burrow-wall-command-center F5):
 * the card reads the speakers itself every 4 s (useWallMusic) and offers back,
 * play or pause, next, everyone's hearted lists and the Rooms sheet, where each
 * room is chosen and its volume set. Until that first read answers it shows
 * pass 1: what the Map block's media players report, with play or pause
 * through the Map media route (music.ts). Playing is told by the word, the
 * turning record and the button's own label, never by colour alone (ISC-9).
 * Simplified (approved mockup var/mockup-music.html, Dan 2026-12-14): under
 * what is playing the card has just Browse, where all music is chosen (the
 * family's hearted lists included), and "Plays in", which opens the rooms.
 */
export function MusicCard({
  map,
  busy,
  problem,
  onMedia,
  music,
}: {
  map: MapPanelBlock | null | undefined;
  busy: boolean;
  problem: string;
  onMedia: (entityId: string, action: 'play' | 'pause') => void;
  /** A test hands in the speakers as read; the wall reads them itself. */
  music?: WallMusic;
}) {
  // The player this card showed last: after Pause the card stays on the speaker it paused (music.ts).
  const [last, setLast] = useState<string | null>(null);
  const own = useWallMusic();
  const live = music ?? own;
  const [rooms, setRooms] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const view = musicCard(map, last);
  // The room the wall itself paused, and when: the card keeps it until it is played again or a while passes.
  const [pausedHere, setPausedHere] = useState<{ room: string; at: number } | null>(null);
  const np = live.state ? wallNowPlaying(live.state, last, wallKeepRoom(live.state, last, pausedHere, Date.now())) : null;
  const showing = live.state ? np?.room ?? null : view.kind === 'player' ? view.entityId : null;
  useEffect(() => {
    if (showing) setLast(showing);
  }, [showing]);

  if (!live.state) {
    return (
      <section className="wall-card wall-music" data-wall-card="music" data-playing={view.kind === 'player' && view.state === 'playing' ? 'true' : 'false'} aria-label="Music">
        <h2 className="wall-label">Music {view.kind === 'player' ? <em>{view.rooms} · {view.state === 'playing' ? 'Playing' : 'Paused'}</em> : null}</h2>
        {view.kind === 'unknown' ? (
          <div className="wall-np wall-np-idle">
            <div className="wall-disc" aria-hidden="true" />
            <div><b>Not sure what is playing</b><span>The speakers are not on the wall yet</span></div>
          </div>
        ) : view.kind === 'idle' ? (
          <div className="wall-np wall-np-idle">
            <div className="wall-disc" aria-hidden="true" />
            <div><b>Nothing playing</b><span>Music on the house speakers shows here</span></div>
          </div>
        ) : (
          <div className="wall-np">
            <div className="wall-disc" aria-hidden="true" />
            <div className="wall-np-words"><b>{view.title}</b><span>{view.by}</span></div>
            <div className="wall-ctl">
              <button
                type="button"
                className="wall-ctl-big"
                aria-label={view.state === 'playing' ? 'Pause' : 'Play'}
                aria-busy={busy}
                disabled={busy}
                onClick={() => onMedia(view.entityId, view.state === 'playing' ? 'pause' : 'play')}
              >
                {view.state === 'playing' ? PAUSE : PLAY}
              </button>
            </div>
          </div>
        )}
        {problem ? <p className="wall-music-line" role="alert">{problem}</p> : null}
      </section>
    );
  }

  const state = live.state;
  const where = wallWhere(state, chosen);
  const playItem = (item: MusicItem, shuffle: boolean) => {
    const to = wallPlayRooms(state, chosen);
    setBrowsing(false);
    live.run((confirmation) => api.panelMusicPlayItem(item, to, shuffle, confirmation), true);
  };
  const control = (action: 'play' | 'pause' | 'next' | 'back') => {
    if (!np) return;
    if (action === 'pause') setPausedHere({ room: np.room, at: Date.now() });
    live.run(() => api.panelMusicControl(np.room, action));
  };
  const lost = !state.connected && !np;
  return (
    <>
      <section className="wall-card wall-music" data-wall-card="music" data-music="live" data-playing={np?.state === 'playing' ? 'true' : 'false'} aria-label="Music">
        <h2 className="wall-label">Music {np ? <em>{np.state === 'playing' ? <span className="wall-eq" aria-hidden="true"><i /><i /><i /><i /></span> : null}{np.rooms} · {np.state === 'playing' ? 'Playing' : 'Paused'}</em> : null}</h2>
        {np ? (
          <div className="wall-np">
            <div className="wall-disc" aria-hidden="true" />
            <div className="wall-np-words"><b>{np.title}</b><span>{np.by}</span></div>
            <div className="wall-ctl">
              <button type="button" className="wall-ctl-small" aria-label="Back" data-music="back" disabled={live.busy} onClick={() => control('back')}>{BACK}</button>
              <button
                type="button"
                className="wall-ctl-big"
                data-music="toggle"
                aria-label={np.state === 'playing' ? 'Pause' : 'Play'}
                aria-busy={live.busy}
                disabled={live.busy}
                onClick={() => control(np.state === 'playing' ? 'pause' : 'play')}
              >
                {np.state === 'playing' ? PAUSE : PLAY}
              </button>
              <button type="button" className="wall-ctl-small" aria-label="Next" data-music="next" disabled={live.busy} onClick={() => control('next')}>{NEXT}</button>
            </div>
          </div>
        ) : (
          <div className="wall-np wall-np-idle">
            <div className="wall-disc" aria-hidden="true" />
            <div>
              <b>{lost ? 'Not sure what is playing' : 'Nothing playing'}</b>
              <span>{lost ? 'The speakers are not answering' : 'Browse to play something'}</span>
            </div>
          </div>
        )}
        <div className="wall-music-row">
          <button type="button" className="wall-music-big" data-music="browse-open" onClick={() => setBrowsing(true)}>{BROWSE}Browse</button>
          <button type="button" className="wall-music-big wall-music-where" data-music="rooms" onClick={() => setRooms(true)}>
            <em>Plays in</em><b>{where}</b><span className="wall-music-chev" aria-hidden="true">›</span>
          </button>
        </div>
        {live.starting ? (
          <p className="wall-music-line wall-music-starting" role="status" data-music="starting">
            <span className="wall-eq" aria-hidden="true"><i /><i /><i /><i /></span>Starting in {where}…
          </p>
        ) : live.problem ? <p className="wall-music-line" role="alert">{live.problem}</p> : null}
      </section>
      {browsing ? (
        <MusicBrowse
          recents={state.recents ?? []}
          lists={state.lists}
          where={where}
          busy={live.busy}
          problem={live.problem}
          onPlay={playItem}
          onRooms={() => setRooms(true)}
          onClose={() => setBrowsing(false)}
        />
      ) : null}
      {rooms ? (
        <MusicSheet
          state={state}
          live={live}
          nowPlaying={np}
          chosen={chosen}
          onChosen={setChosen}
          onClose={() => setRooms(false)}
        />
      ) : null}
      {live.question ? <MusicAsk question={live.question} /> : null}
    </>
  );
}
