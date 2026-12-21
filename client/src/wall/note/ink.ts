/**
 * The family's note, its ink (run ISA wall-kit F6, ISC-53; redesigned with
 * brush tools, paint fill, and custom color picker): what a stroke is, the
 * tools and pens, the note's stated size, and how each tool paints.
 * No React and no DOM, so the rules are proven with plain values.
 */
import type { InkStroke, OwleryNote } from '../../api.ts';

/** The classic named inks, each told apart by its name as well as its colour (ISC-53). `token` is its colour in design/tokens.css. */
export const NOTE_INKS = [
  { id: 'black', label: 'Black', token: '--kit-note-black' },
  { id: 'blue', label: 'Blue', token: '--kit-note-blue' },
  { id: 'red', label: 'Red', token: '--kit-note-red' },
  { id: 'green', label: 'Green', token: '--kit-note-green' },
  { id: 'gold', label: 'Gold', token: '--kit-note-gold' },
] as const;
export type NoteInkId = (typeof NOTE_INKS)[number]['id'];

/** Drawing tools on the board (eraser is represented by `c: 'erase'`). */
export const NOTE_TOOLS = [
  { id: 'pen', label: 'Pen', hint: 'crisp ink' },
  { id: 'marker', label: 'Marker', hint: 'bold highlight' },
  { id: 'brush', label: 'Brush', hint: 'soft paint' },
  { id: 'crayon', label: 'Crayon', hint: 'textured chalk' },
  { id: 'fill', label: 'Fill', hint: 'tap area to fill' },
] as const;
export type NoteTool = (typeof NOTE_TOOLS)[number]['id'];

/** A pen colour: one of the 5 named inks, any custom 6-digit hex colour, or the eraser. */
export type NotePen = NoteInkId | 'erase' | `#${string}`;
export const NOTE_ERASER = 'erase';

export const NOTE_WIDTHS = [
  { id: 1, label: 'Fine', dot: 8 },
  { id: 2, label: 'Medium', dot: 15 },
  { id: 3, label: 'Bold', dot: 22 },
  { id: 4, label: 'Wide', dot: 30 },
] as const;
export type NoteWidth = (typeof NOTE_WIDTHS)[number]['id'];

/** The writing sheet on the full-screen board, in CSS px. A smaller sheet (the home board's slip) draws in proportion. */
export const NOTE_SHEET = { width: 1296, height: 792 } as const;
/** A pen's line on the full sheet, in CSS px, by width. */
export const PEN_PX: Readonly<Record<NoteWidth, number>> = { 1: 5, 2: 10, 3: 20, 4: 34 };
/** The eraser's swath on the full sheet, in CSS px, by width. */
export const ERASER_PX: Readonly<Record<NoteWidth, number>> = { 1: 28, 2: 56, 3: 104, 4: 148 };

/** The note's stated size, the server's own (server/modules/owlery/note.ts). */
export const MAX_NOTE_STROKES = 400;
export const MAX_STROKE_POINTS = 2_000;
export const MAX_NOTE_BYTES = 160 * 1024;

/** One line (or paint fill) of the note as the wall holds it. */
export type NoteStroke = InkStroke & { id: string; c: NotePen; w: NoteWidth; t?: NoteTool };
/** The note as the house last said it, with its revision (a newer answer has a higher one). */
export type NoteState = { strokes: NoteStroke[]; rev: number; updated_at: string | null };

const NAMED_PENS: readonly string[] = [...NOTE_INKS.map((ink) => ink.id), NOTE_ERASER];
const TOOL_IDS: readonly string[] = NOTE_TOOLS.map((t) => t.id);

export function isHexColor(value: string): value is `#${string}` {
  if (value.length !== 7 || value.charCodeAt(0) !== 35) return false;
  for (let i = 1; i < 7; i++) {
    const ch = value.charCodeAt(i);
    const digit = ch >= 48 && ch <= 57;
    const lower = ch >= 97 && ch <= 102;
    if (!digit && !lower) return false;
  }
  return true;
}

const isPoint = (point: unknown): point is [number, number] =>
  Array.isArray(point) && point.length === 2 && point.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000);

/** One line as the server sent it, checked; null when it is not one. */
export function readStroke(raw: unknown): NoteStroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const { id, p, c, w, t } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || !id) return null;
  if (!Array.isArray(p) || p.length === 0 || !p.every(isPoint)) return null;
  if (typeof c !== 'string' || !(NAMED_PENS.includes(c) || isHexColor(c))) return null;
  if (w !== 1 && w !== 2 && w !== 3 && w !== 4) return null;
  let tool: NoteTool | undefined;
  if (t !== undefined) {
    if (typeof t !== 'string' || !TOOL_IDS.includes(t)) return null;
    if (c === NOTE_ERASER && t !== 'pen') return null;
    if (t === 'fill' && p.length !== 1) return null;
    if (t !== 'pen') tool = t as NoteTool;
  }
  const points = p.map(([x, y]) => [x, y] as [number, number]);
  return tool ? { id, p: points, c: c as NotePen, w, t: tool } : { id, p: points, c: c as NotePen, w };
}

/**
 * The note in the panel's Owlery block, or a note route's answer. Its lines
 * carry their id and pen, and the note its revision, beside the Owlery ink
 * type's fields; a line that is not a line is left out.
 */
export function readNote(raw: OwleryNote | null | undefined): NoteState | null {
  if (!raw || typeof raw !== 'object' || !raw.ink || !Array.isArray(raw.ink.strokes)) return null;
  const rev = (raw as { rev?: unknown }).rev;
  return {
    strokes: raw.ink.strokes.map(readStroke).filter((stroke): stroke is NoteStroke => stroke !== null),
    rev: typeof rev === 'number' && Number.isInteger(rev) ? rev : 0,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

/** A line's stored size in bytes, as the server measures it (its pen, optional tool, and points, ASCII). */
export function strokeBytes(stroke: Pick<NoteStroke, 'p' | 'c' | 'w' | 't'>): number {
  return stroke.t && stroke.t !== 'pen'
    ? JSON.stringify({ p: stroke.p, c: stroke.c, w: stroke.w, t: stroke.t }).length
    : JSON.stringify({ p: stroke.p, c: stroke.c, w: stroke.w }).length;
}

export function noteBytes(strokes: readonly NoteStroke[]): number {
  let total = 0;
  for (const stroke of strokes) total += strokeBytes(stroke);
  return total;
}

/** Whether one more line can start on the note: a line count left, and room for a dot. */
export function noteHasRoom(strokes: readonly NoteStroke[]): boolean {
  return strokes.length < MAX_NOTE_STROKES && noteBytes(strokes) + strokeBytes({ p: [[1000, 1000]], c: 'black', w: 1 }) <= MAX_NOTE_BYTES;
}

/** A new line's id: the wall's own, so a save sent twice is one line. Random, from the page's crypto (no secure context needed). */
export function newNoteId(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(12));
  return `n${[...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A line growing under a finger: its points so far and their bytes. A point
 * the line already ends on adds nothing; the line stops growing at its
 * point limit or when the note would pass its size, and says so.
 */
export type LiveLine = { pen: NotePen; width: NoteWidth; tool: NoteTool; p: [number, number][]; full: boolean };

export function startLine(pen: NotePen, width: NoteWidth, point: [number, number], tool: NoteTool = 'pen'): LiveLine {
  return { pen, width, tool: pen === NOTE_ERASER ? 'pen' : tool, p: [point], full: false };
}

/** Add a point; true when it was added (and so should be painted). `room` is the bytes the note has left for this line. */
export function growLine(line: LiveLine, point: [number, number], room: number): boolean {
  if (line.full) return false;
  const last = line.p[line.p.length - 1];
  if (last && last[0] === point[0] && last[1] === point[1]) return false;
  // A point costs at most 12 bytes ("[1000,1000],").
  if (line.p.length >= MAX_STROKE_POINTS || strokeBytes({ p: line.p, c: line.pen, w: line.width, t: line.tool }) + 12 > room) {
    line.full = true;
    return false;
  }
  line.p.push(point);
  return true;
}

// ── painting ──────────────────────────────────────────────────────────────────

/** The parts of a canvas's 2D context the note uses, so a test can hand in a recorder. */
export type InkContext = {
  globalCompositeOperation: string;
  globalAlpha?: number;
  strokeStyle: string;
  fillStyle: string;
  shadowColor?: string;
  shadowBlur?: number;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  stroke(): void;
  fill(): void;
  fillRect?(x: number, y: number, width: number, height: number): void;
  clearRect(x: number, y: number, width: number, height: number): void;
  getImageData?(x: number, y: number, width: number, height: number): ImageData;
  putImageData?(data: ImageData, x: number, y: number): void;
};
/** A sheet's size in the canvas's own units. */
export type InkSize = { width: number; height: number };
/** The colour of an ink, read from its token by the caller (the page reads design/tokens.css through getComputedStyle). */
export type InkColour = (ink: NoteInkId) => string;

/** A line's width on a sheet of this size: the full sheet's pixels, in proportion. */
export function lineWidthOn(size: InkSize, pen: NotePen, width: NoteWidth): number {
  const px = pen === NOTE_ERASER ? ERASER_PX[width] : PEN_PX[width];
  return (px * size.width) / NOTE_SHEET.width;
}

const at = (size: InkSize, [x, y]: readonly [number, number]): [number, number] => [(x / 1000) * size.width, (y / 1000) * size.height];

function resolveColor(pen: NotePen, colour: InkColour): string {
  if (pen === NOTE_ERASER) return colour('black');
  if (pen.charCodeAt(0) === 35) return pen;
  return colour(pen as NoteInkId);
}

/** Parse a CSS hex or functional channel string from getComputedStyle into [r, g, b]. */
function cssToChannels(value: string): [number, number, number] {
  const trimmed = value.trim();
  if (trimmed.charCodeAt(0) === 35) {
    if (trimmed.length === 4) {
      return [
        parseInt(trimmed[1]! + trimmed[1]!, 16),
        parseInt(trimmed[2]! + trimmed[2]!, 16),
        parseInt(trimmed[3]! + trimmed[3]!, 16),
      ];
    }
    if (trimmed.length === 7) {
      return [
        parseInt(trimmed.slice(1, 3), 16) || 0,
        parseInt(trimmed.slice(3, 5), 16) || 0,
        parseInt(trimmed.slice(5, 7), 16) || 0,
      ];
    }
  }
  const open = trimmed.indexOf('(');
  const close = trimmed.indexOf(')', open + 1);
  if (open > 0 && close > open) {
    const parts = trimmed.slice(open + 1, close).split(',').map((s) => Number(s.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return [parts[0]!, parts[1]!, parts[2]!];
    }
  }
  return [28, 42, 41];
}

/** Deterministic pseudo-random generator for crayon grain so repaints & thumbnails match identically. */
function makeGrainRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = Math.imul(state ^ (state >>> 15), 0x85ebca6b) >>> 0;
    state = Math.imul(state ^ (state >>> 13), 0xc2b2ae35) >>> 0;
    return ((state ^ (state >>> 16)) >>> 0) / 4294967296;
  };
}

/** Fast iterative flood fill on the transparent drawing canvas (works over cream paper and painted pixels). */
function floodFillCanvas(ctx: InkContext, size: InkSize, point: readonly [number, number], cssColor: string): void {
  if (!ctx.getImageData || !ctx.putImageData) return;
  const w = Math.floor(size.width);
  const h = Math.floor(size.height);
  if (w <= 0 || h <= 0) return;
  const [px, py] = at(size, point);
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(px)));
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(py)));

  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const idx0 = (y0 * w + x0) * 4;
  const tr = data[idx0]!;
  const tg = data[idx0 + 1]!;
  const tb = data[idx0 + 2]!;
  const ta = data[idx0 + 3]!;
  const [fr, fg, fb] = cssToChannels(cssColor);

  const targetEmpty = ta < 32;
  if (!targetEmpty && Math.abs(tr - fr) < 8 && Math.abs(tg - fg) < 8 && Math.abs(tb - fb) < 8 && ta > 240) return;

  const tol = 42;
  const matches = (i: number): boolean => {
    const a = data[i + 3]!;
    if (targetEmpty) return a < 32;
    return a >= 32
      && Math.abs(data[i]! - tr) <= tol
      && Math.abs(data[i + 1]! - tg) <= tol
      && Math.abs(data[i + 2]! - tb) <= tol;
  };

  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const startPos = y0 * w + x0;
  stack[sp++] = startPos;
  visited[startPos] = 1;

  while (sp > 0) {
    const pos = stack[--sp]!;
    const x = pos % w;
    const y = (pos - x) / w;
    const i = pos * 4;
    data[i] = fr;
    data[i + 1] = fg;
    data[i + 2] = fb;
    data[i + 3] = 255;

    if (x > 0) {
      const left = pos - 1;
      if (!visited[left] && matches(left * 4)) { visited[left] = 1; stack[sp++] = left; }
    }
    if (x < w - 1) {
      const right = pos + 1;
      if (!visited[right] && matches(right * 4)) { visited[right] = 1; stack[sp++] = right; }
    }
    if (y > 0) {
      const up = pos - w;
      if (!visited[up] && matches(up * 4)) { visited[up] = 1; stack[sp++] = up; }
    }
    if (y < h - 1) {
      const down = pos + w;
      if (!visited[down] && matches(down * 4)) { visited[down] = 1; stack[sp++] = down; }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Paint one line (or paint fill), or its newest part: the points from `from` on,
 * joined to the point before. A pen paints over; the eraser takes ink away beneath it.
 * A single point is a dot (or a flood fill when `t === 'fill'`).
 */
export function paintLine(
  ctx: InkContext,
  line: { p: readonly [number, number][]; c: NotePen; w: NoteWidth; t?: NoteTool },
  size: InkSize,
  colour: InkColour,
  from = 0,
): void {
  if (line.p.length === 0 || from >= line.p.length) return;
  const tool: NoteTool = line.c === NOTE_ERASER ? 'pen' : (line.t ?? 'pen');
  const cssColor = resolveColor(line.c, colour);

  if (tool === 'fill') {
    if (from === 0) floodFillCanvas(ctx, size, line.p[0]!, cssColor);
    return;
  }

  const width = lineWidthOn(size, line.c, line.w);
  ctx.save();
  if (line.c === NOTE_ERASER) {
    // Only the eraser's own opacity counts here: any solid ink takes the same ink away.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = cssColor;
    ctx.fillStyle = cssColor;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  } else if (tool === 'marker') {
    ctx.globalCompositeOperation = 'source-over';
    if ('globalAlpha' in ctx) ctx.globalAlpha = 0.24;
    ctx.strokeStyle = cssColor;
    ctx.fillStyle = cssColor;
    ctx.lineWidth = width * 2.2;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'round';
  } else if (tool === 'brush') {
    ctx.globalCompositeOperation = 'source-over';
    if ('globalAlpha' in ctx) ctx.globalAlpha = 0.65;
    if ('shadowColor' in ctx) ctx.shadowColor = cssColor;
    if ('shadowBlur' in ctx) ctx.shadowBlur = Math.max(2, width * 0.65);
    ctx.strokeStyle = cssColor;
    ctx.fillStyle = cssColor;
    ctx.lineWidth = width * 1.45;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = cssColor;
    ctx.fillStyle = cssColor;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  if (tool === 'crayon' && ctx.fillRect) {
    const start = Math.max(0, from - 1);
    const grainSize = Math.max(1.2, (2.4 * size.width) / NOTE_SHEET.width);
    const radius = width * 0.85;
    const grainsPerStep = Math.max(6, Math.round(width * 1.1));
    const stepPx = Math.max(2, (3.5 * size.width) / NOTE_SHEET.width);
    const endIdx = line.p.length === 1 ? 0 : line.p.length - 1;
    for (let i = start; i <= endIdx; i++) {
      const a = at(size, line.p[i]!);
      const b = i + 1 < line.p.length ? at(size, line.p[i + 1]!) : a;
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(dist / stepPx));
      const seed = (line.p[i]![0] * 73856093) ^ (line.p[i]![1] * 19349663) ^ (i * 83492791) ^ (line.w * 2654435761);
      const rng = makeGrainRng(seed);
      for (let s = 0; s <= steps; s++) {
        const frac = steps === 0 ? 0 : s / steps;
        const cx = a[0] + (b[0] - a[0]) * frac;
        const cy = a[1] + (b[1] - a[1]) * frac;
        for (let g = 0; g < grainsPerStep; g++) {
          const ang = rng() * Math.PI * 2;
          const rad = rng() * radius;
          if ('globalAlpha' in ctx) ctx.globalAlpha = 0.25 + rng() * 0.55;
          ctx.fillRect(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, grainSize, grainSize);
        }
      }
      if (i + 1 >= line.p.length) break;
    }
    ctx.restore();
    return;
  }

  if (line.p.length === 1) {
    const [x, y] = at(size, line.p[0]!);
    ctx.beginPath();
    ctx.arc(x, y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const start = Math.max(0, from - 1);
    ctx.beginPath();
    const [x0, y0] = at(size, line.p[start]!);
    ctx.moveTo(x0, y0);
    for (let i = start + 1; i < line.p.length; i++) {
      const [x, y] = at(size, line.p[i]!);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Paint the whole note on a clean sheet, in the order it was written, so an eraser takes only what came before it. */
export function paintNote(ctx: InkContext, strokes: readonly NoteStroke[], size: InkSize, colour: InkColour): void {
  ctx.clearRect(0, 0, size.width, size.height);
  for (const stroke of strokes) paintLine(ctx, stroke, size, colour);
}
