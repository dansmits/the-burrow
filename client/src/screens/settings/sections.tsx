/**
 * SETTINGS — one page for everything a parent sets (approved mockup
 * mockups/settings-redesign.html, 2026-12-16), laid out the way the kitchen
 * wall is: its home screen, then the dock's doors (The Day, Family, The House),
 * then the screen itself, then the household.
 *
 * `/settings` is the hub; `/settings/<id>` opens one section. A wall section is
 * on only while its lane's file says READY. The older addresses (`/admin`,
 * `/wall-settings`, `/wall-settings/<id>`, `/calendar/keeper`) still land here
 * through `settingsRedirect`, so a bookmark never breaks.
 */
import type { ComponentType } from 'react';
import type { Person } from '../../api.ts';
import { TasksCreditsSection } from './koin/TasksCreditsSection.tsx';
import * as zone from './ZoneModeSection.tsx';
import * as faces from './FacesSection.tsx';
import * as countdowns from './CountdownsSection.tsx';
import * as dinner from './DinnerSection.tsx';
import * as night from './NightHoursSection.tsx';
import * as calendar from './CalendarSection.tsx';
import * as note from './NoteSection.tsx';
import * as theme from './ThemeSection.tsx';
import * as house from './HouseSection.tsx';
import * as intercom from './IntercomSection.tsx';
import * as alexaLists from './AlexaListsSection.tsx';
import * as amazonMusic from './AmazonMusicSection.tsx';
import * as timers from './TimersSection.tsx';
import * as sounds from './TapSoundsSection.tsx';
import { FamilyNameSection } from './FamilyNameSection.tsx';
import { ActivityStatsArea, AgentKeysArea, PeopleArea, SessionsLogArea } from '../Admin.tsx';
import { CalendarKeeper } from '../CalendarKeeper.tsx';
import { MusicKeeperArea } from '../Music.tsx';

/** What every section is handed: the signed-in parent and the app's navigation. */
export type WallSettingsSectionProps = { me: Person; go: (href: string) => void };

/** The hub's groups, in the order they are drawn: the wall's own order. */
export type SettingsGroup = 'home' | 'day' | 'family' | 'house' | 'screen' | 'household';
export const SETTINGS_GROUPS: readonly { id: SettingsGroup; heading: string; sub: string }[] = [
  { id: 'home', heading: 'Home screen', sub: 'the main board' },
  { id: 'day', heading: 'The Day', sub: 'calendar · photos' },
  { id: 'family', heading: 'Family', sub: 'tasks · credits' },
  { id: 'house', heading: 'The House', sub: 'cameras · lights · climate' },
  { id: 'screen', heading: 'The screen', sub: 'the wall itself' },
  { id: 'household', heading: 'Household', sub: 'people and access' },
];

export type SettingsSection = {
  id: string;
  /** The hub row's words. */
  label: string;
  /** The hub row's second line: what the section is for. */
  hint: string;
  group: SettingsGroup;
  ready: boolean;
  Section: ComponentType<WallSettingsSectionProps>;
  /** A page with no head of its own (the parents' older areas): Settings draws its title and way back. */
  framed?: true;
};

export const SETTINGS_PATH = '/settings';

const always = true;

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'dinner', label: 'Dinner', hint: "Tonight's line and who cooks", group: 'home', ready: dinner.READY, Section: dinner.DinnerSection },
  { id: 'countdowns', label: 'Countdowns', hint: 'Count down to anything coming', group: 'home', ready: countdowns.READY, Section: countdowns.CountdownsSection },
  { id: 'note', label: 'Note board', hint: 'The finger-drawn note by the photo', group: 'home', ready: note.READY, Section: note.NoteSection },
  { id: 'music', label: 'Music', hint: "Each person's home speaker", group: 'home', ready: always, Section: () => <MusicKeeperArea />, framed: true },
  { id: 'calendars', label: 'Calendars', hint: 'Which Google calendars the wall shows', group: 'day', ready: always, Section: () => <CalendarKeeper />, framed: true },
  { id: 'adding-events', label: 'Adding events at the wall', hint: 'Let family PINs add events', group: 'day', ready: calendar.READY, Section: calendar.CalendarSection },
  { id: 'photos', label: 'Photos', hint: 'Faces from the photo library', group: 'day', ready: faces.READY, Section: faces.FacesSection },
  { id: 'tasks', label: 'Tasks & credits', hint: 'Jobs, what they pay, requests, balances, shop', group: 'family', ready: always, Section: TasksCreditsSection },
  { id: 'zone-mode', label: 'Zone mode', hint: 'How long a cleanup runs, its music and what is said', group: 'family', ready: zone.READY, Section: zone.ZoneModeSection, framed: true },
  { id: 'house', label: 'Devices on the wall', hint: 'Cameras, lights and controls', group: 'house', ready: house.READY, Section: house.HouseSection },
  { id: 'intercom', label: 'Intercom', hint: 'Which Echos the wall can call', group: 'house', ready: intercom.READY, Section: intercom.IntercomSection },
  { id: 'alexa-lists', label: 'Alexa lists', hint: 'Alexa’s lists on the wall, both ways', group: 'house', ready: alexaLists.READY, Section: alexaLists.AlexaListsSection },
  { id: 'amazon-music', label: 'Amazon Music', hint: 'What Alexa plays from the wall', group: 'house', ready: amazonMusic.READY, Section: amazonMusic.AmazonMusicSection },
  { id: 'theme', label: 'Theme', hint: 'Colours and seasonal look', group: 'screen', ready: theme.READY, Section: theme.ThemeSection },
  { id: 'sounds', label: 'Tap sounds', hint: 'A sound when a wall button is pressed', group: 'screen', ready: sounds.READY, Section: sounds.TapSoundsSection },
  { id: 'timers', label: 'Timers', hint: 'Quick timers and who hears them ring', group: 'screen', ready: timers.READY, Section: timers.TimersSection },
  { id: 'night-hours', label: 'Night hours', hint: 'When the wall dims', group: 'screen', ready: night.READY, Section: night.NightHoursSection },
  { id: 'family-name', label: 'Family name', hint: 'The name at the top of every page', group: 'household', ready: always, Section: FamilyNameSection },
  { id: 'people', label: 'People', hint: 'Who lives here, guests, passwords and PINs', group: 'household', ready: always, Section: () => <PeopleArea />, framed: true },
  { id: 'activity', label: 'Activity', hint: 'Who changed what, week by week', group: 'household', ready: always, Section: () => <ActivityStatsArea />, framed: true },
  { id: 'devices', label: 'Devices and change log', hint: 'Signed-in devices and every change', group: 'household', ready: always, Section: () => <SessionsLogArea />, framed: true },
  { id: 'api-keys', label: 'API keys', hint: 'Access for scripts and assistants', group: 'household', ready: always, Section: () => <AgentKeysArea />, framed: true },
];

/**
 * What an address opens: 'hub' for /settings, a section's id for
 * /settings/<id>, or null when it is not a page: not a parent, or a section
 * that is off or unknown.
 */
export function settingsPage(
  path: string,
  role: Person['role'],
  sections: readonly SettingsSection[] = SETTINGS_SECTIONS,
): 'hub' | string | null {
  if (role !== 'admin') return null;
  if (path === SETTINGS_PATH) return 'hub';
  if (!path.startsWith(`${SETTINGS_PATH}/`)) return null;
  const id = path.slice(SETTINGS_PATH.length + 1);
  return sections.some((section) => section.ready && section.id === id) ? id : null;
}

/** The Keeper's Desk's old areas (`/admin#<area>`), by the section that holds each now. */
const OLD_DESK_AREAS: Record<string, string> = {
  people: 'people',
  music: 'music',
  tasks: 'tasks',
  stats: 'activity',
  history: 'devices',
  keys: 'api-keys',
};

/** The kitchen wall's old sections (`/wall-settings/<id>`), by the section that holds each now. */
const OLD_WALL_SECTIONS: Record<string, string> = {
  asks: 'tasks#requests',
  give: 'tasks#balances',
  pay: 'tasks#values',
  shop: 'tasks#shop',
  earners: 'tasks#balances',
  dinner: 'dinner',
  countdowns: 'countdowns',
  note: 'note',
  house: 'house',
  faces: 'photos',
  theme: 'theme',
  night: 'night-hours',
  calendar: 'adding-events',
};

/**
 * Where an older address lives now, or null when it is not an old address.
 * `/pensieve` became `/photos`; the parents' pages became Settings.
 */
export function settingsRedirect(pathname: string, hash = ''): string | null {
  if (pathname === '/pensieve') return '/photos';
  if (pathname === '/admin') {
    const area = OLD_DESK_AREAS[hash.replace(/^#/, '')];
    return area ? `${SETTINGS_PATH}/${area}` : SETTINGS_PATH;
  }
  if (pathname === '/calendar/keeper') return `${SETTINGS_PATH}/calendars`;
  // Tasks, coin requests and coins became one section, Tasks & credits (2026-12-16).
  if (pathname === `${SETTINGS_PATH}/coin-requests`) return `${SETTINGS_PATH}/tasks#requests`;
  if (pathname === `${SETTINGS_PATH}/coins`) return `${SETTINGS_PATH}/tasks#values`;
  if (pathname === '/wall-settings') return SETTINGS_PATH;
  if (pathname.startsWith('/wall-settings/')) {
    const id = OLD_WALL_SECTIONS[pathname.slice('/wall-settings/'.length)];
    return id ? `${SETTINGS_PATH}/${id}` : SETTINGS_PATH;
  }
  return null;
}
