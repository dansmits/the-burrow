// The parents' wall settings hub: every section lands in a drawn card, says
// what it is for, and says the house's own coin name instead of "Koin".
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WALL_SETTINGS_GROUPS, WALL_SETTINGS_SECTIONS, hubLabel } from '../client/src/screens/wall-settings/sections.ts';

test('every section belongs to a group the hub draws, with a hint of its own', () => {
  const groups = new Set(WALL_SETTINGS_GROUPS.map((g) => g.id));
  for (const section of WALL_SETTINGS_SECTIONS) {
    expect(groups.has(section.group), section.id).toBe(true);
    expect(section.hint.trim().length, section.id).toBeGreaterThan(5);
  }
  expect(new Set(WALL_SETTINGS_SECTIONS.map((s) => s.id)).size).toBe(WALL_SETTINGS_SECTIONS.length);
});

test('hub labels say the house coin name, and fall back to Koin', () => {
  const give = WALL_SETTINGS_SECTIONS.find((s) => s.id === 'give')!;
  const earners = WALL_SETTINGS_SECTIONS.find((s) => s.id === 'earners')!;
  expect(hubLabel(give, 'Dollar Bucks')).toBe('Give or take Dollar Bucks');
  expect(hubLabel(earners, 'Dollar Bucks')).toBe('Who earns Dollar Bucks');
  expect(hubLabel(give)).toBe('Give or take Koin');
  expect(hubLabel(give, '  ')).toBe('Give or take Koin');
  expect(hubLabel({ label: 'Dinner' }, 'Dollar Bucks')).toBe('Dinner');
});

test('the hub stylesheet keeps the CSS rules: tokens only, no colour transitions', () => {
  const css = readFileSync(join(import.meta.dir, '../client/src/screens/wall-settings/wall-settings.css'), 'utf8');
  expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  expect(css).not.toMatch(/transition:[^;]*background/);
});
