/**
 * Expanded touch-friendly Color Picker sheet for the Kitchen Wall Note Board.
 *
 * Uses HTML <div> hit surfaces with purely presentational <canvas> layers inside
 * (never pointer handlers on <canvas> or <svg>, and zero raw hex literals in CSS).
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { type NotePen } from './ink.ts';
import { hexToHsv, hsvToHex, NOTE_EXTRA_PALETTE, penColorInfo } from './palette.ts';

const RECENT_KEY = 'burrow.wall.note.recentColors';
const DEFAULT_RECENTS: readonly `#${string}`[] = ['#8338ec', '#ff6b6b', '#06d6a0', '#f4a261', '#a9def9', '#264653'];

export function readRecentColors(): `#${string}`[] {
  try {
    if (typeof window === 'undefined') return [...DEFAULT_RECENTS];
    const raw = window.localStorage?.getItem(RECENT_KEY);
    if (!raw) return [...DEFAULT_RECENTS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_RECENTS];
    const valid = parsed.filter((c): c is `#${string}` => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c));
    return valid.length ? valid.slice(0, 6) : [...DEFAULT_RECENTS];
  } catch {
    return [...DEFAULT_RECENTS];
  }
}

export function rememberRecentColor(hex: `#${string}`): `#${string}`[] {
  const next = [hex, ...readRecentColors().filter((c) => c.toLowerCase() !== hex.toLowerCase())].slice(0, 6);
  try {
    if (typeof window !== 'undefined') window.localStorage?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage refusal
  }
  return next;
}

export function NoteColorSheet({
  initial,
  onPick,
  onClose,
}: {
  initial: NotePen;
  onPick: (hex: `#${string}`) => void;
  onClose: () => void;
}) {
  const startHex = (penColorInfo(initial).hex || '#1d4f91').toLowerCase() as `#${string}`;
  const [hsv, setHsv] = useState(() => hexToHsv(startHex));
  const [draft, setDraft] = useState<`#${string}`>(startHex);
  const [recents] = useState<`#${string}`[]>(() => readRecentColors());

  const svCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hueCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingSv = useRef(false);
  const draggingHue = useRef(false);

  // Paint the 2D Saturation/Value square for the active hue.
  useLayoutEffect(() => {
    const canvas = svCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
    ctx.fillRect(0, 0, w, h);
    const white = ctx.createLinearGradient(0, 0, w, 0);
    white.addColorStop(0, '#ffffff');
    white.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = white;
    ctx.fillRect(0, 0, w, h);
    const black = ctx.createLinearGradient(0, 0, 0, h);
    black.addColorStop(0, 'rgba(0,0,0,0)');
    black.addColorStop(1, '#000000');
    ctx.fillStyle = black;
    ctx.fillRect(0, 0, w, h);
  }, [hsv.h]);

  // Paint the full rainbow Hue bar once on mount.
  useEffect(() => {
    const canvas = hueCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
    grad.addColorStop(0, '#ff0000');
    grad.addColorStop(1 / 6, '#ffff00');
    grad.addColorStop(2 / 6, '#00ff00');
    grad.addColorStop(3 / 6, '#00ffff');
    grad.addColorStop(4 / 6, '#0000ff');
    grad.addColorStop(5 / 6, '#ff00ff');
    grad.addColorStop(1, '#ff0000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  const updateSv = (clientX: number, clientY: number, rect: DOMRect) => {
    const s = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const v = 1 - Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    const nextHsv = { h: hsv.h, s, v };
    setHsv(nextHsv);
    setDraft(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v));
  };

  const updateHue = (clientX: number, rect: DOMRect) => {
    const h = Math.min(359, Math.max(0, ((clientX - rect.left) / Math.max(1, rect.width)) * 360));
    const nextHsv = { h, s: hsv.s, v: hsv.v };
    setHsv(nextHsv);
    setDraft(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v));
  };

  const onSvDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const y = e.clientY;
    const pointer = e.pointerId;
    draggingSv.current = true;
    try { e.currentTarget.setPointerCapture(pointer); } catch { /* ignore */ }
    updateSv(x, y, rect);
  };
  const onSvMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingSv.current) return;
    updateSv(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
  };
  const onSvUp = () => { draggingSv.current = false; };

  const onHueDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const pointer = e.pointerId;
    draggingHue.current = true;
    try { e.currentTarget.setPointerCapture(pointer); } catch { /* ignore */ }
    updateHue(x, rect);
  };
  const onHueMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingHue.current) return;
    updateHue(e.clientX, e.currentTarget.getBoundingClientRect());
  };
  const onHueUp = () => { draggingHue.current = false; };

  const selectSwatch = (hex: `#${string}`) => {
    setDraft(hex);
    setHsv(hexToHsv(hex));
  };

  const info = penColorInfo(draft);

  return (
    <div className="wall-note-sheet" data-note-sheet="colors" role="dialog" aria-modal="true" aria-label="Color Picker">
      <button type="button" className="wall-note-sheet-backdrop" aria-label="Close color picker" onClick={onClose} />
      <div className="wall-note-sheet-card wall-note-color-card">
        <div className="wall-note-sheet-head">
          <span className="wall-note-sheet-title">Color Picker</span>
          <button type="button" className="wall-note-sheet-btn" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="wall-note-sheet-btn wall-note-sheet-btn-primary"
            data-note-color-apply=""
            onClick={() => {
              rememberRecentColor(draft);
              onPick(draft);
            }}
          >
            Use color
          </button>
        </div>

        <div className="wall-note-color-layout">
          <div className="wall-note-picker-left">
            <div
              className="wall-note-sv-box"
              data-note-sv=""
              onPointerDown={onSvDown}
              onPointerMove={onSvMove}
              onPointerUp={onSvUp}
              onPointerCancel={onSvUp}
            >
              <canvas ref={svCanvasRef} width={620} height={420} className="wall-note-picker-canvas" aria-hidden="true" />
              <span
                className="wall-note-sv-thumb"
                aria-hidden="true"
                style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: draft }}
              />
            </div>

            <div>
              <p className="wall-note-tools-label"><span>HUE</span><em>slide to pick a color</em></p>
              <div
                className="wall-note-hue-track"
                data-note-hue=""
                onPointerDown={onHueDown}
                onPointerMove={onHueMove}
                onPointerUp={onHueUp}
                onPointerCancel={onHueUp}
              >
                <canvas ref={hueCanvasRef} width={620} height={64} className="wall-note-picker-canvas" aria-hidden="true" />
                <span
                  className="wall-note-hue-thumb"
                  aria-hidden="true"
                  style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: hsvToHex(hsv.h, 1, 1) }}
                />
              </div>
            </div>
          </div>

          <div className="wall-note-picker-right">
            <p className="wall-note-tools-label"><span>COLOR PALETTES</span><em>one-tap shades</em></p>
            <div className="wall-note-family-grid">
              {NOTE_EXTRA_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className="wall-note-family-chip"
                  aria-label={`Color ${hex}`}
                  aria-pressed={draft.toLowerCase() === hex.toLowerCase()}
                  style={{ backgroundColor: hex }}
                  onClick={() => selectSwatch(hex)}
                />
              ))}
            </div>

            <p className="wall-note-tools-label"><span>RECENT CUSTOM</span><em>last picked</em></p>
            <div className="wall-note-family-grid">
              {recents.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className="wall-note-family-chip"
                  aria-label={`Recent color ${hex}`}
                  aria-pressed={draft.toLowerCase() === hex.toLowerCase()}
                  style={{ backgroundColor: hex }}
                  onClick={() => selectSwatch(hex)}
                />
              ))}
            </div>

            <div className="wall-note-picker-preview">
              <span className="wall-note-picker-orb" style={{ backgroundColor: draft }} aria-hidden="true" />
              <div className="wall-note-picker-words">
                <b>{info.label}</b>
                <small>{draft.toUpperCase()}</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
