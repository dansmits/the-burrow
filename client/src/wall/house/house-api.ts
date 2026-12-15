/**
 * THE HOUSE's reads and commands (server/modules/map/house.ts): the wall's
 * dashboard of the Home Assistant entities a parent put on it, and what each
 * one does. Everything here is login-free and LAN-only, as every /api/panel
 * route is; the server refuses a device that is not on the wall.
 */
import { call } from '../../api.ts';

export type HouseSection = 'camera' | 'climate' | 'lights' | 'outside' | 'doors' | 'safety' | 'car' | 'yard' | 'scenes' | 'home';
export type HouseRole =
  | 'camera' | 'thermostat' | 'toggle' | 'garage' | 'lock' | 'contact' | 'alarm' | 'reading'
  | 'run' | 'press' | 'sprinkler' | 'person' | 'siren';
export type HouseAction = 'on' | 'off' | 'temperature' | 'mode' | 'open' | 'close' | 'lock' | 'unlock' | 'run' | 'stop' | 'press';

export type HouseThermostat = {
  current: number | null;
  target: number | null;
  unit: string;
  mode: string;
  modes: string[];
  action: string | null;
  min: number;
  max: number;
  step: number;
};

export type HouseItem = {
  id: string;
  section: HouseSection;
  label: string;
  role: HouseRole;
  state: string;
  on: boolean | null;
  reading?: string;
  thermostat?: HouseThermostat;
};

export type HouseView = { connected: boolean; fresh: boolean; items: HouseItem[] };
export type HouseActed = { ok: boolean; message?: string; item: HouseItem | null };

const BASE = '/api/panel/m/map/house';

export const houseApi = {
  read: (signal?: AbortSignal) => call<HouseView>(BASE, { signal }),
  act: (entity_id: string, action: HouseAction, value?: number | string) =>
    call<HouseActed>(`${BASE}/act`, { method: 'POST', body: JSON.stringify({ entity_id, action, value }) }),
};

/** A camera's still, numbered so each refresh is a new picture. */
export const houseStill = (id: string, turn: number) => `${BASE}/camera/${encodeURIComponent(id)}?t=${turn}`;
/** A camera's live picture (Home Assistant's MJPEG stream). */
export const houseLive = (id: string) => `${BASE}/live/${encodeURIComponent(id)}`;

const nameOf = (id: string) => id.slice(id.indexOf('.') + 1);

/**
 * The lights and sirens that belong to a camera: the same device in Home Assistant, named with the
 * camera's own words ("elite_pro_floodlight_poe_fluent_2" → "elite_pro_floodlight_poe_floodlight_2").
 * A device with a number after it is the numbered device's; failing that, any with the same start.
 */
export function cameraKin(camera: string, items: readonly HouseItem[], role: 'toggle' | 'siren'): HouseItem[] {
  const match = /^(.*?)_(?:fluent|clear|live_view|main|sub|snapshots)(?:_(\d+))?$/.exec(nameOf(camera));
  const base = match ? match[1]! : nameOf(camera);
  const number = match?.[2] ?? null;
  const domain = role === 'toggle' ? 'light.' : 'siren.';
  const same = items.filter((item) => item.role === role && item.id.startsWith(domain) && nameOf(item.id).startsWith(`${base}_`));
  const numbered = same.filter((item) => (number ? nameOf(item.id).endsWith(`_${number}`) : !/_\d+$/.test(nameOf(item.id))));
  return numbered.length ? numbered : same;
}

/** "Dan", "Dan & Amanda", "Dan, Amanda & Abby". */
export function andWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} & ${words[words.length - 1]}`;
}

/** What the strip across the top says: open doors first, then the doors, the alarms and who is home. */
export type HouseChip = { id: string; words: string; strong: string; warn: boolean; icon: 'door' | 'house' | 'drop' | 'people' };

export function houseChips(items: readonly HouseItem[]): HouseChip[] {
  const chips: HouseChip[] = [];
  const doors = items.filter((item) => item.role === 'contact' || item.role === 'garage');
  const open = doors.filter((item) => item.on === true);
  if (open.length) chips.push({ id: 'open', words: andWords(open.map((item) => item.label)), strong: open.length === 1 ? 'open' : 'open', warn: true, icon: 'door' });
  else if (doors.length) chips.push({ id: 'closed', words: 'Doors', strong: 'all closed', warn: false, icon: 'house' });
  const alarms = items.filter((item) => item.role === 'alarm');
  const ringing = alarms.filter((item) => item.on === true);
  if (ringing.length) chips.push({ id: 'alarm', words: andWords(ringing.map((item) => item.label)), strong: 'alarm', warn: true, icon: 'drop' });
  else if (alarms.length) chips.push({ id: 'alarms', words: 'Alarms', strong: 'all clear', warn: false, icon: 'drop' });
  const people = items.filter((item) => item.role === 'person');
  if (people.length) {
    const home = people.filter((item) => item.on === true).map((item) => item.label.split(' ')[0]!);
    chips.push(home.length ? { id: 'people', words: andWords(home), strong: 'home', warn: false, icon: 'people' } : { id: 'people', words: 'Nobody', strong: 'home', warn: false, icon: 'people' });
  }
  return chips;
}

/** The dashboard's pages, each only while a parent has put something in it. */
export type HousePage = 'climate' | 'lights' | 'doors' | 'car' | 'yard' | 'scenes';
export const HOUSE_PAGES: readonly { id: HousePage; label: string; sections: readonly HouseSection[] }[] = [
  { id: 'climate', label: 'Climate', sections: ['climate'] },
  { id: 'lights', label: 'Lights', sections: ['lights', 'outside'] },
  { id: 'doors', label: 'Doors', sections: ['doors', 'safety'] },
  { id: 'car', label: 'Car', sections: ['car'] },
  { id: 'yard', label: 'Yard', sections: ['yard'] },
  { id: 'scenes', label: 'Scenes', sections: ['scenes'] },
];

export function housePages(items: readonly HouseItem[]): HousePage[] {
  return HOUSE_PAGES.filter((page) => items.some((item) => page.sections.includes(item.section) && item.role !== 'siren' && item.role !== 'camera')).map((page) => page.id);
}

/** A state word for a row, in the family's words. */
export function stateWords(item: HouseItem): string {
  if (item.state === 'unavailable' || item.state === 'unknown') return 'Not answering';
  switch (item.role) {
    case 'toggle': return item.on ? 'On' : 'Off';
    case 'garage': return item.state === 'opening' ? 'Opening' : item.state === 'closing' ? 'Closing' : item.on ? 'Open' : 'Closed';
    case 'lock': return item.state === 'locking' ? 'Locking' : item.state === 'unlocking' ? 'Unlocking' : item.on ? 'Locked' : 'Unlocked';
    case 'contact': return item.on ? 'Open' : 'Closed';
    case 'alarm': return item.on ? 'Alarm' : 'Clear';
    case 'sprinkler': return item.on ? 'Watering' : 'Idle';
    case 'siren': return item.on ? 'Sounding' : 'Quiet';
    case 'person': return item.on ? 'Home' : 'Away';
    case 'reading': return item.reading ?? item.state;
    default: return '';
  }
}
