import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { json } from '../../lib/http.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { exportLook, lookRoutes, lookSeason, restoreLook } from './look.ts';
import { exportFamilyName, familyNameRoutes, restoreFamilyName } from './family-name.ts';
import { exportPacks, lookPackPanelApi, lookPackRoutes, restorePacks, wornPackView } from './look-pack.ts';
import type { BurrowModule, ExportFile, PanelApiCtx, ViewCtx } from '../../module.ts';
import { configureHomeAssistant } from '../../ha.ts';
import {
  currentMapHomeAssistant as currentHomeAssistant,
  sharedMapHomeAssistant as homeAssistant,
} from '../../demo/index.ts';
import { withLaneFields } from '../../lib/lane-seams.ts';
import { createTimersPanelApi, ECHO_TIMERS_MIGRATION, exportTimers, restoreTimers, startTimerAnnouncer, TIMERS_MIGRATION, timersRoutes } from './timers.ts';
import * as weather from './weather.ts';
import { exportHouse, HOUSE_MIGRATION, housePanelApi, houseRoutes, restoreHouse } from './house.ts';
import { dinnerControl, dinnerRoute } from './dinner.ts';
import { exportIntercom, INTERCOM_MIGRATION, intercomPanelApi, intercomRoutes, restoreIntercom } from './intercom.ts';
import { exportSounds, readSounds, restoreSounds, SOUNDS_MIGRATION, soundsRoutes } from './sounds.ts';

/**
 * THE HOUSE: the module that holds what the household shares about its home,
 * none of it drawn on a floor plan. The house's look (Wall settings → Theme),
 * the wall's House dashboard of Home Assistant entities (house.ts), the
 * parents' dinner call (dinner.ts), the wall's timers (timers.ts) and the
 * header weather (weather.ts); the household's own look packs (look-pack.ts)
 * the wall's intercom to the Echos (intercom.ts), and its tap sounds (sounds.ts).
 *
 * It keeps the id `map` from the days it was the Marauder's Map: its routes
 * (`/api/m/map/*`), its scopes (`map:*`) and its export folder (`map/`) are
 * what deployed walls, tokens and backups already use. The Map itself (the
 * floor plan, its placed devices, spells and the dogs) was retired in
 * `map/015_retire_map.sql`; see `restoreHouseModule` for older exports.
 */

const PANEL_ACTOR = {
  kind: 'agent',
  id: 'panel',
  name: 'Kitchen panel',
  scopes: [],
} as const satisfies Actor;

// `server/ha.ts` owns the shared Home Assistant instance.
export { configureHomeAssistant as configureMapHomeAssistant };

function warmHomeAssistant(): void {
  void homeAssistant().catch(() => {
    // The synchronous panel payload remains available while HA reconnects.
  });
}

/** The Map's files in exports written before it was retired: accepted, and left unread. */
export const RETIRED_MAP_EXPORT_PATHS = ['map/entities.json', 'map/layout.json', 'map/spells.json', 'map/dog-sightings.json'] as const;

/**
 * The retirement of the Map (2026-12-14). Its floor plan, placed devices,
 * spells and dog sightings had no screen left to read them, so their tables
 * go. An export from before still restores: its look and House rows come
 * back, and its Map files (`RETIRED_MAP_EXPORT_PATHS`) are left unread.
 */
const RETIRE_MAP_MIGRATION = {
  name: 'map/015_retire_map.sql',
  sql: `DROP TABLE IF EXISTS map_dog_sightings;
DROP TABLE IF EXISTS map_spells;
DROP TABLE IF EXISTS map_entities;
DROP TABLE IF EXISTS map_oath;`,
};

function exportHouseModule(db: DB): ExportFile[] {
  return [...exportLook(db), ...exportFamilyName(db), ...exportPacks(db), ...exportHouse(db), ...exportIntercom(db), ...exportSounds(db), ...exportTimers(db)];
}

function restoreHouseModule(db: DB, files: readonly ExportFile[]): void {
  restoreLook(db, files);
  restoreFamilyName(db, files);
  restorePacks(db, files);
  restoreHouse(db, files);
  restoreIntercom(db, files);
  restoreSounds(db, files);
  restoreTimers(db, files);
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const house = await housePanelApi(ctx, {
    homeAssistant,
    wallAllowed: (c) => inNets(c.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1'),
    panelActor: PANEL_ACTOR,
  });
  if (house) return house;
  // The intercom (intercom.ts): the wall's own addresses only, and only while a found Echo is on it.
  const intercom = await intercomPanelApi(ctx, {
    homeAssistant,
    wallAllowed: (c) => inNets(c.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1'),
    panelActor: PANEL_ACTOR,
  });
  if (intercom) return intercom;
  // The worn look pack's pictures (look-pack.ts): the wall's own addresses only.
  const pack = lookPackPanelApi(ctx, (c) => inNets(c.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1'));
  if (pack) return pack;
  // The wall's timers (timers.ts): the wall's own addresses only.
  return timersPanelApi(ctx);
}

const timersPanelApi = createTimersPanelApi({
  wallAllowed: (c) => inNets(c.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1'),
  now: () => Date.now(),
  homeAssistant,
});

export const map: BurrowModule = {
  id: 'map',
  title: 'The House',
  // No door of its own: the look, the House dashboard, the intercom and the
  // family name are set in Settings, the dinner call is on Groceries.

  migrations: [
    {
      name: 'map/013_look.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '013_look.sql'), 'utf8'),
    },
    HOUSE_MIGRATION,
    RETIRE_MAP_MIGRATION,
    {
      name: 'map/016_look_packs.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '016_look_packs.sql'), 'utf8'),
    },
    INTERCOM_MIGRATION,
    SOUNDS_MIGRATION,
    {
      name: 'map/019_family_name.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '019_family_name.sql'), 'utf8'),
    },
    TIMERS_MIGRATION,
    ECHO_TIMERS_MIGRATION,
  ],

  // The house's look (Settings › The screen › Theme) is the season every surface wears.
  season: lookSeason,

  routes: [
    dinnerRoute,
    {
      method: 'GET',
      path: '/dinner',
      scope: 'map:read',
      // Whether this viewer is a parent who may call dinner, and whether the house is set up for it.
      handler: async (ctx) => ({ dinner: dinnerControl(ctx, await homeAssistant().catch(() => undefined)) ?? null }),
    },
    ...lookRoutes,
    ...familyNameRoutes,
    ...lookPackRoutes,
    ...houseRoutes({ homeAssistant }),
    ...intercomRoutes({ homeAssistant }),
    ...soundsRoutes,
    ...timersRoutes({ homeAssistant }),
  ],

  // Says a done timer on the parent's Echo (timers.ts).
  start: (db) => { startTimerAnnouncer(db, homeAssistant); },

  widget: (_ctx: ViewCtx) => ({ quiet: true }),

  panel: (ctx: ViewCtx) => {
    warmHomeAssistant();
    const client = currentHomeAssistant();
    // The weather is lane D3's (`weather.ts`); while it is off the block is empty.
    const state = withLaneFields({}, [['weather', weather, () => weather.panelWeather(ctx.db, client, ctx.today)]]);
    // The look pack the house wears, if any (look-pack.ts): its colours, assistant and picture addresses.
    const pack = wornPackView(ctx.db);
    // How the wall answers a press (sounds.ts): always sent, so a change reaches the wall at its next read.
    const withSounds = { ...state, tap_sounds: readSounds(ctx.db) };
    return pack ? { ...withSounds, look_pack: pack } : withSounds;
  },

  panelApi,

  exportContent: exportHouseModule,
  restore: restoreHouseModule,
};
