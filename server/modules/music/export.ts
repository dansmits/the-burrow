import type { DB } from '../../db.ts';
import type { ExportFile, RestorePeople } from '../../module.ts';
import { completeFolder, exactKeys, fileText, folderEntries, jsonRows, validIso } from '../../lib/restore.ts';
import { musicItem, roomId } from './store.ts';
import { exportAmazon, restoreAmazon } from './amazon.ts';

export function exportMusic(db: DB): ExportFile[] {
  // guests: export/restore/migration: durable choices name their person by username.
  const hearts = db.query<{ user: string; item: string; at: string }, []>('SELECT u.username AS user,h.item,h.at FROM music_hearts h JOIN users u ON u.id=h.user_id ORDER BY u.username,h.spotify_id').all()
    .map(row => ({ user: row.user, item: JSON.parse(row.item), at: row.at }));
  // guests: export/restore/migration: durable choices name their person by username.
  const homes = db.query<{ user: string; room: string }, []>('SELECT u.username AS user,h.room FROM music_home_speakers h JOIN users u ON u.id=h.user_id ORDER BY u.username').all();
  // Amazon Music (amazon.ts): whether it is on and the parent's picks, only once a parent has set it.
  const amazon = exportAmazon(db);
  if (!hearts.length && !homes.length && !amazon) return []; // Exports predating Music remain byte-identical.
  return [
    ...(amazon ? [{ path: 'music/amazon.json', content: JSON.stringify(amazon, null, 2) + '\n' }] : []),
    { path: 'music/hearts.json', content: JSON.stringify(hearts, null, 2) + '\n' }, { path: 'music/home-speakers.json', content: JSON.stringify(homes, null, 2) + '\n' },
  ];
}
export function restoreMusic(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  if (!files.length) return;
  // An export from before Amazon Music has no amazon.json.
  completeFolder('music', folderEntries(files, 'music'), ['hearts.json', 'home-speakers.json'], ['amazon.json', 'hearts.json', 'home-speakers.json']);
  const person = (username: unknown) => {
    const id = people.byUsername(username); const row = people.list.find(p => p.id === id);
    if (!row) throw new Error('music export names an unknown person');
    // A later role change must not make historical durable choices unrestorable.
    // Music's live role checks still refuse every guest read and write.
    return row.id;
  };
  const restoreRows = (path: string, write: (row: Record<string, unknown>) => void) => {
    for (const [index, row] of jsonRows(fileText(files, path), path).entries()) {
      try { write(row); }
      catch (error) { throw new Error(`${path} row ${index}: ${error instanceof Error ? error.message : 'could not be restored'}`); }
    }
  };
  const amazon = fileText(files, 'music/amazon.json');
  db.transaction(() => {
    if (amazon !== undefined) {
      let parsed: unknown;
      try { parsed = JSON.parse(amazon); } catch { throw new Error('music/amazon.json is malformed'); }
      restoreAmazon(db, parsed);
    }
    restoreRows('music/hearts.json', row => {
      if (!exactKeys(row, ['user', 'item', 'at']) || !validIso(row.at)) throw new Error('music/hearts.json is malformed');
      const item = musicItem(row.item);
      db.query('INSERT INTO music_hearts VALUES(?,?,?,?)').run(person(row.user), item.id, JSON.stringify(item), row.at as string);
    });
    restoreRows('music/home-speakers.json', row => {
      if (!exactKeys(row, ['user', 'room'])) throw new Error('music/home-speakers.json is malformed');
      db.query('INSERT INTO music_home_speakers VALUES(?,?)').run(person(row.user), roomId(row.room));
    });
  }).immediate();
}
