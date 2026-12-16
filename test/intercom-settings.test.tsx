/**
 * Settings › The House › Intercom (approved mockup var/mockup-intercom-settings.html):
 * the page's words and its place in the hub. The server side is in
 * test/wall-intercom.test.tsx. Every room here is made up.
 */
import { describe, expect, test } from 'bun:test';
import { echoCount, newEchos, type IntercomPage } from '../client/src/screens/settings/IntercomSection.tsx';
import { SETTINGS_SECTIONS } from '../client/src/screens/settings/sections.tsx';

const echo = (entity_id: string, name: string, more: Partial<IntercomPage['echos'][number]> = {}) =>
  ({ entity_id, name, ha_name: `${name} Echo Announce`, on: true, new: false, gone: false, ...more });

describe('Settings › The House › Intercom', () => {
  test('it sits under The House, right after the devices on the wall', () => {
    const house = SETTINGS_SECTIONS.filter((section) => section.group === 'house').map((section) => section.id);
    expect(house.indexOf('intercom')).toBe(house.indexOf('house') + 1);
    expect(SETTINGS_SECTIONS.find((section) => section.id === 'intercom')).toMatchObject({ label: 'Intercom', hint: 'Which Echos the wall can call', ready: true });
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
