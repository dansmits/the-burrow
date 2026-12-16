/**
 * The wall's intercom (approved mockup var/mockup-wall-next.html, frame D, Dan
 * 2026-12-15): pick rooms, pick a line ("Dinner's ready — come on down!") or
 * type one, and the house's Echos in those rooms say it. One-way: Home
 * Assistant can make an Echo announce, never start a Drop In.
 *
 * The rooms are named in BURROW_INTERCOM_ROOMS, one `Name=notify.entity` per
 * room, comma-separated (Home Assistant's Alexa Devices integration gives each
 * Echo a `notify.<echo>_announce`). They are not the music speakers: Music
 * Assistant's players cannot say a line of text. With the setting unset the
 * intercom is dormant: the wall shows no CALL button and these routes do not
 * exist. In zero-key demo mode the demo house has three rooms that say nothing
 * anywhere (server/demo).
 *
 * Only from the wall's own addresses. Each announcement is audited: which
 * rooms and whether the house took it, never the words.
 */
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import { HA_ANNOUNCE_MAX, HA_ANNOUNCE_MAX_ROOMS, HA_NOTIFY_ENTITY, type HomeAssistantClient } from '../../ha.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import type { PanelApiCtx } from '../../module.ts';
import { isMapDemo } from '../../demo/index.ts';

export type IntercomRoom = { id: string; name: string };

const DEMO_ROOMS: IntercomRoom[] = [
  { id: 'notify.kitchen_echo_announce', name: 'Kitchen' },
  { id: 'notify.living_room_echo_announce', name: 'Living Room' },
  { id: 'notify.upstairs_echo_announce', name: 'Upstairs' },
];

/** The rooms the intercom reaches, in the order the setting names them; a malformed entry is skipped. */
export function intercomRooms(raw: string | undefined = process.env.BURROW_INTERCOM_ROOMS): IntercomRoom[] {
  if (!raw?.trim()) return raw === undefined && isMapDemo() ? DEMO_ROOMS : [];
  const rooms: IntercomRoom[] = [];
  const seen = new Set<string>();
  for (const entry of raw.split(',')) {
    const at = entry.lastIndexOf('=');
    if (at < 1) continue;
    const name = entry.slice(0, at).replace(/\s+/g, ' ').trim().slice(0, 40);
    const id = entry.slice(at + 1).trim();
    if (!name || !HA_NOTIFY_ENTITY.test(id) || seen.has(id)) continue;
    seen.add(id);
    rooms.push({ id, name });
    if (rooms.length === HA_ANNOUNCE_MAX_ROOMS) break;
  }
  return rooms;
}

const PICTURE = /[\p{Extended_Pictographic}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;
const INVISIBLE = /[\p{Cc}\p{Cf}]/u;

/** The line to say: words only, one short line, spaces folded; refused in words otherwise. */
export function announcement(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('the intercom needs a line of words');
  const line = value.replace(/\s+/g, ' ').trim();
  if (!line) throw badRequest('the intercom needs a line of words');
  if (PICTURE.test(line) || INVISIBLE.test(line)) throw badRequest('the intercom says words only');
  if ([...line].length > HA_ANNOUNCE_MAX) throw badRequest(`the intercom says one short line: ${HA_ANNOUNCE_MAX} letters at most`);
  return line;
}

export type IntercomDeps = {
  homeAssistant: () => Promise<HomeAssistantClient | undefined>;
  wallAllowed: (ctx: PanelApiCtx) => boolean;
  panelActor: Actor;
};

/** GET /intercom (the rooms) and POST /intercom (say it); null passes the request on. */
export async function intercomPanelApi(ctx: PanelApiCtx, deps: IntercomDeps): Promise<Response | null> {
  if (ctx.subPath !== '/intercom' || (ctx.method !== 'GET' && ctx.method !== 'POST')) return null;
  const rooms = intercomRooms();
  if (!deps.wallAllowed(ctx) || rooms.length === 0) throw notFound();
  if (ctx.method === 'GET') return json({ rooms, max: HA_ANNOUNCE_MAX });

  const body = await ctx.body<unknown>();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('expected a JSON object');
  const { rooms: asked, message } = body as Record<string, unknown>;
  if (!Array.isArray(asked) || asked.length === 0) throw badRequest('pick a room');
  const known = new Set(rooms.map((room) => room.id));
  const ids = [...new Set(asked)];
  if (ids.some((id) => typeof id !== 'string' || !known.has(id))) throw badRequest('that room is not on the intercom');
  const line = announcement(message);
  const ha = await deps.homeAssistant().catch(() => undefined);
  let ok = false;
  let words = 'The house is not connected.';
  if (ha) {
    try {
      const result = await ha.announce('panel', ids as string[], line);
      ok = result.ok;
      words = result.ok ? '' : result.message;
    } catch {
      words = 'The house did not answer.';
    }
  }
  // Which rooms and whether the house took it; never the words.
  audit(ctx.db, deps.panelActor, 'map.panel.intercom', (ids as string[]).join(','), { rooms: ids.length, ok });
  return json(ok ? { ok: true } : { ok: false, message: words }, { status: ok ? 200 : 502 });
}
