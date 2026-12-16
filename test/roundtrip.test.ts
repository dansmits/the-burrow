import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { allMigrations } from '../server/modules/index.ts';
import { seedUsers } from '../server/seed.ts';

// The seam is the `bun run roundtrip` command itself: an export folder in,
// the differing paths and an exit code out (#115).
const REPO = join(import.meta.dir, '..');
const roots: string[] = [];
const dbs: DB[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function temp(): string {
  const root = mkdtempSync(join(tmpdir(), 'burrow-roundtrip-'));
  roots.push(root);
  return root;
}

function seededExport(setup: (db: DB, dir: string) => void = () => {}): { db: DB; dir: string } {
  const root = temp();
  const db = openDb(join(root, 'seeded.sqlite'), allMigrations());
  dbs.push(db);
  seedUsers(db);

  const dir = join(root, 'export');
  setup(db, dir);
  writeExport(db, dir);
  return { db, dir };
}

function roundtrip(dir: string): { exitCode: number; out: string } {
  const run = Bun.spawnSync([process.execPath, join(REPO, 'server', 'roundtrip.ts'), dir], {
    cwd: REPO,
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 120_000,
  });
  return { exitCode: run.exitCode, out: run.stdout.toString() + run.stderr.toString() };
}

/** The lines naming a differing path. */
function differing(out: string): string[] {
  return out.split('\n').filter((line) => line.startsWith('✗'));
}

test('a file the restore cannot bring back is named, and the round trip fails', () => {
  const { dir } = seededExport();
  writeFileSync(join(dir, 'zzz-left-behind.txt'), 'no module owns this\n');

  const { exitCode, out } = roundtrip(dir);

  expect(exitCode).not.toBe(0);
  expect(out).toContain('zzz-left-behind.txt');
});

test('a seeded export comes back byte-identical, the manifest timestamp aside', () => {
  const { dir } = seededExport();

  const { exitCode, out } = roundtrip(dir);

  expect(differing(out)).toEqual([]);
  expect(out).toContain('ROUND TRIP PASSED');
  expect(exitCode).toBe(0);
});

test('the manifest lists the pictures in the same order after a restore', () => {
  // A look pack's two pictures, stored in the reverse of their slots' order.
  // The export reads them in media-id order; a restore must keep that order.
  const { dir } = seededExport((db, dir) => {
    const images: Record<string, string> = {};
    for (const [i, slot] of [[0, 'character.dock'], [1, 'background.wall']] as const) {
      // A PNG by its magic bytes; the tail makes each one its own sha256.
      const bytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`ZZZ RT picture ${i}`)]);
      const id = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
      db.query(`INSERT INTO media (id, kind, mime, ext, bytes, created_at) VALUES (?, 'image', 'image/png', 'png', ?, ?)`)
        .run(id, bytes.length, '2026-10-07T00:00:00.000Z');
      // Bytes a prior export already holds, which the export re-adopts:
      // nothing here writes into the app's own media folder.
      mkdirSync(join(dir, 'media'), { recursive: true });
      writeFileSync(join(dir, 'media', `${id}.png`), bytes);
      images[slot] = id;
    }
    db.query(`INSERT INTO map_look_packs (id, name, base, tokens, assistant, images, worn, installed_at) VALUES ('zzz-rt-pack', 'ZZZ RT Pack', 'base', '{}', '{}', ?, 0, ?)`)
      .run(JSON.stringify(images), '2026-10-07T00:00:00.000Z');
  });
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { media: string[] };
  expect(manifest.media.length).toBe(2);

  const { exitCode, out } = roundtrip(dir);

  expect(differing(out)).toEqual([]);
  expect(exitCode).toBe(0);
});
