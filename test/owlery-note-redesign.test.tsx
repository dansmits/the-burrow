import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { openDb, type DB } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { contentDifferences, restore as drillRestore } from '../server/restore-drill.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { seedUsers } from '../server/seed.ts';
import {
  addStroke,
  deleteSavedDrawing,
  exportNote,
  listSavedDrawings,
  loadSavedDrawing,
  noteView,
  restoreNote,
  saveDrawing,
} from '../server/modules/owlery/note.ts';
import { paintLine, paintNote, readStroke, strokeBytes, type InkContext, type NoteStroke } from '../client/src/wall/note/ink.ts';
import { hexToHsv, hsvToHex, penColorInfo } from '../client/src/wall/note/palette.ts';
import { NoteColorSheet } from '../client/src/wall/note/NoteColorSheet.tsx';
import { NoteGallerySheet, NoteReplaceSheet, NoteSaveSheet } from '../client/src/wall/note/NoteSavedSheets.tsx';

const HOUSE = '192.0.2.42';
const REMOTE = '198.51.100.42';
const NETS = '192.0.2.0/24';
const WALL = '/api/panel/m/owlery/note';

let tmp: string;
const origNets = process.env.BURROW_WALL_NETS;

beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-note-redesign-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
afterEach(() => {
  if (origNets === undefined) delete process.env.BURROW_WALL_NETS;
  else process.env.BURROW_WALL_NETS = origNets;
});

function freshDb(): DB {
  return openDb(join(tmp, `${rid('nd')}.sqlite`), allMigrations());
}

function freshApp() {
  const app = createApp(join(tmp, `${rid('na')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function wallReq(app: ReturnType<typeof createApp>, ip: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.fetch(new Request(`http://burrow.local${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { host: 'burrow.local', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), ip);
}

describe('redesigned note board: brush tools, paint fill, custom colors, and saved drawings', () => {
  test('server accepts marker, brush, crayon, fill, width 4, and #rrggbb custom colors', () => {
    const db = freshDb();
    const at = new Date('2026-12-20T22:00:00.000Z');
    addStroke(db, { id: 'stkMarker1', p: [[100, 100], [300, 100]], c: '#e06b20', w: 4, t: 'marker' }, at);
    addStroke(db, { id: 'stkBrush01', p: [[150, 200], [350, 220]], c: '#6f3296', w: 3, t: 'brush' }, at);
    addStroke(db, { id: 'stkCrayon1', p: [[200, 300], [400, 340]], c: 'green', w: 2, t: 'crayon' }, at);
    addStroke(db, { id: 'stkFill001', p: [[500, 500]], c: '#2889cc', w: 2, t: 'fill' }, at);

    const view = noteView(db)!;
    expect(view.ink.strokes).toEqual([
      { id: 'stkMarker1', p: [[100, 100], [300, 100]], c: '#e06b20', w: 4, t: 'marker' },
      { id: 'stkBrush01', p: [[150, 200], [350, 220]], c: '#6f3296', w: 3, t: 'brush' },
      { id: 'stkCrayon1', p: [[200, 300], [400, 340]], c: 'green', w: 2, t: 'crayon' },
      { id: 'stkFill001', p: [[500, 500]], c: '#2889cc', w: 2, t: 'fill' },
    ]);

    // Client readStroke and strokeBytes match server shape byte-for-byte
    for (const s of view.ink.strokes) {
      expect(readStroke(s)).toEqual(s);
      expect(strokeBytes(s)).toBe(JSON.stringify({ p: s.p, c: s.c, w: s.w, t: s.t }).length);
    }
  });

  test('flood fill paints contiguous empty region bounded by an opaque wall on canvas ImageData', () => {
    const w = 10;
    const h = 10;
    const pixels = new Uint8ClampedArray(w * h * 4);
    // Draw a vertical opaque wall at x = 5 separating left (x=0..4) from right (x=6..9)
    for (let y = 0; y < h; y++) {
      const idx = (y * w + 5) * 4;
      pixels[idx] = 20; pixels[idx + 1] = 20; pixels[idx + 2] = 20; pixels[idx + 3] = 255;
    }
    const ctx: InkContext = {
      globalCompositeOperation: 'source-over',
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      stroke() {},
      fill() {},
      clearRect() { pixels.fill(0); },
      getImageData: () => ({ data: pixels, width: w, height: h } as unknown as ImageData),
      putImageData: (img) => { pixels.set(img.data); },
    };

    // Fill at x = 200 (px 2), y = 500 (px 5) with #ff8000
    paintLine(ctx, { p: [[200, 500]], c: '#ff8000', w: 2, t: 'fill' }, { width: w, height: h }, () => '#000000');

    // Left side filled with (255, 128, 0, 255)
    const leftIdx = (5 * w + 2) * 4;
    expect([pixels[leftIdx], pixels[leftIdx + 1], pixels[leftIdx + 2], pixels[leftIdx + 3]]).toEqual([255, 128, 0, 255]);
    // Wall untouched
    const wallIdx = (5 * w + 5) * 4;
    expect([pixels[wallIdx], pixels[wallIdx + 1], pixels[wallIdx + 2], pixels[wallIdx + 3]]).toEqual([20, 20, 20, 255]);
    // Right side untouched (transparent)
    const rightIdx = (5 * w + 8) * 4;
    expect(pixels[rightIdx + 3]).toBe(0);
  });

  test('crayon tool draws deterministic grain dots and brush/marker apply their styles', () => {
    const rects: number[][] = [];
    const alphas: number[] = [];
    const caps: string[] = [];
    const ctx: InkContext = {
      globalCompositeOperation: 'source-over',
      globalAlpha: 1,
      strokeStyle: '',
      fillStyle: '',
      shadowColor: '',
      shadowBlur: 0,
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      save() {},
      restore() { this.globalAlpha = 1; this.shadowBlur = 0; },
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      stroke() { alphas.push(this.globalAlpha ?? 1); caps.push(this.lineCap); },
      fill() {},
      fillRect(x, y, rw, rh) { rects.push([x, y, rw, rh]); },
      clearRect() {},
    };
    const strokes: NoteStroke[] = [
      { id: 'mk1', p: [[100, 100], [200, 100]], c: '#ff0000', w: 2, t: 'marker' },
      { id: 'br1', p: [[100, 200], [200, 200]], c: '#00ff00', w: 2, t: 'brush' },
      { id: 'cr1', p: [[100, 300], [200, 300]], c: '#0000ff', w: 2, t: 'crayon' },
    ];
    paintNote(ctx, strokes, { width: 1296, height: 792 }, () => '#1f2422');
    expect(caps).toEqual(['square', 'round']);
    expect(alphas[0]).toBeCloseTo(0.24, 2);
    expect(alphas[1]).toBeCloseTo(0.65, 2);
    expect(rects.length).toBeGreaterThan(20);
  });

  test('save, update, reload, delete saved drawings and enforce LAN-only wall gates', async () => {
    process.env.BURROW_WALL_NETS = NETS;
    const app = freshApp();

    // Empty board cannot be saved
    expect((await wallReq(app, HOUSE, `${WALL}/saved`, { title: 'Empty' })).status).toBe(400);

    // Draw two strokes and save to gallery
    expect((await wallReq(app, HOUSE, `${WALL}/strokes`, { id: 'strokeOne1', p: [[100, 100], [300, 300]], c: '#e06b20', w: 3, t: 'brush' })).status).toBe(200);
    expect((await wallReq(app, HOUSE, `${WALL}/strokes`, { id: 'strokeTwo2', p: [[500, 500]], c: '#2889cc', w: 2, t: 'fill' })).status).toBe(200);

    const savedRes = await wallReq(app, HOUSE, `${WALL}/saved`, { title: 'Winter Cabin' });
    expect(savedRes.status).toBe(200);
    const savedBody = (await savedRes.json()) as { drawing: { id: string; title: string; strokes: NoteStroke[] }; drawings: { id: string }[] };
    expect(savedBody.drawing.title).toBe('Winter Cabin');
    expect(savedBody.drawing.strokes).toHaveLength(2);
    expect(savedBody.drawings).toHaveLength(1);

    // Non-LAN IP and tunneled requests are refused
    expect((await wallReq(app, REMOTE, `${WALL}/saved`, { title: 'Intruder' })).status).toBe(403);
    expect((await wallReq(app, HOUSE, `${WALL}/saved`, { title: 'Tunneled' }, { 'cf-connecting-ip': REMOTE })).status).toBe(404);

    // Update existing drawing in place
    expect((await wallReq(app, HOUSE, `${WALL}/strokes`, { id: 'strokeThr3', p: [[400, 400], [450, 450]], c: 'red', w: 2 })).status).toBe(200);
    const updRes = await wallReq(app, HOUSE, `${WALL}/saved`, { id: savedBody.drawing.id, title: 'Winter Cabin v2' });
    expect(updRes.status).toBe(200);
    const updBody = (await updRes.json()) as { drawing: { id: string; title: string; strokes: NoteStroke[] }; drawings: { id: string }[] };
    expect(updBody.drawing.id).toBe(savedBody.drawing.id);
    expect(updBody.drawing.title).toBe('Winter Cabin v2');
    expect(updBody.drawing.strokes).toHaveLength(3);
    expect(updBody.drawings).toHaveLength(1);

    // Clear board, draw something else, then load the saved drawing back
    expect((await wallReq(app, HOUSE, `${WALL}/clear`, { id: 'clearOp99' })).status).toBe(200);
    expect((await wallReq(app, HOUSE, `${WALL}/strokes`, { id: 'otherLine1', p: [[50, 50], [90, 90]], c: 'black', w: 1 })).status).toBe(200);

    const loadRes = await wallReq(app, HOUSE, `${WALL}/saved/load`, { id: savedBody.drawing.id });
    expect(loadRes.status).toBe(200);
    const loadBody = (await loadRes.json()) as { note: { ink: { strokes: NoteStroke[] } }; drawing: { title: string } };
    expect(loadBody.drawing.title).toBe('Winter Cabin v2');
    expect(loadBody.note.ink.strokes).toHaveLength(3);
    expect(loadBody.note.ink.strokes[0]!.t).toBe('brush');
    expect(loadBody.note.ink.strokes[1]!.t).toBe('fill');

    // Delete saved drawing
    const delRes = await wallReq(app, HOUSE, `${WALL}/saved/delete`, { id: savedBody.drawing.id });
    expect(delRes.status).toBe(200);
    expect(((await delRes.json()) as { drawings: unknown[] }).drawings).toHaveLength(0);
  });

  test('saved drawings and extended strokes export and restore with byte-identical parity', () => {
    const db = freshDb();
    seedUsers(db);
    const at = new Date('2026-12-20T22:15:00.000Z');
    addStroke(db, { id: 'lineBrsh1', p: [[100, 100], [300, 200]], c: '#8338ec', w: 4, t: 'brush' }, at);
    addStroke(db, { id: 'lineFill2', p: [[500, 500]], c: '#06d6a0', w: 2, t: 'fill' }, at);
    const saved = saveDrawing(db, { title: 'Rainbow House' }, at);
    expect(listSavedDrawings(db)).toHaveLength(1);

    // Direct export/restore roundtrip
    const files = exportNote(db);
    expect(files.map((f) => f.path)).toEqual(['owlery/note.json', 'owlery/saved.json']);
    const db2 = freshDb();
    restoreNote(db2, files);
    expect(exportNote(db2)).toEqual(files);
    expect(listSavedDrawings(db2)[0]!.title).toBe('Rainbow House');
    expect(deleteSavedDrawing(db2, saved.id)).toBe(true);

    // Full Burrow restore-drill parity check
    const dir = join(tmp, rid('exp'));
    writeExport(db, dir);
    const restoredPath = join(tmp, `${rid('rest')}.sqlite`);
    drillRestore(dir, restoredPath);
    const restoredDb = openDb(restoredPath, allMigrations());
    expect(contentDifferences(db, restoredDb)).toEqual([]);
  });

  test('color math helpers and overlay sheets render cleanly in SSR', () => {
    const hsv = hexToHsv('#1d4f91');
    expect(hsvToHex(hsv.h, hsv.s, hsv.v)).toBe('#1d4f91');
    expect(penColorInfo('#e06b20').label).toBe('Tangerine');
    expect(penColorInfo('#123456').label).toBe('Custom Color');

    const colorHtml = renderToStaticMarkup(createElement(NoteColorSheet, { initial: 'blue', onPick: () => {}, onClose: () => {} }));
    expect(colorHtml).toContain('Color Picker');
    expect(colorHtml).toContain('Use color');
    expect(colorHtml).toContain('data-note-sv=""');
    expect(colorHtml).toContain('data-note-hue=""');

    const galleryHtml = renderToStaticMarkup(createElement(NoteGallerySheet, {
      drawings: [{ id: 'ndr_12345678', title: 'Winter Cabin', strokes: [], created_at: '2026-12-20T22:00:00.000Z', updated_at: '2026-12-20T22:00:00.000Z' }],
      activeId: 'ndr_12345678',
      loading: false,
      error: '',
      canSaveCurrent: true,
      onSaveCurrent: () => {},
      onLoad: () => {},
      onDelete: () => {},
      onClose: () => {},
    }));
    expect(galleryHtml).toContain('Saved Drawings');
    expect(galleryHtml).toContain('Winter Cabin');
    expect(galleryHtml).toContain('Reload');

    const saveHtml = renderToStaticMarkup(createElement(NoteSaveSheet, {
      initialTitle: 'Winter Cabin',
      canUpdateExisting: true,
      busy: false,
      error: '',
      onSave: () => {},
      onClose: () => {},
    }));
    expect(saveHtml).toContain('Save Drawing');
    expect(saveHtml).toContain('Update drawing');
    expect(saveHtml).toContain('Save as new');
    expect(saveHtml).toContain('Keyboard for drawing name');

    const replaceHtml = renderToStaticMarkup(createElement(NoteReplaceSheet, {
      targetTitle: 'Winter Cabin',
      busy: false,
      onCancel: () => {},
      onSaveFirst: () => {},
      onLoadAnyway: () => {},
    }));
    expect(replaceHtml).toContain('Replace board?');
    expect(replaceHtml).toContain('Save current first');
    expect(replaceHtml).toContain('Load anyway');
  });
});
