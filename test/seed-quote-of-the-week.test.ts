// A house can bring its own THIS WEEK material (family-verses.local.md next to
// the database), and a house that does is not handed the demo catechism.
import { afterEach, expect, test } from 'bun:test';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { verseOfTheWeek } from '../server/modules/scriptorium/index.ts';
import { parseSections, resolveMemoryFiles, seed } from '../server/seed.ts';

const ROOT = join(import.meta.dir, '..');
const EXAMPLE = join(ROOT, 'examples/quote-of-the-week.md');
const savedDb = process.env.BURROW_DB;
const dirs: string[] = [];

afterEach(() => {
  if (savedDb === undefined) delete process.env.BURROW_DB; else process.env.BURROW_DB = savedDb;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function house(): string {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-quotes-'));
  dirs.push(dir);
  process.env.BURROW_DB = join(dir, 'burrow.sqlite');
  return dir;
}

test('without local files the tracked demo verses and catechism are used', () => {
  house();
  const files = resolveMemoryFiles();
  expect(files.local).toBe(false);
  expect(files.verses).toBe(join(ROOT, 'data/family-verses.md'));
  expect(files.catechism).toBe(join(ROOT, 'data/family-catechism.md'));
});

test('family-verses.local.md next to the database replaces the verses and drops the catechism', () => {
  const dir = house();
  copyFileSync(EXAMPLE, join(dir, 'family-verses.local.md'));
  const files = resolveMemoryFiles();
  expect(files).toEqual({ verses: join(dir, 'family-verses.local.md'), catechism: null, local: true });

  const db = openDb(process.env.BURROW_DB!, allMigrations());
  try {
    const counts = seed(db);
    const quotes = parseSections(readExample());
    expect(counts.verses).toBe(quotes.length);
    expect(counts.catechism).toBe(0);
    const week = verseOfTheWeek(db, new Date('2026-12-14T12:00:00Z'));
    expect(week).not.toBeNull();
    expect(quotes.map((q) => q.heading)).toContain(week!.reference);
    const texts = db.query<{ text: string }, []>("SELECT text FROM notes WHERE kind = 'verse'").all().map((r) => r.text);
    expect(texts.some((t) => /\bLORD\b|\bGod\b/.test(t))).toBe(false);
  } finally {
    db.close();
  }
});

test('a local catechism comes only from the house own file', () => {
  const dir = house();
  copyFileSync(EXAMPLE, join(dir, 'family-verses.local.md'));
  writeFileSync(join(dir, 'family-catechism.local.md'), '**1. What is 7 × 8?**\n\n56\n\n**2. What is the capital of Ohio?**\n\nColumbus\n');
  expect(resolveMemoryFiles().catechism).toBe(join(dir, 'family-catechism.local.md'));
  const db = openDb(process.env.BURROW_DB!, allMigrations());
  try {
    expect(seed(db).catechism).toBe(2);
  } finally {
    db.close();
  }
});

test('the example quotes have one quote per author (the author is the note key)', () => {
  const quotes = parseSections(readExample());
  expect(quotes.length).toBeGreaterThanOrEqual(12);
  expect(new Set(quotes.map((q) => q.heading)).size).toBe(quotes.length);
});

function readExample(): string {
  return readFileSync(EXAMPLE, 'utf8');
}
