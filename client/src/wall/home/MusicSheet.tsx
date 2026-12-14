import { useEffect, useRef, useState } from 'react';
import { api, type WallMusicState } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import { wallPickRoom, wallShownRooms, wallVolumeStep, wallVolumeWords, type WallNowPlaying } from './music-live.ts';
import type { WallMusic, WallMusicQuestion } from './useWallMusic.ts';

/**
 * PLAYS IN, over the home board (approved mockup var/mockup-music.html, Dan 2026-12-14): every
 * speaker in the house with its state in words and its volume, and nothing else; music is
 * chosen in Browse. A tap makes that room the one music plays in, so a room chosen earlier
 * never stays chosen out of sight; "Several rooms" lets taps add and remove rooms instead.
 * With none chosen the wall's own room shows as chosen, because that is where music goes.
 * A speaker the house cannot reach says so and cannot be chosen (ISC-66). It closes by
 * itself after the wall's idle wait, and holds the wall from reloading while open.
 */
export function MusicSheet({
  state,
  live,
  nowPlaying,
  chosen,
  onChosen,
  onClose,
}: {
  state: WallMusicState;
  live: WallMusic;
  nowPlaying: WallNowPlaying | null;
  chosen: string[];
  onChosen: (next: string[]) => void;
  onClose: () => void;
}) {
  const shown = wallShownRooms(state, chosen);
  const [several, setSeveral] = useState(shown.length > 1);
  const [touched, setTouched] = useState(0);
  useWallHold(true, 'music rooms', touched);
  // The card re-renders on every read; only a touch starts the idle wait again.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const id = setTimeout(() => close.current(), WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [touched]);
  const pick = (id: string) => onChosen(wallPickRoom(state, several ? shown : chosen, id, several));
  const toggleSeveral = () => {
    // Back to one room keeps the first one chosen.
    if (several && shown.length > 1) onChosen([shown[0]!]);
    setSeveral(!several);
  };
  const join = several && nowPlaying ? shown.filter((id) => !nowPlaying.members.includes(id) && state.rooms.find((r) => r.id === id)?.playable) : [];
  return (
    <div className="wall-music-sheet" data-music="sheet" role="dialog" aria-modal="true" aria-label="Plays in">
      <button type="button" className="wall-music-backdrop" data-no-press="" aria-label="Close" onClick={onClose} />
      <div className="wall-music-sheet-card wall-music-rooms-card" onPointerDown={() => setTouched((n) => n + 1)}>
        <div className="wall-music-sheet-head">
          <span className="wall-music-sheet-title">Plays in</span>
          <button type="button" className="wall-music-button" data-music="close" onClick={onClose}>Done</button>
        </div>
        <p className="wall-music-sub">{several ? 'Tap every room the music should play in together.' : 'Tap the room your music should play in. It stays chosen until you pick another.'}</p>
        <ul className="wall-music-rooms">
          {state.rooms.map((room) => {
            const picked = shown.includes(room.id) && room.playable;
            const words = !room.playable
              ? room.reason ?? 'Not answering'
              : room.state === 'Playing' || room.state === 'Paused'
                ? `${room.state}${room.title ? ` · ${room.title}` : ''}`
                : room.state;
            return (
              <li key={room.id} className="wall-music-room" data-music="room" data-room={room.id} data-picked={picked ? 'true' : 'false'} data-unavailable={room.playable ? 'false' : 'true'}>
                <button
                  type="button"
                  className="wall-music-room-pick"
                  aria-pressed={picked}
                  aria-label={`${room.name}: ${words}${picked ? ', chosen' : ''}`}
                  disabled={!room.playable}
                  onClick={() => pick(room.id)}
                >
                  <span className="wall-music-mark" aria-hidden="true">{picked ? '✓' : room.playable ? '' : '⊘'}</span>
                  <span className="wall-music-room-words">
                    <b>{room.name}</b>
                    <em>{words}</em>
                  </span>
                </button>
                {room.playable ? (
                  <span className="wall-music-volume">
                    <button type="button" className="wall-music-vol" aria-label={`${room.name} quieter`} data-music="quieter" disabled={live.busy || room.volume <= 0}
                      onClick={() => live.run(() => api.panelMusicControl(room.id, 'volume', wallVolumeStep(room.volume, -1)))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10.75h14v2.5H5z" /></svg></button>
                    <span className="wall-music-level">{wallVolumeWords(room.volume)}</span>
                    <button type="button" className="wall-music-vol" aria-label={`${room.name} louder`} data-music="louder" disabled={live.busy || room.volume >= 1}
                      onClick={() => live.run(() => api.panelMusicControl(room.id, 'volume', wallVolumeStep(room.volume, 1)))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.75 5h2.5v5.75H19v2.5h-5.75V19h-2.5v-5.75H5v-2.5h5.75z" /></svg></button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="wall-music-foot">
          <button type="button" className="wall-music-several" data-music="several" aria-pressed={several} onClick={toggleSeveral}>
            {several ? '✓ Several rooms' : '+ Several rooms'}
          </button>
          {nowPlaying && join.length ? (
            <button type="button" className="wall-music-button wall-music-join" data-music="join" disabled={live.busy}
              onClick={() => live.run((confirmation) => api.panelMusicGroup(nowPlaying.room, join, confirmation))}>
              {`Play ${nowPlaying.title} here too`}
            </button>
          ) : (
            <span className="wall-music-note">{several ? `${shown.length} ${shown.length === 1 ? 'room' : 'rooms'} chosen. Tap again to go back to one room.` : 'One room at a time. Tap “Several rooms” to play in more than one.'}</span>
          )}
        </div>
        {live.problem ? <p className="wall-music-line" role="alert">{live.problem}</p> : null}
      </div>
    </div>
  );
}

/** The question before the wall replaces a family member's music (ISC-215): her name, then Replace or Keep it. */
export function MusicAsk({ question }: { question: WallMusicQuestion }) {
  useWallHold(true, 'music question');
  useEffect(() => {
    const id = setTimeout(question.keep, WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [question]);
  return (
    <div className="wall-music-sheet wall-music-ask" data-music="ask" role="alertdialog" aria-modal="true" aria-label="Replace the music?">
      <button type="button" className="wall-music-backdrop" data-no-press="" aria-label="Keep the music" onClick={question.keep} />
      <div className="wall-music-ask-card">
        <p>{question.words}</p>
        <div className="wall-music-ask-buttons">
          <button type="button" className="wall-music-button" data-music="keep" onClick={question.keep}>Keep it</button>
          <button type="button" className="wall-music-button wall-music-button-go" data-music="replace" onClick={question.replace}>Replace</button>
        </div>
      </div>
    </div>
  );
}
