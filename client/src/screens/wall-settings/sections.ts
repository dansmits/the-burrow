/**
 * The parents' wall settings (run ISA wall-kit, build plan
 * A-R2; approved mockup beats-9-parents.html): one section per thing a parent
 * sets for the kitchen wall from a signed-in phone, each its lane's file.
 *
 * The page /wall-settings lists the sections that are on, grouped into the
 * cards of WALL_SETTINGS_GROUPS (approved mockup var/mockup-wall-settings.html),
 * and /wall-settings/<id> opens one. A section is on only while its
 * lane's file says READY; while every one is off there is no such page and
 * both addresses are what any unknown address is today.
 */
import type { ComponentType } from 'react';
import type { Person } from '../../api.ts';
import * as asks from './koin/AsksSection.tsx';
import * as give from './koin/GiveSection.tsx';
import * as pay from './koin/PaySection.tsx';
import * as shop from './koin/ShopSection.tsx';
import * as earners from './koin/EarnersSection.tsx';
import * as faces from './FacesSection.tsx';
import * as countdowns from './CountdownsSection.tsx';
import * as dinner from './DinnerSection.tsx';
import * as night from './NightHoursSection.tsx';
import * as calendar from './CalendarSection.tsx';
import * as note from './NoteSection.tsx';
import * as theme from './ThemeSection.tsx';
import * as house from './HouseSection.tsx';
import * as intercom from './IntercomSection.tsx';
import * as sounds from './TapSoundsSection.tsx';

/** What every section is handed: the signed-in parent and the app's navigation. */
export type WallSettingsSectionProps = { me: Person; go: (href: string) => void };

/** The hub's three cards, in the order they are drawn. 'koin' takes the house's coin name as its heading. */
export type WallSettingsGroup = 'koin' | 'wall' | 'itself';
export const WALL_SETTINGS_GROUPS: readonly { id: WallSettingsGroup; heading: string | null }[] = [
  { id: 'koin', heading: null },
  { id: 'wall', heading: 'On the wall' },
  { id: 'itself', heading: 'The wall itself' },
];

export type WallSettingsSection = {
  id: string;
  /** The hub row's words. A `Koin` in it is said with the house's own coin name (`hubLabel`). */
  label: string;
  /** The hub row's second line: what the section is for, in that section's own words. */
  hint: string;
  group: WallSettingsGroup;
  lane: string;
  ready: boolean;
  Section: ComponentType<WallSettingsSectionProps>;
};

export const WALL_SETTINGS_PATH = '/wall-settings';

export const WALL_SETTINGS_SECTIONS: readonly WallSettingsSection[] = [
  { id: 'asks', label: 'Asks', hint: 'Rewards the kids asked for at the wall', group: 'koin', lane: 'G', ready: asks.READY, Section: asks.AsksSection },
  { id: 'give', label: 'Give or take Koin', hint: 'Add or take away by hand', group: 'koin', lane: 'G', ready: give.READY, Section: give.GiveSection },
  { id: 'pay', label: 'What jobs pay', hint: 'What each chore and habit earns', group: 'koin', lane: 'G', ready: pay.READY, Section: pay.PaySection },
  { id: 'shop', label: 'The shop', hint: 'Rewards the kids can ask for', group: 'koin', lane: 'G', ready: shop.READY, Section: shop.ShopSection },
  { id: 'earners', label: 'Who earns Koin', hint: 'Which kids collect them', group: 'koin', lane: 'G', ready: earners.READY, Section: earners.EarnersSection },
  { id: 'dinner', label: 'Dinner', hint: 'One line a day', group: 'wall', lane: 'D10', ready: dinner.READY, Section: dinner.DinnerSection },
  { id: 'countdowns', label: 'Countdowns', hint: 'Count down to anything coming', group: 'wall', lane: 'D4', ready: countdowns.READY, Section: countdowns.CountdownsSection },
  { id: 'note', label: 'The note', hint: "The family's note on the kitchen wall", group: 'wall', lane: 'E', ready: note.READY, Section: note.NoteSection },
  { id: 'house', label: 'The House', hint: 'Cameras, lights and controls on the wall', group: 'wall', lane: 'H2', ready: house.READY, Section: house.HouseSection },
  { id: 'intercom', label: 'Intercom', hint: 'Which Echos the wall can call', group: 'wall', lane: 'I', ready: intercom.READY, Section: intercom.IntercomSection },
  { id: 'faces', label: 'Faces', hint: 'Faces from the photo library', group: 'wall', lane: 'C', ready: faces.READY, Section: faces.FacesSection },
  { id: 'theme', label: 'Theme', hint: 'The look of the wall and every portal', group: 'itself', lane: 'T', ready: theme.READY, Section: theme.ThemeSection },
  { id: 'sounds', label: 'Tap sounds', hint: 'A sound when a wall button is pressed', group: 'itself', lane: 'S', ready: sounds.READY, Section: sounds.TapSoundsSection },
  { id: 'night', label: 'Night hours', hint: 'When the wall dims each night', group: 'itself', lane: 'F', ready: night.READY, Section: night.NightHoursSection },
  { id: 'calendar', label: 'Adding events at the wall', hint: 'Let family PINs add calendar events', group: 'itself', lane: 'H', ready: calendar.READY, Section: calendar.CalendarSection },
];

/** A hub row's words, with `Koin` said as the house's coin name ("Who earns Dollar Bucks"). */
export function hubLabel(section: Pick<WallSettingsSection, 'label'>, coinName = 'Koin'): string {
  return section.label.replace(/\bKoin\b/g, coinName.trim() || 'Koin');
}

/**
 * What an address opens: 'hub' for /wall-settings, a section's id for
 * /wall-settings/<id>, or null when it is not a page: not a parent, no
 * section on, or a section that is off.
 */
export function wallSettingsPage(
  path: string,
  role: Person['role'],
  sections: readonly WallSettingsSection[] = WALL_SETTINGS_SECTIONS,
): 'hub' | string | null {
  if (role !== 'admin') return null;
  const on = sections.filter((section) => section.ready);
  if (on.length === 0) return null;
  if (path === WALL_SETTINGS_PATH) return 'hub';
  if (!path.startsWith(`${WALL_SETTINGS_PATH}/`)) return null;
  const id = path.slice(WALL_SETTINGS_PATH.length + 1);
  return on.some((section) => section.id === id) ? id : null;
}
