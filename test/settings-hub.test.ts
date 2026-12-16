// Settings (approved mockup settings-redesign.html, 2026-12-16): one page laid
// out like the wall, every older parents' address landing in it, the house's
// own coin name in its rows, and the family's surname at the top of every page.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SETTINGS_GROUPS, SETTINGS_PATH, SETTINGS_SECTIONS, hubLabel, settingsPage, settingsRedirect,
} from '../client/src/screens/settings/sections.tsx';
import { WALL_ZONES, zoneHref } from '../client/src/screens/settings/Settings.tsx';
import { familyNameProblem, wordmarkName } from '../client/src/screens/settings/FamilyNameSection.tsx';
import { navHrefIsActive } from '../client/src/App.tsx';

test('the groups are the wall\'s own, in its order, with no house names from a story', () => {
  expect(SETTINGS_GROUPS.map((g) => g.heading)).toEqual(['Home screen', 'The Day', 'Family', 'The House', 'The screen', 'Household']);
  const words = JSON.stringify(SETTINGS_SECTIONS.map(({ label, hint }) => ({ label, hint })));
  for (const name of ['Keeper', 'Remembrall', 'Pensieve', 'Owlery', 'Gringotts', 'Marauder']) expect(words).not.toContain(name);
});

test('every section belongs to a group the hub draws, with a hint of its own', () => {
  const groups = new Set(SETTINGS_GROUPS.map((g) => g.id));
  for (const section of SETTINGS_SECTIONS) {
    expect(groups.has(section.group), section.id).toBe(true);
    expect(section.hint.trim().length, section.id).toBeGreaterThan(5);
  }
  expect(new Set(SETTINGS_SECTIONS.map((s) => s.id)).size).toBe(SETTINGS_SECTIONS.length);
});

test('hub labels say the house coin name, and fall back to Coin', () => {
  const coins = SETTINGS_SECTIONS.find((s) => s.id === 'coins')!;
  const asks = SETTINGS_SECTIONS.find((s) => s.id === 'coin-requests')!;
  expect(hubLabel(coins, 'Dollar Bucks')).toBe('Dollar Bucks');
  expect(hubLabel(asks, 'Dollar Bucks')).toBe('Dollar Bucks requests');
  expect(hubLabel(asks)).toBe('Coin requests');
  expect(hubLabel(asks, '  ')).toBe('Coin requests');
  expect(hubLabel({ label: 'Dinner' }, 'Dollar Bucks')).toBe('Dinner');
});

test('Settings is a parent\'s page: the hub and each section that is on', () => {
  expect(settingsPage(SETTINGS_PATH, 'admin')).toBe('hub');
  for (const section of SETTINGS_SECTIONS.filter((s) => s.ready)) expect(settingsPage(`${SETTINGS_PATH}/${section.id}`, 'admin')).toBe(section.id);
  expect(settingsPage(`${SETTINGS_PATH}/nothing-here`, 'admin')).toBeNull();
  for (const role of ['member', 'guest'] as const) {
    expect(settingsPage(SETTINGS_PATH, role)).toBeNull();
    expect(settingsPage(`${SETTINGS_PATH}/people`, role)).toBeNull();
  }
  expect(navHrefIsActive('/settings', '/settings/people')).toBe(true);
});

test('every older address lands where it lives now', () => {
  expect(settingsRedirect('/pensieve')).toBe('/photos');
  expect(settingsRedirect('/admin')).toBe('/settings');
  expect(settingsRedirect('/admin', '#people')).toBe('/settings/people');
  expect(settingsRedirect('/admin', '#keys')).toBe('/settings/api-keys');
  expect(settingsRedirect('/admin', '#remembrall')).toBe('/settings');
  expect(settingsRedirect('/calendar/keeper')).toBe('/settings/calendars');
  expect(settingsRedirect('/wall-settings')).toBe('/settings');
  expect(settingsRedirect('/wall-settings/asks')).toBe('/settings/coin-requests');
  expect(settingsRedirect('/wall-settings/give')).toBe('/settings/coins');
  expect(settingsRedirect('/wall-settings/night')).toBe('/settings/night-hours');
  expect(settingsRedirect('/wall-settings/faces')).toBe('/settings/photos');
  expect(settingsRedirect('/wall-settings/gone')).toBe('/settings');
  expect(settingsRedirect('/tasks')).toBeNull();
  expect(settingsRedirect('/settings/people')).toBeNull();
  // Every section an old address names is one Settings has.
  for (const path of ['/admin#people', '/admin#music', '/admin#tasks', '/admin#stats', '/admin#history', '/admin#keys']) {
    const [pathname, hash] = path.split('#');
    expect(settingsPage(settingsRedirect(pathname!, `#${hash}`)!, 'admin'), path).not.toBeNull();
  }
});

test('the wall in miniature opens real sections or groups, and stays on the wall', () => {
  const on = SETTINGS_SECTIONS.filter((s) => s.ready);
  for (const zone of WALL_ZONES) {
    const [left, top, width, height] = zone.box;
    expect(left + width, zone.id).toBeLessThanOrEqual(100);
    expect(top + height, zone.id).toBeLessThanOrEqual(100);
    const href = zoneHref(zone, on);
    if (!zone.opens) { expect(href).toBeNull(); continue; }
    if ('group' in zone.opens) expect(SETTINGS_GROUPS.some((g) => `#settings-group-${g.id}` === href), zone.id).toBe(true);
    else expect(settingsPage(href!, 'admin'), zone.id).not.toBeNull();
  }
});

test('the top of every page says the family surname once set, the house name until then', () => {
  expect(wordmarkName({ houseName: 'The Burrow', familyName: 'Rivera' })).toBe('The Rivera');
  expect(wordmarkName({ houseName: 'The Burrow', familyName: 'The Rivera' })).toBe('The Rivera');
  expect(wordmarkName({ houseName: 'The Burrow', familyName: null })).toBe('The Burrow');
  expect(wordmarkName({ houseName: 'The Burrow' })).toBe('The Burrow');
  expect(wordmarkName(undefined)).toBe('The Burrow');
  expect(familyNameProblem('Rivera')).toBeNull();
  expect(familyNameProblem("O'Neill-Ramírez")).toBeNull();
  expect(familyNameProblem('   ')).not.toBeNull();
  expect(familyNameProblem('<b>')).not.toBeNull();
  expect(familyNameProblem('x'.repeat(31))).not.toBeNull();
});

test('the Settings stylesheets keep the CSS rules: tokens only, no colour transitions', () => {
  for (const file of ['settings.css', 'family-name.css']) {
    const css = readFileSync(join(import.meta.dir, '../client/src/screens/settings', file), 'utf8');
    expect(css, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css, file).not.toMatch(/rgba?\(/);
    expect(css, file).not.toMatch(/transition:[^;]*background/);
  }
});
