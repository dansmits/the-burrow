/**
 * Wall settings → Tap sounds (approved mockup var/mockup-tap-sounds.html):
 * the house's choice on the server, its trip to the wall on the Map's panel
 * block, and how the wall turns it into the sound for one press.
 */
import { describe, expect, test } from 'bun:test';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { sha256 } from '../server/lib/ids.ts';
import { DEFAULT_TAP_SOUNDS, exportSounds, readSounds, restoreSounds, SOUNDS_EXPORT_PATH } from '../server/modules/map/sounds.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { wallVoice, type TapSettings } from '../client/src/wall/sound.ts';
import { matchWords, SOUND_NAMES } from '../client/src/screens/wall-settings/TapSoundsSection.tsx';
import { WALL_SETTINGS_SECTIONS } from '../client/src/screens/wall-settings/sections.ts';

function cookieFor(app: ReturnType<typeof createApp>, name: string): string {
  const raw = `sounds_${name.toLowerCase()}_${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), userId(name), at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'sounds-test');
  return `${COOKIE}=${raw}`;
}

const ask = (app: ReturnType<typeof createApp>, path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) => {
  const headers: Record<string, string> = { origin: 'http://burrow.local', host: 'burrow.local' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  return app.fetch(new Request(`http://burrow.local${path}`, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }), '127.0.0.1');
};

function house() {
  const app = createApp(':memory:');
  seedUsers(app.db);
  return { app, parent: cookieFor(app, 'Alex'), child: cookieFor(app, 'Maya') };
}

describe('the house keeps its tap sounds', () => {
  test('a house that never chose sounds as the wall always has', async () => {
    const { app, parent } = house();
    expect(await (await ask(app, '/api/m/map/sounds', { cookie: parent })).json()).toEqual(DEFAULT_TAP_SOUNDS);
    expect(DEFAULT_TAP_SOUNDS).toEqual({ on: true, voice: 'look', quiet_at_night: false });
    expect(exportSounds(app.db)).toEqual([]);
  });

  test('a parent changes one thing at a time and the rest is kept; each change is audited', async () => {
    const { app, parent } = house();
    const put = (body: unknown) => ask(app, '/api/m/map/sounds', { method: 'PUT', cookie: parent, body });
    expect(await (await put({ voice: 'chime' })).json()).toEqual({ on: true, voice: 'chime', quiet_at_night: false });
    expect(await (await put({ quiet_at_night: true })).json()).toEqual({ on: true, voice: 'chime', quiet_at_night: true });
    expect(await (await put({ on: false })).json()).toEqual({ on: false, voice: 'chime', quiet_at_night: true });
    expect(readSounds(app.db)).toEqual({ on: false, voice: 'chime', quiet_at_night: true });
    const audits = app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'map.sounds'").get();
    expect(audits?.n).toBe(3);
  });

  test('nonsense is refused and changes nothing', async () => {
    const { app, parent } = house();
    for (const body of [{ voice: 'trumpet' }, { on: 'yes' }, { quiet_at_night: 1 }, { volume: 3 }, {}, ['on']]) {
      expect((await ask(app, '/api/m/map/sounds', { method: 'PUT', cookie: parent, body })).status).toBe(400);
    }
    expect(readSounds(app.db)).toEqual(DEFAULT_TAP_SOUNDS);
  });

  test('only a parent may change them', async () => {
    const { app, child } = house();
    const answer = await ask(app, '/api/m/map/sounds', { method: 'PUT', cookie: child, body: { on: false } });
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(readSounds(app.db)).toEqual(DEFAULT_TAP_SOUNDS);
  });

  test('the wall reads the choice on the Map\'s panel block', async () => {
    const { app, parent } = house();
    await ask(app, '/api/m/map/sounds', { method: 'PUT', cookie: parent, body: { voice: 'yard' } });
    const panel = await (await ask(app, '/api/panel')).json() as { blocks: { map?: { tap_sounds?: TapSettings } } };
    expect(panel.blocks.map?.tap_sounds).toEqual({ on: true, voice: 'yard', quiet_at_night: false });
  });

  test('the choice goes out in the export and comes back the same', async () => {
    const { app, parent } = house();
    await ask(app, '/api/m/map/sounds', { method: 'PUT', cookie: parent, body: { voice: 'hud', quiet_at_night: true } });
    const files = exportSounds(app.db);
    expect(files.map((file) => file.path)).toEqual([SOUNDS_EXPORT_PATH]);
    const other = house();
    restoreSounds(other.app.db, files);
    expect(readSounds(other.app.db)).toEqual({ on: true, voice: 'hud', quiet_at_night: true });
    expect(exportSounds(other.app.db)).toEqual(files);
    expect(() => restoreSounds(other.app.db, [{ path: SOUNDS_EXPORT_PATH, content: '{"on":true,"voice":"trumpet","quiet_at_night":false,"updated_at":"2026-12-15T10:00:00.000Z"}' }])).toThrow();
  });
});

describe('the wall turns the choice into one press\'s sound', () => {
  const set = (more: Partial<TapSettings> = {}): TapSettings => ({ on: true, voice: 'look', quiet_at_night: false, ...more });

  test('no choice yet, or Match the look: the look\'s own sound', () => {
    expect(wallVoice('fairytale', null, undefined, false)).toBe('chime');
    expect(wallVoice('workshop', null, set(), true)).toBe('hud');
    expect(wallVoice('base', null, set(), false)).toBe('click');
  });

  test('one pinned sound for every look', () => {
    expect(wallVoice('base', null, set({ voice: 'chime' }), false)).toBe('chime');
    expect(wallVoice('workshop', null, set({ voice: 'yard' }), false)).toBe('yard');
  });

  test('off is off, and quiet at night is quiet only at night', () => {
    expect(wallVoice('fairytale', null, set({ on: false }), false)).toBe('off');
    expect(wallVoice('fairytale', null, set({ quiet_at_night: true }), true)).toBe('off');
    expect(wallVoice('fairytale', null, set({ quiet_at_night: true }), false)).toBe('chime');
    expect(wallVoice('fairytale', null, set(), true)).toBe('chime');
  });

  test('a wall silenced on its own stays silent whatever the house chose', () => {
    expect(wallVoice('base', 'off', set({ voice: 'chime' }), false)).toBe('off');
  });
});

describe('Wall settings → Tap sounds', () => {
  test('it sits under "The wall itself", right after Theme', () => {
    const itself = WALL_SETTINGS_SECTIONS.filter((section) => section.group === 'itself').map((section) => section.id);
    expect(itself.indexOf('sounds')).toBe(itself.indexOf('theme') + 1);
    expect(WALL_SETTINGS_SECTIONS.find((section) => section.id === 'sounds')).toMatchObject({ label: 'Tap sounds', hint: 'A sound when a wall button is pressed', ready: true });
  });

  test('Match the look says what it sounds like in today\'s look', () => {
    expect(matchWords('base')).toBe('Now: Click, for Everyday');
    expect(matchWords('fairytale')).toBe('Now: Bell, for Briar Rose');
    expect(matchWords('workshop')).toBe('Now: Chirp, for Workshop');
    expect(matchWords(undefined)).toBe('Now: Click, for Everyday');
    expect(Object.values(SOUND_NAMES).map((sound) => sound.name)).toEqual(['Click', 'Chirp', 'Pop', 'Bell']);
  });
});
