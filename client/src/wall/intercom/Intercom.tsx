/**
 * The intercom on the wall (approved mockup var/mockup-wall-next.html, frame D,
 * Dan 2026-12-15): a CALL button in the header, drawn only while the house has
 * an Echo on the intercom (Settings › The House › Intercom), and its sheet: pick rooms the way the
 * Music card's "Plays in" picks speakers, pick a line or type one, Announce.
 * The Echos in those rooms say it. One-way: no Echo can answer back here.
 *
 * The sheet closes by itself after the wall's idle wait and holds the wall from
 * reloading while open. It paints its own card, so the --ink scale throughout.
 */
import { LookGlyph } from '../look/LookGlyph.tsx';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type WallIntercom } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import { INTERCOM_LINES, INTERCOM_MAX, INTERCOM_REREAD_MS, forgetIntercomRooms, intercomRooms, lineDraft, roomColumns, roomWords } from './intercom.ts';
import './wall-intercom.css';

/** The server's words when a picked room's Echo is offline (a 409 with reason `offline`), so the wall names the room. */
function offlineMessage(error: unknown): string | null {
  const { status, body } = (error ?? {}) as { status?: unknown; body?: { reason?: unknown; message?: unknown } };
  return status === 409 && body?.reason === 'offline' && typeof body.message === 'string' ? body.message : null;
}

/** The intercom's rooms, read again every INTERCOM_REREAD_MS; null until read, and while it is off. */
export function useIntercom(read?: () => Promise<WallIntercom>): WallIntercom | null {
  const [found, setFound] = useState<WallIntercom | null>(null);
  useEffect(() => {
    let live = true;
    const ask = () => void intercomRooms(read).then((answer) => {
      // A fresh array each read: keep the one already drawn while the rooms are the same.
      if (live) setFound((before) => (JSON.stringify(before) === JSON.stringify(answer) ? before : answer));
    });
    ask();
    const again = setInterval(() => { forgetIntercomRooms(); ask(); }, INTERCOM_REREAD_MS);
    return () => { live = false; clearInterval(again); };
  }, [read]);
  return found;
}

export function IntercomButton({ intercom }: { intercom: WallIntercom }) {
  const [stage, setStage] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        className="wall-call"
        data-intercom="open"
        aria-haspopup="dialog"
        aria-label="Call the house: say something on the Echos"
        onClick={(event) => setStage(event.currentTarget.closest<HTMLElement>('[data-wall="stage"]'))}
      >
        <LookGlyph name="intercom" on="ground" size={40} />
        <b>CALL</b>
      </button>
      {stage ? createPortal(<IntercomSheet intercom={intercom} onClose={() => setStage(null)} />, stage) : null}
    </>
  );
}

type Say = (rooms: string[], message: string) => Promise<unknown>;

export function IntercomSheet({ intercom, onClose, say = api.panelIntercomSay }: { intercom: WallIntercom; onClose: () => void; say?: Say }) {
  const [picked, setPicked] = useState<string[]>(() => intercom.rooms.length === 1 ? [intercom.rooms[0]!.id] : []);
  const [line, setLine] = useState<string>(INTERCOM_LINES[0]);
  const [typing, setTyping] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; words: string } | null>(null);
  const [touched, setTouched] = useState(0);
  useWallHold(true, 'intercom', touched);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (busy) return undefined;
    const id = setTimeout(() => close.current(), WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [touched, busy]);

  const all = picked.length === intercom.rooms.length;
  const names = intercom.rooms.filter((room) => picked.includes(room.id)).map((room) => room.name);
  const toggle = (id: string) => { setSaid(null); setPicked(picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id]); };
  const everywhere = () => { setSaid(null); setPicked(all ? [] : intercom.rooms.map((room) => room.id)); };
  const custom = !(INTERCOM_LINES as readonly string[]).includes(line);
  const announce = () => {
    if (busy || picked.length === 0 || !line) return;
    const rooms = picked;
    const where = roomWords(names, all);
    setBusy(true);
    setSaid(null);
    say(rooms, line)
      .then(() => setSaid({ ok: true, words: `Said in ${where}.` }))
      .catch((error: unknown) => setSaid({ ok: false, words: offlineMessage(error) ?? 'The house did not say that. Try again in a moment.' }))
      .finally(() => setBusy(false));
  };

  return (
    <div className="wall-call-sheet" data-intercom="sheet" role="dialog" aria-modal="true" aria-label="Call the house">
      <button type="button" className="wall-call-backdrop" data-no-press="" aria-label="Close" onClick={onClose} />
      <div className="wall-call-card" data-typing={typing === null ? 'false' : 'true'} onPointerDown={() => setTouched((n) => n + 1)}>
        {typing !== null ? (
          <>
            <div className="wall-call-head">
              <button type="button" className="wall-call-button" data-intercom="back" onClick={() => setTyping(null)}>‹ Back</button>
              <span className="wall-call-title">Type a message</span>
              <button type="button" className="wall-call-button is-go" data-intercom="use" disabled={!lineDraft(typing)}
                onClick={() => { setLine(lineDraft(typing)); setTyping(null); }}>Use it</button>
            </div>
            <p className="wall-call-field" aria-live="polite">
              {typing ? <span>{typing}</span> : <span className="wall-call-hint">What should the house say?</span>}
              <i aria-hidden="true" />
            </p>
            <Keyboard value={typing} onChange={setTyping} max={INTERCOM_MAX} label="Keyboard for the message" />
          </>
        ) : (
          <>
            <div className="wall-call-head">
              <span className="wall-call-title">Call the house</span>
              <button type="button" className="wall-call-button" data-intercom="close" onClick={onClose}>Done</button>
            </div>
            <p className="wall-call-sub">Pick the rooms, then what to say. The Echos there say it out loud.</p>
            <div className="wall-call-rooms" data-columns={roomColumns(intercom.rooms.length)} role="group" aria-label="Rooms">
              {intercom.rooms.length > 1 ? (
                <button type="button" className="wall-call-room" data-intercom="everywhere" aria-pressed={all} onClick={everywhere}>
                  <span><b>Everywhere</b><small>every room at once</small></span><i aria-hidden="true" />
                </button>
              ) : null}
              {intercom.rooms.map((room) => (
                <button key={room.id} type="button" className="wall-call-room" data-room={room.id} aria-pressed={picked.includes(room.id)} onClick={() => toggle(room.id)}>
                  <span><b>{room.name}</b></span><i aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="wall-call-lines" role="group" aria-label="What to say">
              {INTERCOM_LINES.map((one) => (
                <button key={one} type="button" className="wall-call-line" aria-pressed={line === one} onClick={() => { setSaid(null); setLine(one); }}>{one}</button>
              ))}
              <button type="button" className="wall-call-line is-type" data-intercom="type" aria-pressed={custom}
                onClick={() => setTyping(custom ? line : '')}>{custom ? `✎ ${line}` : '✎ Type a message…'}</button>
            </div>
            <div className="wall-call-send">
              <p className="wall-call-say" aria-live="polite" data-said={said ? (said.ok ? 'ok' : 'problem') : undefined}>
                {said ? said.words : picked.length ? <>Will say in {roomWords(names, all)}: <q>{line}</q></> : 'Pick a room to call.'}
              </p>
              <button type="button" className="wall-call-announce" data-intercom="announce" disabled={busy || picked.length === 0 || !line} onClick={announce}>
                {busy ? 'Calling…' : 'Announce'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
