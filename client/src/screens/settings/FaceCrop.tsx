/**
 * Fit a picture in the ring (feat/faces-five-ways, approved mockup
 * var/mockup-faces.html, screen 4): a square of the picture with the circle the
 * ring will show. Drag to move it, pinch or slide to zoom. "Use this" draws the
 * square at 512 px into a JPEG, which is all the Burrow keeps.
 *
 * Positions are kept as shares of the square, never pixels, so the stage may be
 * any size and the JPEG matches what was shown. Every pointer field is read
 * into a local before any state update (AGENTS.md, trap 4), and the touch
 * surface is an HTML element, never an svg (trap 5).
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/** The side of the square the Burrow keeps, in px. */
export const FACE_PX = 512;
export const MAX_ZOOM = 4;

type Fit = { zoom: number; x: number; y: number };

/**
 * The picture's box inside the square, as shares of the square's side: its
 * width and height (the short side fills the square at zoom 1) and its left and
 * top edges once moved by `x`, `y`, kept so the picture always covers the
 * square.
 */
export function placement(natural: { w: number; h: number }, fit: Fit): { w: number; h: number; left: number; top: number; x: number; y: number } {
  const short = Math.min(natural.w, natural.h) || 1;
  const w = (natural.w / short) * fit.zoom;
  const h = (natural.h / short) * fit.zoom;
  const x = Math.max(-(w - 1) / 2, Math.min((w - 1) / 2, fit.x));
  const y = Math.max(-(h - 1) / 2, Math.min((h - 1) / 2, fit.y));
  return { w, h, left: 0.5 - w / 2 + x, top: 0.5 - h / 2 + y, x, y };
}

/** The square, drawn into a JPEG: what "Use this" keeps. */
export async function cropToJpeg(img: HTMLImageElement, fit: Fit): Promise<Blob> {
  const box = placement({ w: img.naturalWidth, h: img.naturalHeight }, fit);
  const canvas = document.createElement('canvas');
  canvas.width = FACE_PX;
  canvas.height = FACE_PX;
  const paint = canvas.getContext('2d');
  if (!paint) throw new Error('This browser cannot cut a picture.');
  paint.imageSmoothingQuality = 'high';
  paint.drawImage(img, box.left * FACE_PX, box.top * FACE_PX, box.w * FACE_PX, box.h * FACE_PX);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('That picture would not save. Try another.'))), 'image/jpeg', 0.88);
  });
}

export function FaceCrop({ src, name, busy, problem, onUse, onBack }: {
  src: string;
  name: string;
  busy: boolean;
  problem: string | null;
  onUse: (jpeg: Blob) => void;
  onBack: () => void;
}) {
  const img = useRef<HTMLImageElement | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const [fit, setFit] = useState<Fit>({ zoom: 1, x: 0, y: 0 });
  const [cutting, setCutting] = useState<string | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);

  useEffect(() => { setNatural(null); setBroken(false); setFit({ zoom: 1, x: 0, y: 0 }); }, [src]);

  const box = natural ? placement(natural, fit) : null;
  const zoomTo = (zoom: number) => setFit((prev) => ({ ...prev, zoom: Math.max(1, Math.min(MAX_ZOOM, zoom)) }));

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    const id = event.pointerId;
    const at = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(id);
    pointers.current.set(id, at);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, zoom: fit.zoom };
    }
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const id = event.pointerId;
    const before = pointers.current.get(id);
    if (!before) return;
    const at = { x: event.clientX, y: event.clientY };
    const side = event.currentTarget.getBoundingClientRect().width || 1;
    pointers.current.set(id, at);
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      zoomTo(pinch.current.zoom * (distance / pinch.current.distance));
      return;
    }
    const dx = (at.x - before.x) / side;
    const dy = (at.y - before.y) / side;
    const size = natural;
    setFit((prev) => {
      const moved = { ...prev, x: prev.x + dx, y: prev.y + dy };
      if (!size) return moved;
      const kept = placement(size, moved);
      return { ...moved, x: kept.x, y: kept.y };
    });
  };
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const id = event.pointerId;
    pointers.current.delete(id);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const use = () => {
    const picture = img.current;
    if (!picture || !natural) return;
    setCutting(null);
    cropToJpeg(picture, fit).then(onUse, (error: unknown) => setCutting(error instanceof Error ? error.message : 'That picture would not save. Try another.'));
  };

  const said = problem ?? cutting;
  return (
    <section className="wsf" aria-label={`Fit ${name}'s face`}>
      <div className="wsf-bar">
        <button type="button" className="wsf-back" aria-label="Back" onClick={onBack}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <div className="wsf-title"><h1>Fit {name}'s face</h1><p>drag and zoom</p></div>
      </div>
      <div className="wsf-card">
        <div
          className="wsf-crop"
          data-face-crop=""
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onWheel={(event) => { const delta = event.deltaY; zoomTo(fit.zoom * (delta > 0 ? 0.92 : 1.08)); }}
        >
          {broken ? (
            <p className="wsf-crop-broken">That picture would not open here. Try a JPEG or PNG.</p>
          ) : (
            <img
              ref={img}
              src={src}
              alt=""
              draggable={false}
              onLoad={(event) => { const el = event.currentTarget; setNatural({ w: el.naturalWidth, h: el.naturalHeight }); }}
              onError={() => setBroken(true)}
              style={box
                ? { width: `${box.w * 100}%`, height: `${box.h * 100}%`, left: `${box.left * 100}%`, top: `${box.top * 100}%` }
                : { opacity: 0 }}
            />
          )}
        </div>
        <label className="wsf-zoom">
          <span>Zoom</span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={fit.zoom}
            onChange={(event) => { const value = Number(event.currentTarget.value); zoomTo(value); }}
          />
        </label>
        {said ? <p className="wsf-names-problem" role="alert">{said}</p> : null}
        <div className="wsf-pair">
          <button type="button" className="wsf-btn" onClick={onBack}>Back</button>
          <button type="button" className="wsf-btn wsf-primary" disabled={busy || !natural || broken} onClick={use}>{busy ? 'Saving…' : 'Use this'}</button>
        </div>
      </div>
    </section>
  );
}
