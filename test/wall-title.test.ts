// The kitchen wall's header word comes from the house (branding.wallTitle), at
// most twelve characters, and says THE BURROW when a house sets none.
import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WallHeader, titleScale, wallTitleText } from '../client/src/wall/home/WallHeader.tsx';
import { cleanWallTitle, readBranding, wallTitleMax } from '../server/seed.ts';

const now = new Date('2026-11-21T20:34:10Z');
const saved = { config: process.env.BURROW_FAMILY_CONFIG, title: process.env.BURROW_WALL_TITLE };
const dirs: string[] = [];
afterEach(() => {
  for (const [key, value] of [['BURROW_FAMILY_CONFIG', saved.config], ['BURROW_WALL_TITLE', saved.title]] as const)
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function family(extra: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-wall-title-'));
  dirs.push(dir);
  const path = join(dir, 'family.json');
  writeFileSync(path, JSON.stringify({ houseName: 'The Smits House', dailyTitle: 'The Daily Smits', coinName: 'Dollar Bucks',
    members: [{ name: 'Dan', username: 'dan', role: 'admin', glyph: 'D' }], ...extra }));
  return path;
}

test('the header says the house title in capitals, and THE BURROW without one', () => {
  expect(renderToStaticMarkup(createElement(WallHeader, { now, lost: null, title: 'The Smits' }))).toContain('THE SMITS');
  const plain = renderToStaticMarkup(createElement(WallHeader, { now, lost: null }));
  expect(plain).toContain('THE BURROW');
  expect(renderToStaticMarkup(createElement(WallHeader, { now, lost: null, title: '   ' }))).toContain('THE BURROW');
});

test('readBranding carries wallTitle from the family file, the environment, or the default', () => {
  process.env.BURROW_FAMILY_CONFIG = family({ wallTitle: 'The Smits' });
  delete process.env.BURROW_WALL_TITLE;
  expect(readBranding().wallTitle).toBe('The Smits');
  process.env.BURROW_WALL_TITLE = 'Smits Wall';
  expect(readBranding().wallTitle).toBe('Smits Wall');
  delete process.env.BURROW_WALL_TITLE;
  process.env.BURROW_FAMILY_CONFIG = family({});
  expect(readBranding().wallTitle).toBe('The Burrow');
});

test('a title too long for the header row is refused, never squeezed in', () => {
  expect(wallTitleMax()).toBe(12);
  expect(cleanWallTitle('The Smits')).toBe('The Smits');
  expect(cleanWallTitle('  The   Smits ')).toBe('The Smits');
  expect(cleanWallTitle('The Smits House')).toBeNull();
  expect(cleanWallTitle('')).toBeNull();
  expect(cleanWallTitle(42)).toBeNull();
  process.env.BURROW_FAMILY_CONFIG = family({ wallTitle: 'The Smits Family House' });
  expect(readBranding().wallTitle).toBe('The Burrow');
});

test('a title wider than THE BURROW is scaled to its width; a narrower one keeps its size', () => {
  // A stand-in face: every letter 10 wide, a space 5 (only the ratio matters).
  const width = (t: string) => Array.from(t).reduce((sum, ch) => sum + (ch === ' ' ? 5 : 10), 0);
  expect(wallTitleText(' The Smits ')).toBe('THE SMITS');
  expect(wallTitleText(undefined)).toBe('THE BURROW');
  expect(titleScale(width, 'THE SMITS')).toBe(1);
  expect(titleScale(width, 'THE BURROW')).toBe(1);
  const wide = titleScale(width, 'MMMMMMMMMMMM');
  expect(wide).toBeLessThan(1);
  expect(width('MMMMMMMMMMMM') * wide).toBeCloseTo(width('THE BURROW'));
  expect(titleScale(() => 0, 'X')).toBe(1);
});
