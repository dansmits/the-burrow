/**
 * Which settings a test's clean environment clears: every BURROW_ one but the
 * family file. Tests read the tracked demo family (test/preload-family.ts sets
 * BURROW_FAMILY_CONFIG); clearing it too would hand the seed a house's own
 * data/family.local.json, where the demo's people do not exist.
 */
export function isolatedKey(key: string): boolean {
  return key.startsWith('BURROW_') && key !== 'BURROW_FAMILY_CONFIG';
}
