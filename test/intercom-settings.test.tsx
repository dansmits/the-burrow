/**
 * Wall settings → Intercom (approved mockup var/mockup-intercom-settings.html):
 * the page's words and its place in the hub. The server side is in
 * test/wall-intercom.test.tsx. Every room here is made up.
 */
import { describe, expect, test } from 'bun:test';
import { echoCount, newEchos, type IntercomPage } from '../client/src/screens/wall-settings/IntercomSection.tsx';
import { WALL_SETTINGS_SECTIONS } from '../client/src/screens/wall-settings/sections.ts';

const echo = (entity_id: string, name: string, more: Partial<IntercomPage['echos'][number]> = {}) =>
  ({ entity_id, name, ha_name: `${name} Echo Announce`, on: true, new: false, gone: false, ...more });

describe('Wall settings → Intercom', () => {
  test('it sits under "On the wall", right after The House', () => {
    const wall = WALL_SETTINGS_SECTIONS.filter((section) => section.group === 'wall').map((section) => section.id);
    expect(wall.indexOf('intercom')).toBe(wall.indexOf('house') + 1);
    expect(WALL_SETTINGS_SECTIONS.find((section) => section.id === 'intercom')).toMatchObject({ label: 'Intercom', hint: 'Which Echos the wall can call', ready: true });
  });

  test('the hub badge counts the new Echos; the note counts the ones Home Assistant still has', () => {
    const page: IntercomPage = {
      connected: true, set_up: true, max_on: 12,
      echos: [echo('notify.garage_announce', 'Garage', { on: false, new: true }), echo('notify.kitchen_announce', 'Kitchen'), echo('notify.office_announce', 'Office', { gone: true })],
    };
    expect(newEchos(page)).toBe(1);
    expect(newEchos(null)).toBe(0);
    expect(echoCount(page)).toBe("The wall's CALL button says a line on the Echos ticked here. Home Assistant has 2.");
    expect(echoCount({ ...page, echos: [echo('notify.kitchen_announce', 'Kitchen')] })).toBe("The wall's CALL button says a line on the Echos ticked here. Home Assistant has 1 Echo.");
  });
});
