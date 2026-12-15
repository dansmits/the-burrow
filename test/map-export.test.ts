/**
 * The Marauder's Map was retired (map/015_retire_map.sql): its floor plan,
 * placed devices, spells and dog sightings have no screen left. The House
 * module keeps the id `map` and exports only the look and the House rows; an
 * export from before the retirement still restores, its Map files skipped.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { openDb, type DB } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { RETIRED_MAP_EXPORT_PATHS } from '../server/modules/map/index.ts';
import { countOf, restore } from '../server/restore-drill.ts';
import { seedUsers } from '../server/seed.ts';

let tmp: string;

function freshDb(): DB {
  return openDb(join(tmp, `${rid('map-export')}.sqlite`), allMigrations());
}

const tableNames = (db: DB | Database) =>
  (db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name);

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-map-export-test-'));
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('the retired Map', () => {
  test('a fresh house has no Map tables, and its export carries no Map files', () => {
    const db = freshDb();
    seedUsers(db);
    for (const table of ['map_entities', 'map_spells', 'map_dog_sightings', 'map_oath']) {
      expect(tableNames(db)).not.toContain(table);
    }
    expect(tableNames(db)).toEqual(expect.arrayContaining(['map_look', 'map_house']));
    const exportDir = join(tmp, rid('map-export-dir'));
    writeExport(db, exportDir);
    for (const path of RETIRED_MAP_EXPORT_PATHS) expect(existsSync(join(exportDir, path))).toBe(false);
    db.close();
  });

  test('a house that had a Map loses its tables in the retirement migration, and keeps its look and House rows', () => {
    const path = join(tmp, `${rid('map-upgrade')}.sqlite`);
    // A database as it stood before the retirement: the Map's tables with rows in them.
    const before = openDb(path, allMigrations().filter((m) => m.name !== 'map/015_retire_map.sql'));
    before.exec(`CREATE TABLE map_entities (entity_id TEXT PRIMARY KEY, kind TEXT NOT NULL, display_name TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE map_spells (id INTEGER PRIMARY KEY, entity_id TEXT NOT NULL UNIQUE);
CREATE TABLE map_dog_sightings (room TEXT PRIMARY KEY, at TEXT);
INSERT INTO map_entities VALUES ('light.kitchen', 'light', 'Kitchen', '2026-07-30T15:00:00.000Z');
INSERT INTO map_spells (entity_id) VALUES ('scene.movie_time');
INSERT INTO map_dog_sightings VALUES ('kitchen', '2026-08-03T18:30:00.000Z');
INSERT INTO map_house (entity_id, section, label, sort, updated_at) VALUES ('camera.front', 'camera', 'Front door', 0, '2026-12-14T00:00:00.000Z');`);
    before.close();
    const after = openDb(path, allMigrations());
    for (const table of ['map_entities', 'map_spells', 'map_dog_sightings']) expect(tableNames(after)).not.toContain(table);
    expect(after.query('SELECT entity_id, label FROM map_house').all()).toEqual([{ entity_id: 'camera.front', label: 'Front door' }]);
    after.close();
  });

  test('an export written before the retirement still restores, its Map files left unread', () => {
    const db = freshDb();
    seedUsers(db);
    const exportDir = join(tmp, rid('map-legacy-export'));
    writeExport(db, exportDir);
    mkdirSync(join(exportDir, 'map'), { recursive: true });
    writeFileSync(join(exportDir, 'map', 'entities.json'), JSON.stringify({ coordinate_system: 'house-plan-1067-v3', entities: [{
      entity_id: 'light.kitchen_table', room: 'kitchen', floor: 1, x: 18.25, y: 24.75, kind: 'light', display_name: 'Kitchen Table',
      hidden: 0, placed_by: null, updated_at: '2026-07-30T15:00:00.000Z', hero: 1, room_x: null, room_y: null, named_by: null, drive_by: 'adults',
    }] }));
    writeFileSync(join(exportDir, 'map', 'layout.json'), JSON.stringify({ coordinate_system: 'house-plan-1067-v3' }));
    writeFileSync(join(exportDir, 'map', 'spells.json'), JSON.stringify([{ id: 1, entity_id: 'scene.kitchen_bright', display_name: 'Kitchen Bright', glyph: '✦', sort: 0, cast_by: 'all', zone: null }]));
    writeFileSync(join(exportDir, 'map', 'dog-sightings.json'), JSON.stringify([{ room: 'kitchen', at: '2026-08-03T18:30:00.000Z' }]));

    const target = join(tmp, `${rid('map-restored')}.sqlite`);
    expect(restore(exportDir, target)).toEqual(countOf(db));
    const restored = new Database(target);
    for (const table of ['map_entities', 'map_spells', 'map_dog_sightings']) expect(tableNames(restored)).not.toContain(table);
    restored.close();
    db.close();
  });
});
