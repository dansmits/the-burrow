import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createUser, setGrants } from '../../server/auth.ts';
import type { DB } from '../../server/db.ts';
import { classifyMedia } from '../../server/media.ts';
import { addStroke } from '../../server/modules/owlery/note.ts';
import { seedUsers, userId } from '../../server/seed.ts';

/**
 * A house with something in every starter module that exports: the seeded family,
 * one guest, and at least one row in every durable table, plus
 * media the export carries.
 */
export function populateEveryModule(db: DB, exportDir: string): void {
  seedUsers(db);

  populatePeople(db);
  const media = populateMedia(db, exportDir);
  populateNote(db);
  populateGrocery(db);
  populateMusic(db);
  populatePensieve(db);
  populateTasks(db);
  populateMap(db, media.picture);
  populateCalendarWall(db);
  populateLists(db);
  populateAlexa(db);
}

const AT = '2026-09-01T10:00:00.000Z';

const alex = () => userId('Alex');
const sam = () => userId('Sam');
const maya = () => userId('Maya');
const leo = () => userId('Leo');
const nora = () => userId('Nora');

/** Alexa lists' settings: synced, with a parent's pick for the Groceries. The links rebuild by name, so none are kept. */
function populateAlexa(db: DB): void {
  db.query('INSERT INTO alexa_settings (id, enabled, grocery_entity, updated_at) VALUES (1, 1, ?, ?)')
    .run('todo.fixture_account_grocery', AT);
}

/** Two of the family's lists: one from a phone with a checked thing, and an empty one made at the wall. */
function populateLists(db: DB): void {
  db.query('INSERT INTO lists_lists (id, name, norm_name, mark, created_by, created_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('lst_fixture_pack', 'Zz Fixture packing', 'zz fixture packing', '🧳', alex(), AT, AT);
  db.query('INSERT INTO lists_lists (id, name, norm_name, mark, created_by, created_at, used_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
    .run('lst_fixture_wall', 'Zz Fixture wall list', 'zz fixture wall list', '📝', AT, AT);
  const item = db.query('INSERT INTO lists_items (id, list_id, name, norm_name, done_at, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  item.run('lsi_fixture_one', 'lst_fixture_pack', 'Zz Fixture | swimsuits', 'zz fixture | swimsuits', null, nora(), AT);
  item.run('lsi_fixture_two', 'lst_fixture_pack', 'Zz Fixture sunscreen', 'zz fixture sunscreen', AT, null, AT);
}

function populateCalendarWall(db: DB): void {
  db.query("INSERT INTO calendar_wall_events (google_id, added_by, via, state) VALUES (?, ?, 'wall', 'saved')")
    .run(`b0${'7'.repeat(32)}`, nora());
}

function populatePensieve(db: DB): void {
  db.query('INSERT INTO pensieve_people (person_id, user_id, immich_name) VALUES (?, ?, ?)')
    .run('0e4d5f8a-1b2c-4d3e-8f90-a1b2c3d4e5f6', nora(), 'Zz Fixture | Nora');
}

function populateMusic(db: DB): void {
  const item = { id: 'spotify:album:1234567890123456789012', type: 'album', title: 'Zz Fixture Music Album', subtitle: 'Zz Fixture Artist', art: null };
  db.query('INSERT INTO music_hearts VALUES(?,?,?,?)').run(nora(), item.id, JSON.stringify(item), '2026-10-11T00:00:00.000Z');
  db.query('INSERT INTO music_home_speakers VALUES(?,?)').run(nora(), 'media_player.starter_kitchen');
}

function populatePeople(db: DB): void {
  const guest = createUser(db, {
    name: 'Zz Fixture Guest', username: 'zz.fixture.guest', role: 'guest', auth_kind: 'password',
    glyph: '🌻', blurb: 'A fixture guest.', sort: 50,
  });
  setGrants(db, guest.id, ['grocery']);
}

function addMedia(db: DB, exportDir: string, bytes: Uint8Array, uploadedBy: string): string {
  const type = classifyMedia(bytes);
  if (!type) throw new Error('fixture media must be a recognised picture or sound');
  const id = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  db.query(
    `INSERT INTO media (id, kind, mime, ext, bytes, original, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, type.kind, type.mime, type.ext, bytes.byteLength, `fixture.${type.ext}`, uploadedBy, AT);
  mkdirSync(join(exportDir, 'media'), { recursive: true });
  writeFileSync(join(exportDir, 'media', `${id}.${type.ext}`), bytes);
  return id;
}

function populateMedia(db: DB, exportDir: string): { picture: string } {
  const png = (tail: string) =>
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Buffer.from(tail)]);
  return {
    picture: addMedia(db, exportDir, png('every-module look pack picture'), alex()),
  };
}

function populateNote(db: DB): void {
  // The wall's note board (module id `owlery`): one finger-drawn line.
  addStroke(db, { id: 'zz-fixture-line', p: [[10, 10], [40, 60], [80, 20]], c: 'blue', w: 2 }, new Date(AT));
}

function populateGrocery(db: DB): void {
  const item = db.query(
    `INSERT INTO grocery_items (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  item.run('item_zz_fixture_a', 'Zz fixture item A', 'zz fixture item a', '2 zz fixture units', 'active', alex(), AT, null);
  item.run('item_zz_fixture_b', 'Zz fixture item B', 'zz fixture item b', null, 'done', sam(), AT, '2026-09-01T12:00:00.000Z');
  db.query('INSERT INTO grocery_item_requests (item_id, user_id, created_at) VALUES (?, ?, ?)')
    .run('item_zz_fixture_a', nora(), '2026-09-01T10:01:00.000Z');
}

function populateTasks(db: DB): void {
  const task = 'task_seed_bed';
  const event = db.query(`INSERT INTO tasks_events(task_id,user_id,day,part,kind,step_id,done,note,by_person,actor,at,version_seq)
    VALUES (?,?,?,'morning',?,NULL,?,?,?, ?,?,(SELECT seq FROM tasks_versions WHERE task_id='task_seed_bed' ORDER BY seq DESC LIMIT 1))`);
  event.run(task, nora(), '2026-10-24', 'mark', 1, null, nora(), `user:${nora()}`, '2026-10-24T12:00:00.000Z');
  event.run(task, nora(), '2026-10-24', 'send_back', 0, 'The blanket', alex(), `user:${alex()}`, '2026-10-24T12:01:00.000Z');
  event.run(task, nora(), '2026-10-24', 'mark', 1, null, nora(), `user:${nora()}`, '2026-10-24T12:02:00.000Z');
  db.query('INSERT INTO tasks_pardons(task_id,user_id,day,by_person,at) VALUES (?,?,?,?,?)').run(task, nora(), '2026-10-23', sam(), '2026-10-24T12:03:00.000Z');
  db.query('UPDATE tasks_tasks SET worth=7 WHERE id=?').run(task);
}

function populateMap(db: DB, picture: string): void {
  // The House module (id `map`): one House dashboard row; its look is left to the house-themes tests.
  db.query(
    `INSERT INTO map_house (entity_id, section, label, sort, updated_at) VALUES (?, ?, ?, ?, ?)`,
  ).run('light.zz_fixture_light', 'lights', 'Zz Fixture Light', 0, AT);
  // The family name a parent saved (Settings › Household).
  db.query('INSERT INTO map_family_name (id, surname, updated_at) VALUES (1, ?, ?)').run('Zz Fixture', AT);
  // A look pack carrying a picture, so the export has media to carry.
  db.query(
    `INSERT INTO map_look_packs (id, name, base, tokens, assistant, images, worn, installed_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  ).run('zz-fixture-pack', 'Zz Fixture Pack', 'base', '{}', '{}', JSON.stringify({ 'background.wall': picture }), AT);
}
