/**
 * The family's note board, full screen (run ISA wall-kit F6,
 * ISC-52 to ISC-58, ISC-115, ISC-116; redesigned per approved mockup
 * var/mockup-note-redesign.html with 6 drawing tools, 4 sizes, 12-swatch +
 * full Color Picker sheet, and Save / Reload Saved Drawings gallery).
 *
 * The shell's `note` view, opened from the note on the home board
 * (NoteSlip.tsx). Every control sits outside the 1296 by 792 drawing sheet so
 * nothing drawn can cover a control (ISC-58). The pad is an HTML element and
 * the canvas under it only shows (touch surfaces are HTML).
 */
import { LookGlyph } from '../look/LookGlyph.tsx';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { api, type SavedNoteDrawing } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { useWallHold } from '../hold.ts';
import { wallNoteBoard, type NoteBoard } from './board.ts';
import {
  newNoteId,
  NOTE_ERASER,
  NOTE_TOOLS,
  NOTE_WIDTHS,
  paintLine,
  paintNote,
  type InkColour,
  type InkSize,
  type NotePen,
  type NoteTool,
  type NoteWidth,
} from './ink.ts';
import { NOTE_QUICK_SWATCHES, penColorInfo } from './palette.ts';
import { NoteMark, type NoteMarkKind } from './marks.tsx';
import { NoteColorSheet } from './NoteColorSheet.tsx';
import { defaultDrawingTitle, NoteGallerySheet, NoteReplaceSheet, NoteSaveSheet } from './NoteSavedSheets.tsx';
import { fitCanvas, inkContext, tokenColours } from './NoteSheet.tsx';
import { createNotePad, type NotePad } from './pad.ts';
import { clearWords, HOLD_AFTER_LINE, noteHolds, savingWords, undoLeftWords, undoWords } from './words.ts';
import { wallNoteUse, type NoteUse } from './use.ts';
import './wall-note.css';

export const READY: boolean = true;

export type WallNoteProps = {
  panel: WallPanel;
  /** Read /api/panel again now; resolves once the shell holds the answer. */
  reload: () => Promise<void>;
  /** Close: back to the home board. */
  onHome: () => void;
  /** The note store; the wall's own unless a test hands one in. */
  board?: NoteBoard;
  /** The note-in-use the idle return reads; the wall's own unless a test hands one in. */
  use?: NoteUse;
};

type ActiveTool = NoteTool | 'eraser';
type ActiveSheet = null | 'colors' | 'gallery' | 'save' | 'confirm';

const TOOL_BUTTONS: readonly { id: ActiveTool; label: string; hint: string; mark: NoteMarkKind }[] = [
  ...NOTE_TOOLS.map((t) => ({ id: t.id as ActiveTool, label: t.label, hint: t.hint, mark: t.id as NoteMarkKind })),
  { id: 'eraser', label: 'Eraser', hint: 'rubs out ink', mark: 'eraser' },
];

export function WallNote({ panel, onHome, board: given, use: givenUse }: WallNoteProps) {
  const board = given ?? wallNoteBoard();
  const use = givenUse ?? wallNoteUse();
  const state = useSyncExternalStore(board.subscribe, board.state, board.state);

  const [tool, setTool] = useState<ActiveTool>('pen');
  const [color, setColor] = useState<Exclude<NotePen, 'erase'>>('blue');
  const [width, setWidth] = useState<NoteWidth>(2);
  const [fingerDown, setFingerDown] = useState(false);
  const [lastLineAt, setLastLineAt] = useState<number | null>(null);
  const [noRoom, setNoRoom] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  /** The note-in-use's renewal count (use.ts): each new one touches the hold. */
  const [renewal, setRenewal] = useState(0);

  // Saved drawings gallery & overlay sheets state
  const [sheet, setSheet] = useState<ActiveSheet>(null);
  const [savedDrawings, setSavedDrawings] = useState<SavedNoteDrawing[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [galleryError, setGalleryError] = useState('');
  const [activeDoc, setActiveDoc] = useState<{ id: string; title: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingLoad, setPendingLoad] = useState<SavedNoteDrawing | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /** The ids of the lines on the canvas now, in order, so a line just lifted is not painted twice. */
  const painted = useRef<string[]>([]);
  /** The line a finger just lifted, painted already as it was written. */
  const lifted = useRef<string | null>(null);
  const size = useRef<InkSize | null>(null);
  const colour = useRef<InkColour | null>(null);

  // The pad paints each new piece of a line straight onto the canvas.
  const [pad] = useState<NotePad>(() => createNotePad({
    board,
    newId: () => newNoteId(),
    paint: (line, from) => {
      const ctx = inkContext(canvasRef.current);
      if (ctx && size.current && colour.current) paintLine(ctx, line, size.current, colour.current, from);
    },
  }));

  // The house's note as the panel carries it, and a fresh read on opening.
  const panelNote = panel.blocks.owlery?.note;
  useEffect(() => { board.adopt(panelNote); }, [board, panelNote]);
  useEffect(() => { void board.refresh(); }, [board]);

  // Load saved drawings count once on open so the SAVED button shows how many are kept.
  useEffect(() => {
    let alive = true;
    api.panelNoteSavedList()
      .then((res) => { if (alive) setSavedDrawings(res.drawings); })
      .catch(() => { /* Gallery retries when opened */ });
    return () => { alive = false; };
  }, []);

  // ISC-116: the board holds the wall while it is being written on or while a sheet is open.
  const holding = sheet !== null || noteHolds({ fingerDown, lastLineAt, now: Date.now(), offered: state.cleared !== null, owed: state.owed });
  useWallHold(holding, 'the note board is being written on', renewal);
  // A finger landing, a line finished, and every half minute a finger stays down touch the hold (use.ts).
  useEffect(() => use.onRenew(setRenewal), [use]);
  // The board closed (Close, the idle return, Zone Mode): nothing of it is in use any more.
  useEffect(() => () => { use.end(); }, [use]);
  useEffect(() => {
    if (lastLineAt === null) return;
    const timer = window.setTimeout(() => setLastLineAt(null), Math.max(0, lastLineAt + HOLD_AFTER_LINE - Date.now()));
    return () => window.clearTimeout(timer);
  }, [lastLineAt]);

  // The Undo offered after a clear counts down in words.
  useEffect(() => {
    if (!state.cleared) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [state.cleared]);

  /** Paint the whole note, and the line under a finger on top of it. */
  const repaint = () => {
    const canvas = canvasRef.current;
    const ctx = inkContext(canvas);
    if (!canvas || !ctx) return;
    size.current = fitCanvas(canvas);
    colour.current ??= tokenColours(canvas);
    if (!size.current) return;
    paintNote(ctx, state.strokes, size.current, colour.current);
    const under = pad.live();
    if (under) paintLine(ctx, under, size.current, colour.current);
    painted.current = state.strokes.map((stroke) => stroke.id);
  };

  // After every render: repaint only when the note's lines changed, and not for the line just lifted.
  useLayoutEffect(() => {
    const ids = state.strokes.map((stroke) => stroke.id);
    const before = painted.current;
    const same = ids.length === before.length && ids.every((id, index) => before[index] === id);
    const justLifted = lifted.current !== null && ids.at(-1) === lifted.current
      && ids.length === before.length + 1 && before.every((id, index) => ids[index] === id);
    lifted.current = null;
    if (size.current && (same || justLifted)) painted.current = ids;
    else repaint();
  });

  useEffect(() => {
    window.addEventListener('resize', repaint);
    return () => window.removeEventListener('resize', repaint);
  });

  // Closed with a finger still down (the idle return, Zone Mode): the line so far is a finished line (ISC-115).
  useEffect(() => () => { pad.finishAny(); }, [pad]);

  /** A line was finished: the wall stays on the board for HOLD_AFTER_LINE. */
  const finished = (id: string) => {
    lifted.current = id;
    use.lifted();
    setFingerDown(false);
    setLastLineAt(Date.now());
    setDirty(true);
  };

  const activePen: NotePen = tool === 'eraser' ? NOTE_ERASER : color;
  const activeTool: NoteTool = tool === 'eraser' ? 'pen' : tool;

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.currentTarget;
    const writing = pad.pointer();
    // A second finger while the first still writes is not a line; a first finger the browser lost is finished first.
    if (writing !== null && writing !== event.pointerId && target.hasPointerCapture(writing)) return;
    const bounds = target.getBoundingClientRect();
    const at = { clientX: event.clientX, clientY: event.clientY };
    const pointer = event.pointerId;
    const before = pad.pointer();
    const started = pad.down(pointer, bounds, at, activePen, width, activeTool);
    if (before !== null) {
      use.lifted();
      setLastLineAt(Date.now());
    }
    if (started === 'full') {
      setNoRoom(true);
      return;
    }
    event.preventDefault();
    if (started === 'filled') {
      use.lifted();
      setNoRoom(false);
      setLastLineAt(Date.now());
      setDirty(true);
      return;
    }
    try {
      target.setPointerCapture(pointer);
    } catch {
      // Capture is a convenience: a touch is captured by the browser itself.
    }
    use.down();
    setNoRoom(false);
    setFingerDown(true);
  };

  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = event.pointerId;
    if (pad.pointer() !== pointer) return;
    event.preventDefault();
    const native = event.nativeEvent;
    const coalesced = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    const places = (coalesced.length ? coalesced : [native]).map((one) => ({ clientX: one.clientX, clientY: one.clientY }));
    if (pad.move(pointer, places) === 'full') setNoRoom(true);
  };

  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = event.pointerId;
    const target = event.currentTarget;
    const at = event.type === 'pointercancel' ? undefined : { clientX: event.clientX, clientY: event.clientY };
    if (target.hasPointerCapture(pointer)) target.releasePointerCapture(pointer);
    if (at && pad.move(pointer, [at]) === 'full') setNoRoom(true);
    const line = pad.up(pointer);
    if (line) finished(line.id);
  };

  const lost = (event: ReactPointerEvent<HTMLDivElement>) => {
    const line = pad.up(event.pointerId);
    if (line) finished(line.id);
  };

  // Saved Drawings actions
  const refreshGallery = async () => {
    setGalleryLoading(true);
    setGalleryError('');
    try {
      const res = await api.panelNoteSavedList();
      setSavedDrawings(res.drawings);
    } catch (err) {
      setGalleryError(err instanceof Error && err.message ? err.message : 'Could not load saved drawings.');
    } finally {
      setGalleryLoading(false);
    }
  };

  const openGallery = () => {
    setSheet('gallery');
    void refreshGallery();
  };

  const openSave = () => {
    setGalleryError('');
    setSheet('save');
  };

  const executeLoad = async (drawing: SavedNoteDrawing) => {
    setGalleryBusy(true);
    setGalleryError('');
    try {
      const res = await api.panelNoteSavedLoad(drawing.id);
      board.replace(res.note);
      setActiveDoc({ id: res.drawing.id, title: res.drawing.title });
      setDirty(false);
      setPendingLoad(null);
      setSheet(null);
    } catch (err) {
      setGalleryError(err instanceof Error && err.message ? err.message : 'Could not load that drawing.');
    } finally {
      setGalleryBusy(false);
    }
  };

  const requestLoad = (drawing: SavedNoteDrawing) => {
    if (dirty && state.strokes.length > 0) {
      setPendingLoad(drawing);
      setSheet('confirm');
      return;
    }
    void executeLoad(drawing);
  };

  const handleSave = async (title: string, asNew: boolean) => {
    setGalleryBusy(true);
    setGalleryError('');
    try {
      const targetId = !asNew && activeDoc ? activeDoc.id : null;
      const res = await api.panelNoteSavedSave(title, targetId);
      setSavedDrawings(res.drawings);
      setActiveDoc({ id: res.drawing.id, title: res.drawing.title });
      setDirty(false);
      if (pendingLoad) {
        const next = pendingLoad;
        setPendingLoad(null);
        await executeLoad(next);
        return;
      }
      setSheet(null);
    } catch (err) {
      setGalleryError(err instanceof Error && err.message ? err.message : 'Could not save the drawing.');
    } finally {
      setGalleryBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setGalleryBusy(true);
    setGalleryError('');
    try {
      const res = await api.panelNoteSavedDelete(id);
      setSavedDrawings(res.drawings);
      if (activeDoc?.id === id) setActiveDoc(null);
    } catch (err) {
      setGalleryError(err instanceof Error && err.message ? err.message : 'Could not delete that drawing.');
    } finally {
      setGalleryBusy(false);
    }
  };

  const pickColor = (next: Exclude<NotePen, 'erase'>) => {
    setColor(next);
    if (tool === 'eraser') setTool('pen');
  };

  const undo = undoWords(state);
  const clear = clearWords(state);
  const saving = savingWords(state);
  const empty = state.strokes.length === 0 && !fingerDown;
  const colorInfo = penColorInfo(color);
  const toolMeta = TOOL_BUTTONS.find((t) => t.id === tool) ?? TOOL_BUTTONS[0]!;
  const widthMeta = NOTE_WIDTHS.find((w) => w.id === width) ?? NOTE_WIDTHS[1]!;
  const canSave = state.strokes.length > 0 && state.owed === 0;
  const savedSub = savedDrawings.length === 0
    ? 'gallery'
    : savedDrawings.length === 1
      ? '1 drawing'
      : `${savedDrawings.length} drawings`;

  return (
    <div className="wall-note" data-wall-note="">
      <header className="wall-note-bar">
        <button type="button" className="wall-home-btn" data-wall-home="" aria-label="Close the note: back to the board" onClick={onHome}>
          <NoteMark kind="close" />
          <span>CLOSE</span>
        </button>
        <div className="wall-note-name">
          <span className="wall-note-name-mark" aria-hidden="true"><LookGlyph name="note" on="ground" size={64} /></span>
          <div className="wall-note-name-words">
            <div className="wall-note-name-row">
              <h1>THE NOTE</h1>
              {activeDoc ? <span className="wall-note-doc-pill">{activeDoc.title}</span> : null}
            </div>
            <p>DRAW WITH A FINGER · SAVE FAVORITES TO THE GALLERY</p>
          </div>
        </div>
        <button type="button" className="wall-note-act wall-note-act-compact" data-note-saved="" onClick={openGallery}>
          <NoteMark kind="gallery" />
          <span><b>SAVED</b><small>{savedSub}</small></span>
        </button>
        <button type="button" className="wall-note-act wall-note-act-compact wall-note-act-save" data-note-save="" disabled={!canSave} onClick={openSave}>
          <NoteMark kind="save" />
          <span><b>SAVE</b><small>{canSave ? 'keep drawing' : 'draw first'}</small></span>
        </button>
        <button
          type="button"
          className="wall-note-act"
          data-note-undo=""
          disabled={!undo.can}
          onClick={() => { board.undo(); setDirty(true); }}
        >
          <NoteMark kind="undo" />
          <span><b>UNDO</b><small>{undo.sub}</small></span>
        </button>
        <button
          type="button"
          className="wall-note-act"
          data-note-clear=""
          disabled={!clear.can}
          onClick={() => { board.clear(); setActiveDoc(null); setDirty(false); }}
        >
          <NoteMark kind="clear" />
          <span><b>CLEAR</b><small>{clear.sub}</small></span>
        </button>
      </header>

      <div className="wall-note-body">
        <section className="wall-note-paper" aria-label="The note">
          <span className="wall-note-pin wall-note-pin-l" aria-hidden="true" />
          <span className="wall-note-pin wall-note-pin-r" aria-hidden="true" />
          <p className="wall-note-head" aria-hidden="true">{activeDoc ? activeDoc.title.toUpperCase() : "THE FAMILY'S NOTE"}</p>
          <div
            className="wall-note-pad"
            data-note-pad=""
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onLostPointerCapture={lost}
            data-tool={tool}
          >
            <canvas ref={canvasRef} className="wall-note-ink" aria-hidden="true" />
            {empty && !state.cleared ? (
              <div className="wall-note-clean" aria-hidden="true">
                <p className="wall-note-clean-head">A clean sheet.</p>
                <p>Write with a finger. It stays until someone clears it.</p>
              </div>
            ) : null}
          </div>
          {state.cleared ? (
            <div className="wall-note-cleared" role="status" data-note-cleared="">
              <NoteMark kind="clear" />
              <div className="wall-note-cleared-words">
                <p className="wall-note-cleared-head">The note was cleared.</p>
                <p>{undoLeftWords(state.cleared.until, now)}</p>
                <p>After that, a parent can bring it back from a phone today.</p>
              </div>
              <button type="button" className="wall-note-unclear" data-note-unclear="" onClick={() => board.undo()}>
                <NoteMark kind="undo" />
                <span>UNDO</span>
              </button>
              <span className="wall-note-left" aria-hidden="true" key={state.cleared.op} />
            </div>
          ) : null}
        </section>

        <aside className="wall-note-tools" aria-label="Drawing tools" style={{ '--pen-now': colorInfo.hex } as CSSProperties}>
          <p className="wall-note-tools-label"><span>TOOLS</span><em>{toolMeta.hint}</em></p>
          <div className="wall-note-tool-grid">
            {TOOL_BUTTONS.map((one) => (
              <button
                key={one.id}
                type="button"
                className="wall-note-tool"
                data-note-tool={one.id}
                aria-pressed={tool === one.id}
                onClick={() => setTool(one.id)}
              >
                <NoteMark kind={one.mark} />
                <b>{one.label}</b>
                {tool === one.id ? <NoteMark kind="tick" /> : null}
              </button>
            ))}
          </div>

          <p className="wall-note-tools-label"><span>SIZE</span><em>{widthMeta.label.toLowerCase()}</em></p>
          <div className="wall-note-widths">
            {NOTE_WIDTHS.map((one) => (
              <button
                key={one.id}
                type="button"
                className="wall-note-width"
                data-note-width={one.id}
                aria-pressed={width === one.id}
                onClick={() => setWidth(one.id)}
              >
                <span
                  className="wall-note-size-dot"
                  aria-hidden="true"
                  style={{ width: `${one.dot}px`, height: `${one.dot}px`, backgroundColor: tool === 'eraser' ? undefined : colorInfo.hex }}
                />
                <b>{one.label === 'Medium' ? 'Med' : one.label}</b>
                {width === one.id ? <NoteMark kind="tick" /> : null}
              </button>
            ))}
          </div>

          <p className="wall-note-tools-label"><span>COLOR</span><em>12 quick + custom</em></p>
          <div className="wall-note-color-now">
            <span className="wall-note-color-orb" style={{ backgroundColor: colorInfo.hex }} aria-hidden="true" />
            <div className="wall-note-color-meta">
              <b>{colorInfo.label}</b>
              <small>{colorInfo.hex.toUpperCase()}</small>
            </div>
            <button
              type="button"
              className="wall-note-more-colors"
              data-note-more-colors=""
              onClick={() => setSheet('colors')}
            >
              More ›
            </button>
          </div>
          <div className="wall-note-swatches">
            {NOTE_QUICK_SWATCHES.map((swatch) => {
              const selected = tool !== 'eraser' && (color === swatch.id || colorInfo.hex.toLowerCase() === swatch.hex.toLowerCase());
              return (
                <button
                  key={swatch.id}
                  type="button"
                  className="wall-note-swatch"
                  data-note-pen={swatch.id}
                  aria-label={swatch.label}
                  aria-pressed={selected}
                  onClick={() => pickColor(swatch.id)}
                >
                  <span className="wall-note-swatch-chip" style={{ backgroundColor: swatch.hex }} aria-hidden="true" />
                  {selected ? <NoteMark kind="tick" /> : null}
                </button>
              );
            })}
          </div>

          <div className="wall-note-saving" role="status" data-note-saving={state.saving}>
            <NoteMark kind={saving.saved ? 'saved' : 'owed'} />
            <p>
              <b>{noRoom && state.strokes.length > 0 && state.saving !== 'full' ? 'The note is full' : saving.line}</b>
              <span>{noRoom && state.strokes.length > 0 && state.saving !== 'full' ? 'clear it to write more' : saving.sub}</span>
            </p>
          </div>
        </aside>
      </div>

      {sheet === 'colors' ? (
        <NoteColorSheet
          initial={color}
          onPick={(hex) => {
            pickColor(hex);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet === 'gallery' ? (
        <NoteGallerySheet
          drawings={savedDrawings}
          activeId={activeDoc?.id ?? null}
          loading={galleryLoading}
          error={galleryError}
          canSaveCurrent={canSave}
          onSaveCurrent={openSave}
          onLoad={requestLoad}
          onDelete={(id) => { void handleDelete(id); }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet === 'save' ? (
        <NoteSaveSheet
          initialTitle={activeDoc?.title ?? defaultDrawingTitle()}
          canUpdateExisting={activeDoc !== null}
          busy={galleryBusy}
          error={galleryError}
          onSave={(title, asNew) => { void handleSave(title, asNew); }}
          onClose={() => { setPendingLoad(null); setSheet(null); }}
        />
      ) : null}

      {sheet === 'confirm' && pendingLoad ? (
        <NoteReplaceSheet
          targetTitle={pendingLoad.title}
          busy={galleryBusy}
          onCancel={() => { setPendingLoad(null); setSheet('gallery'); }}
          onSaveFirst={() => { setGalleryError(''); setSheet('save'); }}
          onLoadAnyway={() => { void executeLoad(pendingLoad); }}
        />
      ) : null}
    </div>
  );
}
