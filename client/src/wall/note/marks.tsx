/**
 * The note's line marks (run ISA wall-kit F6): small pictures
 * drawn as hidden SVG in the ink of the control they sit in. The Pi has no
 * emoji font, so none is a glyph, and none says anything alone: the words
 * beside each say what it is.
 */
import type { ReactElement } from 'react';

export type NoteMarkKind =
  | 'close'
  | 'undo'
  | 'clear'
  | 'pen'
  | 'marker'
  | 'brush'
  | 'crayon'
  | 'fill'
  | 'eraser'
  | 'gallery'
  | 'save'
  | 'tick'
  | 'saved'
  | 'owed'
  | 'plus'
  | 'arrow';

const PATHS: Record<NoteMarkKind, ReactElement> = {
  close: <path d="M13 13l22 22M35 13L13 35" />,
  undo: <><path d="M18 14L9 23l9 9" /><path d="M10 23h18a10 10 0 0 1 0 20h-6" /></>,
  clear: <><path d="M12 6h18l8 8v28H12z" /><path d="M30 6v8h8M17 33c3-6 6 2 9-3s5-1 6 1" /></>,
  pen: <><path className="wall-note-pen-body" d="M10 30l26-14 5 6-26 14z" /><path d="M10 30l-6 7 9-1M28 20l5 6" /></>,
  marker: <><path d="M18 22 6 34v6h18l6-6" /><path d="M44 24 34.8 33.2a4 4 0 0 1-5.6 0L18.8 22.8a4 4 0 0 1 0-5.6L28 8" /></>,
  brush: <><path d="M36.7 5.3 28 14l-3.2-3.2a4 4 0 0 0-5.6 0L16 14l18 18 3.2-3.2a4 4 0 0 0 0-5.6L34 20l8.7-8.7a4.2 4.2 0 1 0-6-6Z" /><path d="M18 16c-4 6-8 7-14 8l16 20c4-2 12-10 12-14" /></>,
  crayon: <><path d="M29 7 41 19 16 44H4V32L29 7Z" /><path d="m24 12 12 12M19 17l12 12" /></>,
  fill: <><path d="M38 22 22 6 4.8 23.2a4 4 0 0 0 0 5.6l10.4 10.4a4 4 0 0 0 5.6 0L38 22Z" /><path d="m10 4 10 10M4 26h30" /><path d="M44 40a4 4 0 1 1-8 0c0-3.2 3.4-4.8 4-8 .6 3.2 4 4.8 4 8Z" /></>,
  eraser: <><path className="wall-note-eraser-body" d="M8 30l18-18 12 12-18 18H14z" /><path d="M17 21l12 12M10 44h28" /></>,
  gallery: <><rect x="6" y="8" width="36" height="32" rx="4" /><circle cx="18" cy="20" r="4" /><path d="m42 32-10-10-12 12-6-6-8 8" /></>,
  save: <><path d="M38 42H10a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4h22l10 10v22a4 4 0 0 1-4 4Z" /><path d="M34 42V26H14v16M14 6v10h16" /></>,
  tick: <><circle cx="24" cy="24" r="18" /><path d="M15 24l6 6 12-13" /></>,
  saved: <path d="M10 25l9 9 19-20" />,
  owed: <><circle cx="24" cy="24" r="16" /><path d="M24 14v11l7 5" /></>,
  plus: <path d="M24 10v28M10 24h28" />,
  arrow: <path d="M8 24h30M28 14l10 10-10 10" />,
};

export function NoteMark({ kind }: { kind: NoteMarkKind }) {
  return (
    <svg className={`wall-note-mark wall-note-mark-${kind}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {PATHS[kind]}
    </svg>
  );
}
