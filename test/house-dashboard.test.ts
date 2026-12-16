/**
 * THE HOUSE dashboard (server/modules/map/house.ts; the wall's view in
 * client/src/wall/views/WallHouse.tsx): which Home Assistant entities a parent
 * puts on the wall, what each does, and that the wall can command only those,
 * only what their role allows, only from the wall's own addresses, audited.
 * No real house is reached: every Home Assistant answer here is a fixture.
 */
import { describe, expect, test } from 'bun:test';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { sha256 } from '../server/lib/ids.ts';
import { HomeAssistantClient, type HAClientOptions, type HAState } from '../server/ha.ts';
import {
  exportHouse,
  houseCall,
  houseCandidates,
  houseItem,
  houseLabel,
  houseRole,
  houseRows,
  putHouseRow,
  restoreHouse,
  suggestSection,
  type HouseRow,
} from '../server/modules/map/house.ts';
import { configureMapHomeAssistant } from '../server/modules/map/index.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { andWords, cameraKin, houseChips, housePages, stateWords, type HouseItem } from '../client/src/wall/house/house-api.ts';

const at = '2026-12-14T12:00:00.000Z';
const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}): HAState => ({ entity_id, state: value, attributes });

const STATES: HAState[] = [
  state('camera.front_yard_fluent', 'idle', { friendly_name: 'Front Yard Fluent' }),
  state('camera.elite_pro_floodlight_poe_fluent_2', 'idle', { friendly_name: 'Backyard Fluent' }),
  state('light.elite_pro_floodlight_poe_floodlight_2', 'off', { friendly_name: 'Backyard Floodlight' }),
  state('light.elite_pro_floodlight_poe_status_led', 'on', { friendly_name: 'Status LED' }),
  state('siren.elite_pro_floodlight_poe_siren_2', 'off', { friendly_name: 'Backyard Siren' }),
  state('climate.downstairs', 'heat', { friendly_name: 'Downstairs', current_temperature: 69, temperature: 69, hvac_modes: ['off', 'heat', 'cool'], min_temp: 50, max_temp: 90, target_temp_step: 1, temperature_unit: '°F', hvac_action: 'idle' }),
  state('switch.foyer', 'on', { friendly_name: 'Foyer' }),
  state('switch.doorbell_record_audio', 'on', { friendly_name: 'Doorbell Record audio' }),
  state('cover.garage_garage_opener_door', 'closed', { friendly_name: 'Garage Door', device_class: 'garage' }),
  state('lock.garage_garage_opener_lock_remotes', 'unlocked', { friendly_name: 'Garage remotes' }),
  state('binary_sensor.garage_contact_sensor_intrusion', 'on', { friendly_name: 'Garage contact sensor Intrusion', device_class: 'door' }),
  state('binary_sensor.smoke_alarm_2_alarm_status', 'off', { friendly_name: 'Smoke alarm 2 Alarm status', device_class: 'smoke' }),
  state('switch.opensprinkler_backyard_1_station_enabled', 'on', { friendly_name: 'Backyard 1 station enabled', device_class: 'station' }),
  state('binary_sensor.opensprinkler_backyard_1_station_running', 'off', {}),
  state('switch.opensprinkler_master_valve_station_enabled', 'on', { device_class: 'station' }),
  state('sensor.opensprinkler_water_level', '30', { unit_of_measurement: '%', friendly_name: 'Water level' }),
  state('lock.jarvis_lock', 'locked', { friendly_name: 'Jarvis Lock' }),
  state('cover.jarvis_charge_port_door', 'closed', { friendly_name: 'Jarvis Charge port door' }),
  state('sensor.jarvis_battery_range', '245.7', { unit_of_measurement: 'mi', friendly_name: 'Jarvis Battery range' }),
  state('switch.jarvis_sentry_mode', 'off', { friendly_name: 'Jarvis Sentry mode' }),
  state('person.alex_wrens', 'home', { friendly_name: 'Alex Wrens' }),
  state('input_boolean.away_mode', 'off', { friendly_name: 'Away mode' }),
  state('scene.goodnight', 'scening', { friendly_name: 'Goodnight' }),
  state('weather.forecast_home', 'cloudy', {}),
];

const byId = (id: string) => STATES.find((s) => s.entity_id === id);
const row = (entity_id: string, section: HouseRow['section'], label = entity_id): HouseRow => ({ entity_id, section, label, sort: 1, updated_at: at });
const itemOf = (entity_id: string, section: HouseRow['section']) => houseItem(row(entity_id, section), byId(entity_id), byId)!;

describe('what Home Assistant suggests for the wall', () => {
  test('each kind lands in its section; status lights, camera settings and the master valve stay off', () => {
    const suggested = Object.fromEntries(houseCandidates(STATES).map((c) => [c.entity_id, c.suggested]));
    expect(suggested['camera.front_yard_fluent']).toBe('camera');
    expect(suggested['light.elite_pro_floodlight_poe_floodlight_2']).toBe('outside');
    expect(suggested['light.elite_pro_floodlight_poe_status_led']).toBeNull();
    expect(suggested['siren.elite_pro_floodlight_poe_siren_2']).toBe('camera');
    expect(suggested['climate.downstairs']).toBe('climate');
    expect(suggested['switch.foyer']).toBe('lights');
    expect(suggested['switch.doorbell_record_audio']).toBeNull();
    expect(suggested['cover.garage_garage_opener_door']).toBe('doors');
    expect(suggested['binary_sensor.garage_contact_sensor_intrusion']).toBe('doors');
    expect(suggested['binary_sensor.smoke_alarm_2_alarm_status']).toBe('safety');
    expect(suggested['switch.opensprinkler_backyard_1_station_enabled']).toBe('yard');
    expect(suggested['switch.opensprinkler_master_valve_station_enabled']).toBeNull();
    expect(suggested['lock.jarvis_lock']).toBe('car');
    expect(suggested['sensor.jarvis_battery_range']).toBe('car');
    expect(suggested['cover.jarvis_charge_port_door']).toBeNull();
    expect(suggested['person.alex_wrens']).toBe('home');
    expect(suggested['input_boolean.away_mode']).toBe('home');
    expect(suggested['scene.goodnight']).toBe('scenes');
    // A domain the wall cannot show is no candidate at all.
    expect(suggested['weather.forecast_home']).toBeUndefined();
  });

  test('names lose the integrations\' noise', () => {
    expect(houseLabel(byId('camera.front_yard_fluent')!)).toBe('Front Yard');
    expect(houseLabel(byId('binary_sensor.garage_contact_sensor_intrusion')!)).toBe('Garage');
    expect(houseLabel(byId('switch.opensprinkler_backyard_1_station_enabled')!)).toBe('Backyard 1');
  });

  test('a car is told by its charge port or its range, not by its name', () => {
    expect(suggestSection(byId('switch.jarvis_sentry_mode')!, ['jarvis_'])).toBe('car');
    expect(suggestSection(byId('switch.jarvis_sentry_mode')!, [])).toBe('lights');
  });
});

describe('what each row is and does', () => {
  test('roles follow the domain and the section', () => {
    expect(houseRole('climate.downstairs', 'climate')).toBe('thermostat');
    expect(houseRole('climate.jarvis_climate', 'car')).toBe('toggle');
    expect(houseRole('binary_sensor.x', 'doors')).toBe('contact');
    expect(houseRole('binary_sensor.x', 'safety')).toBe('alarm');
    expect(houseRole('switch.opensprinkler_backyard_1_station_enabled', 'yard', byId('switch.opensprinkler_backyard_1_station_enabled'))).toBe('sprinkler');
    expect(houseRole('weather.forecast_home', 'home')).toBeNull();
  });

  test('a reading carries its unit; a sprinkler is watering only while its station runs', () => {
    expect(itemOf('sensor.jarvis_battery_range', 'car').reading).toBe('245.7 mi');
    expect(itemOf('sensor.opensprinkler_water_level', 'yard').reading).toBe('30%');
    expect(itemOf('switch.opensprinkler_backyard_1_station_enabled', 'yard').on).toBe(false);
  });

  test('a thermostat steps only inside its own range and only to its own modes', () => {
    const t = itemOf('climate.downstairs', 'climate');
    expect(houseCall(t, 'temperature', 70)).toMatchObject({ kind: 'service', service: 'set_temperature', data: { temperature: 70 } });
    expect(houseCall(t, 'temperature', 95).kind).toBe('refused');
    expect(houseCall(t, 'mode', 'cool')).toMatchObject({ kind: 'service', service: 'set_hvac_mode', data: { hvac_mode: 'cool' } });
    expect(houseCall(t, 'mode', 'heat_cool').kind).toBe('refused');
  });

  test('cameras, door sensors, alarms and people take no command; a sprinkler runs ten minutes', () => {
    for (const [id, section, action] of [
      ['camera.front_yard_fluent', 'camera', 'on'],
      ['binary_sensor.garage_contact_sensor_intrusion', 'doors', 'off'],
      ['binary_sensor.smoke_alarm_2_alarm_status', 'safety', 'off'],
      ['person.alex_wrens', 'home', 'on'],
      ['switch.foyer', 'lights', 'unlock'],
    ] as const) expect(houseCall(itemOf(id, section), action, undefined).kind).toBe('refused');
    expect(houseCall(itemOf('switch.opensprinkler_backyard_1_station_enabled', 'yard'), 'run', undefined)).toEqual({ kind: 'sprinkler', seconds: 600 });
    expect(houseCall(itemOf('cover.garage_garage_opener_door', 'doors'), 'open', undefined)).toMatchObject({ domain: 'cover', service: 'open_cover' });
  });
});

describe('the wall\'s view (client/src/wall/house/house-api.ts)', () => {
  const items = (): HouseItem[] => ([
    ['camera.elite_pro_floodlight_poe_fluent_2', 'camera'],
    ['light.elite_pro_floodlight_poe_floodlight_2', 'outside'],
    ['siren.elite_pro_floodlight_poe_siren_2', 'camera'],
    ['binary_sensor.garage_contact_sensor_intrusion', 'doors'],
    ['binary_sensor.smoke_alarm_2_alarm_status', 'safety'],
    ['person.alex_wrens', 'home'],
    ['switch.foyer', 'lights'],
  ] as const).map(([id, section]) => ({ ...itemOf(id, section), label: houseLabel(byId(id)!) }) as HouseItem);

  test('the strip says what is open first, then the alarms and who is home', () => {
    expect(houseChips(items()).map((chip) => `${chip.words} ${chip.strong}${chip.warn ? '!' : ''}`)).toEqual(['Garage open!', 'Alarms all clear', 'Alex home']);
    expect(andWords(['Alex', 'Sam', 'Maya'])).toBe('Alex, Sam & Maya');
  });

  test('a camera\'s own floodlight and siren are found by its device name', () => {
    const list = items();
    expect(cameraKin('camera.elite_pro_floodlight_poe_fluent_2', list, 'toggle').map((item) => item.id)).toEqual(['light.elite_pro_floodlight_poe_floodlight_2']);
    expect(cameraKin('camera.elite_pro_floodlight_poe_fluent_2', list, 'siren').map((item) => item.id)).toEqual(['siren.elite_pro_floodlight_poe_siren_2']);
    expect(cameraKin('camera.front_yard_fluent', list, 'siren')).toEqual([]);
  });

  test('a page shows only while something is in it; state words are the family\'s', () => {
    expect(housePages(items())).toEqual(['lights', 'doors']);
    expect(stateWords(itemOf('lock.garage_garage_opener_lock_remotes', 'doors'))).toBe('Unlocked');
    expect(stateWords({ ...itemOf('switch.foyer', 'lights'), state: 'unavailable' })).toBe('Not answering');
  });
});

class RefusingWebSocket {
  constructor() {
    throw new Error('fixture websocket is intentionally unavailable');
  }
}

function fixtureHouse() {
  const posts: { path: string; body: unknown }[] = [];
  const fetchFixture = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? 'GET';
    if (method === 'GET' && url.pathname === '/api/states') return Response.json(STATES);
    if (method === 'POST') {
      posts.push({ path: url.pathname, body: JSON.parse(String(init?.body)) });
      return Response.json([]);
    }
    if (method === 'GET' && url.pathname.startsWith('/api/states/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/states/'.length));
      return Response.json(byId(id) ?? state(id, 'unknown'));
    }
    if (method === 'GET' && url.pathname.startsWith('/api/camera_proxy/')) return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  const inert: Pick<HAClientOptions, 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'> = {
    setTimeout: () => 1, clearTimeout: () => undefined, setInterval: () => 2, clearInterval: () => undefined,
  };
  const client = new HomeAssistantClient('http://ha.fixture.invalid', 'fixture-token-not-a-secret', {
    fetch: fetchFixture, WebSocket: RefusingWebSocket as unknown as typeof WebSocket, now: () => 0, ...inert,
  });
  return { client, posts };
}

function cookieFor(app: ReturnType<typeof createApp>, name: string): string {
  const raw = `house_${name.toLowerCase()}_${crypto.randomUUID().replaceAll('-', '')}`;
  const now = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), userId(name), now.toISOString(), new Date(now.getTime() + 60_000).toISOString(), 'house-test');
  return `${COOKIE}=${raw}`;
}

const ask = (app: ReturnType<typeof createApp>, path: string, init: { method?: string; body?: unknown; cookie?: string; ip?: string } = {}) => {
  const headers: Record<string, string> = { origin: 'http://burrow.local', host: 'burrow.local' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  return app.fetch(new Request(`http://burrow.local${path}`, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }), init.ip);
};

describe('the routes', () => {
  test('a parent picks rows; the wall reads them live, commands only them, and every command is audited', async () => {
    const app = createApp(':memory:');
    seedUsers(app.db);
    const house = fixtureHouse();
    await house.client.start();
    configureMapHomeAssistant(house.client);
    const was = process.env.BURROW_WALL_NETS;
    delete process.env.BURROW_WALL_NETS;
    try {
      const parent = cookieFor(app, 'Alex');
      const picked = await ask(app, '/api/m/map/house/items/switch.foyer', { method: 'PUT', cookie: parent, body: { section: 'lights', label: 'Foyer' } });
      expect(picked.status).toBe(200);
      putHouseRow(app.db, 'camera.front_yard_fluent', 'camera', 'Front yard');
      putHouseRow(app.db, 'binary_sensor.garage_contact_sensor_intrusion', 'doors', 'Garage side door');

      const read = await (await ask(app, '/api/panel/m/map/house')).json() as { items: HouseItem[] };
      expect(read.items.map((item) => [item.id, item.on])).toEqual([
        ['camera.front_yard_fluent', null],
        ['switch.foyer', true],
        ['binary_sensor.garage_contact_sensor_intrusion', true],
      ]);

      const still = await ask(app, '/api/panel/m/map/house/camera/camera.front_yard_fluent');
      expect(still.status).toBe(200);
      expect(still.headers.get('content-type')).toBe('image/jpeg');
      expect((await ask(app, '/api/panel/m/map/house/camera/camera.elite_pro_floodlight_poe_fluent_2')).status).toBe(404);

      house.posts.length = 0;
      const off = await ask(app, '/api/panel/m/map/house/act', { method: 'POST', body: { entity_id: 'switch.foyer', action: 'off' } });
      expect(off.status).toBe(200);
      expect(house.posts).toEqual([{ path: '/api/services/switch/turn_off', body: { entity_id: 'switch.foyer' } }]);

      // Not on the wall, not a command its role takes, or not from the wall's addresses: the house hears nothing.
      expect((await ask(app, '/api/panel/m/map/house/act', { method: 'POST', body: { entity_id: 'switch.doorbell_record_audio', action: 'off' } })).status).toBe(404);
      expect((await ask(app, '/api/panel/m/map/house/act', { method: 'POST', body: { entity_id: 'binary_sensor.garage_contact_sensor_intrusion', action: 'off' } })).status).toBe(400);
      expect((await ask(app, '/api/panel/m/map/house/act', { method: 'POST', ip: '203.0.113.9', body: { entity_id: 'switch.foyer', action: 'on' } })).status).toBe(404);
      expect((await ask(app, '/api/panel/m/map/house', { ip: '203.0.113.9' })).status).toBe(404);
      expect(house.posts).toHaveLength(1);

      const audits = app.db.query<{ action: string; target: string }, []>("SELECT action, target FROM audit_log WHERE action LIKE 'map.%house%' ORDER BY id").all();
      expect(audits).toEqual([
        { action: 'map.house.put', target: 'switch.foyer' },
        { action: 'map.panel.house', target: 'switch.foyer' },
      ]);

      // A child cannot change what the wall shows.
      const child = cookieFor(app, 'Maya');
      expect((await ask(app, '/api/m/map/house/items/switch.foyer', { method: 'DELETE', cookie: child })).status).toBeGreaterThanOrEqual(400);
      expect(houseRows(app.db)).toHaveLength(3);
    } finally {
      if (was === undefined) delete process.env.BURROW_WALL_NETS;
      else process.env.BURROW_WALL_NETS = was;
      configureMapHomeAssistant(null);
      house.client.stop();
      app.db.close();
    }
  });

  test('the choice goes out in the export and comes back in a restore', () => {
    const from = createApp(':memory:');
    putHouseRow(from.db, 'switch.foyer', 'lights', 'Foyer', at);
    putHouseRow(from.db, 'camera.front_yard_fluent', 'camera', 'Front yard', at);
    const files = exportHouse(from.db);
    expect(files.map((file) => file.path)).toEqual(['map/house.json']);
    const to = createApp(':memory:');
    restoreHouse(to.db, files);
    expect(houseRows(to.db)).toEqual(houseRows(from.db));
    expect(() => restoreHouse(to.db, [{ path: 'map/house.json', content: '[{"entity_id":"switch.foyer"}]' }])).toThrow('malformed');
    from.db.close();
    to.db.close();
  });
});
