/**
 * Saved Drawings overlays for the Kitchen Wall Note Board:
 * - NoteGallerySheet: paged 2x3 thumbnail gallery (zero scrollbars) to reload or delete saved drawings.
 * - NoteSaveSheet: name and save the current board using 1-tap chips or the wall's touch Keyboard.
 * - NoteReplaceSheet: confirmation before replacing unsaved drawing on the board.
 */
import { useState } from 'react';
import type { SavedNoteDrawing } from '../../api.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { NoteSheet } from './NoteSheet.tsx';
import { readStroke, type NoteStroke } from './ink.ts';

const PAGE_SIZE = 6;

function drawingStrokes(drawing: SavedNoteDrawing): NoteStroke[] {
  return drawing.strokes.map(readStroke).filter((s): s is NoteStroke => s !== null);
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function defaultDrawingTitle(now = new Date()): string {
  const monthDay = now.toLocaleString('en-US', { month: 'short', day: 'numeric' });
  const hour = now.getHours();
  const part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  return `${monthDay} · ${part}`;
}

export function NoteGallerySheet({
  drawings,
  activeId,
  loading,
  error,
  canSaveCurrent,
  onSaveCurrent,
  onLoad,
  onDelete,
  onClose,
}: {
  drawings: readonly SavedNoteDrawing[];
  activeId: string | null;
  loading: boolean;
  error: string;
  canSaveCurrent: boolean;
  onSaveCurrent: () => void;
  onLoad: (drawing: SavedNoteDrawing) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [page, setPage] = useState(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const pages = Math.max(1, Math.ceil(drawings.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const shown = drawings.slice(at * PAGE_SIZE, at * PAGE_SIZE + PAGE_SIZE);

  return (
    <div className="wall-note-sheet" data-note-sheet="gallery" role="dialog" aria-modal="true" aria-label="Saved Drawings">
      <button type="button" className="wall-note-sheet-backdrop" aria-label="Close saved drawings" onClick={onClose} />
      <div className="wall-note-sheet-card wall-note-gallery-card">
        <div className="wall-note-sheet-head">
          <span className="wall-note-sheet-title">Saved Drawings</span>
          <button
            type="button"
            className="wall-note-sheet-btn wall-note-sheet-btn-primary"
            disabled={!canSaveCurrent}
            onClick={onSaveCurrent}
          >
            + Save current
          </button>
          <button type="button" className="wall-note-sheet-btn" onClick={onClose}>Done</button>
        </div>

        <p className="wall-note-sheet-sub">
          Tap Load to bring any saved drawing back onto the family note board.
        </p>

        {error ? <p className="wall-note-sheet-error" role="alert">{error}</p> : null}

        {loading && drawings.length === 0 ? (
          <div className="wall-note-gallery-empty" role="status">
            <b>Reading saved drawings…</b>
          </div>
        ) : drawings.length === 0 ? (
          <div className="wall-note-gallery-empty">
            <b>No saved drawings yet</b>
            <p>Draw something on the board and tap Save to keep it here.</p>
          </div>
        ) : (
          <div className="wall-note-gallery-grid">
            {shown.map((item) => {
              const active = item.id === activeId;
              const confirming = confirmDeleteId === item.id;
              return (
                <div key={item.id} className="wall-note-saved-card" data-saved-id={item.id} data-active={active ? 'true' : 'false'}>
                  <div className="wall-note-saved-thumb">
                    <NoteSheet strokes={drawingStrokes(item)} className="wall-note-saved-thumb-ink" />
                  </div>
                  <div className="wall-note-saved-info">
                    <b>{item.title}</b>
                    <small>{formatWhen(item.updated_at)}</small>
                  </div>
                  <div className="wall-note-saved-actions">
                    {confirming ? (
                      <>
                        <button type="button" className="wall-note-saved-act" onClick={() => setConfirmDeleteId(null)}>Keep</button>
                        <button
                          type="button"
                          className="wall-note-saved-act wall-note-saved-act-load"
                          data-note-delete-confirm={item.id}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDelete(item.id);
                          }}
                        >
                          Delete
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="wall-note-saved-act wall-note-saved-act-load"
                          data-note-load={item.id}
                          onClick={() => onLoad(item)}
                        >
                          {active ? 'Reload' : 'Load'}
                        </button>
                        <button
                          type="button"
                          className="wall-note-saved-act wall-note-saved-act-del"
                          aria-label={`Delete ${item.title}`}
                          data-note-delete={item.id}
                          onClick={() => setConfirmDeleteId(item.id)}
                        >
                          ✕
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="wall-note-gallery-foot">
          <span className="wall-note-gallery-note">Saved drawings are kept on the house server and included in Burrow exports.</span>
          {pages > 1 ? (
            <div className="wall-note-gallery-pager">
              <button
                type="button"
                className="wall-note-sheet-btn wall-note-pager-btn"
                aria-label="Previous page"
                disabled={at === 0}
                onClick={() => setPage(at - 1)}
              >
                ‹
              </button>
              <span>Page {at + 1} of {pages}</span>
              <button
                type="button"
                className="wall-note-sheet-btn wall-note-pager-btn"
                aria-label="Next page"
                disabled={at >= pages - 1}
                onClick={() => setPage(at + 1)}
              >
                ›
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function NoteSaveSheet({
  initialTitle,
  canUpdateExisting,
  busy,
  error,
  onSave,
  onClose,
}: {
  initialTitle: string;
  canUpdateExisting: boolean;
  busy: boolean;
  error: string;
  onSave: (title: string, asNew: boolean) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const quickNames = [defaultDrawingTitle(), 'Family Note', 'Art Corner', 'Reminder'];
  const trimmed = title.trim();

  return (
    <div className="wall-note-sheet" data-note-sheet="save" role="dialog" aria-modal="true" aria-label="Save Drawing">
      <button type="button" className="wall-note-sheet-backdrop" aria-label="Close save dialog" onClick={onClose} />
      <div className="wall-note-sheet-card wall-note-save-card">
        <div className="wall-note-sheet-head">
          <span className="wall-note-sheet-title">Save Drawing</span>
          <button type="button" className="wall-note-sheet-btn" disabled={busy} onClick={onClose}>Cancel</button>
          {canUpdateExisting ? (
            <button
              type="button"
              className="wall-note-sheet-btn"
              data-note-save-new=""
              disabled={busy || !trimmed}
              onClick={() => onSave(trimmed, true)}
            >
              Save as new
            </button>
          ) : null}
          <button
            type="button"
            className="wall-note-sheet-btn wall-note-sheet-btn-primary"
            data-note-save-confirm=""
            disabled={busy || !trimmed}
            onClick={() => onSave(trimmed, !canUpdateExisting)}
          >
            {busy ? 'Saving…' : canUpdateExisting ? 'Update drawing' : 'Save drawing'}
          </button>
        </div>

        <div className="wall-note-save-field">
          <span className="wall-note-save-typed">
            {title || <em>Type a name for this drawing</em>}
            <i className="wall-note-save-caret" aria-hidden="true" />
          </span>
          <button type="button" className="wall-note-sheet-btn wall-note-save-clear" disabled={!title} onClick={() => setTitle('')}>
            Clear
          </button>
        </div>

        <div className="wall-note-quick-names">
          {quickNames.map((name) => (
            <button key={name} type="button" className="wall-note-quick-chip" onClick={() => setTitle(name)}>
              {name}
            </button>
          ))}
        </div>

        {error ? <p className="wall-note-sheet-error" role="alert">{error}</p> : null}

        <div className="wall-note-save-keys">
          <Keyboard value={title} onChange={setTitle} max={40} label="Keyboard for drawing name" />
        </div>
      </div>
    </div>
  );
}

export function NoteReplaceSheet({
  targetTitle,
  busy,
  onCancel,
  onSaveFirst,
  onLoadAnyway,
}: {
  targetTitle: string;
  busy: boolean;
  onCancel: () => void;
  onSaveFirst: () => void;
  onLoadAnyway: () => void;
}) {
  return (
    <div className="wall-note-sheet" data-note-sheet="confirm" role="alertdialog" aria-modal="true" aria-label="Replace board?">
      <button type="button" className="wall-note-sheet-backdrop" aria-label="Cancel" onClick={onCancel} />
      <div className="wall-note-sheet-card wall-note-confirm-card">
        <div className="wall-note-sheet-head">
          <span className="wall-note-sheet-title">Replace board?</span>
        </div>
        <p className="wall-note-confirm-words">
          The board has unsaved drawing on it. Save it first, or load <b>{targetTitle}</b> instead?
        </p>
        <div className="wall-note-confirm-btns">
          <button type="button" className="wall-note-sheet-btn" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="wall-note-sheet-btn" disabled={busy} data-note-replace-save="" onClick={onSaveFirst}>
            Save current first
          </button>
          <button
            type="button"
            className="wall-note-sheet-btn wall-note-sheet-btn-primary"
            disabled={busy}
            data-note-replace-load=""
            onClick={onLoadAnyway}
          >
            {busy ? 'Loading…' : 'Load anyway'}
          </button>
        </div>
      </div>
    </div>
  );
}
