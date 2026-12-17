/**
 * Look packs (docs/LOOK-PACKS.md): a household's own pictures, a few colours
 * and an assistant on top of a built-in look, installed on its own server and
 * never in git. These are the words both ends agree on: the picture slots, the
 * colours a pack may set, and the limits. The server holds a pack to them when
 * it installs one; the wall draws only what is here.
 */

/** Where a pack's pictures can go; an empty slot is the built-in look's drawing. */
export const PACK_ICON_NAMES = ['day', 'family', 'house', 'koin', 'timer', 'note', 'dinner', 'countdown', 'intercom', 'lists'] as const;
export const PACK_SLOTS = [
  'background.wall',
  'background.ambient',
  'character.corner',
  'character.dock',
  'assistant.core',
  'assistant.fairy1',
  'assistant.fairy2',
  'assistant.fairy3',
  ...PACK_ICON_NAMES.map((name) => `icons.${name}` as const),
] as const;
export type PackSlot = (typeof PACK_SLOTS)[number];

export function isPackSlot(raw: unknown): raw is PackSlot {
  return typeof raw === 'string' && (PACK_SLOTS as readonly string[]).includes(raw);
}

/** The colours a pack may set: the look's own colour tokens (design/tokens.css), nothing that moves a box. */
export const PACK_TOKENS = [
  '--bg', '--bg-2', '--surface', '--surface-2', '--surface-3', '--line', '--line-soft',
  '--ink', '--ink-2', '--ink-3', '--on-bg', '--on-bg-2', '--on-bg-3', '--on-accent', '--on-ok',
  '--accent', '--accent-ink', '--accent-2', '--gold', '--gold-ink', '--wall-foil', '--pat-door-1', '--pat-door-2',
] as const;
export type PackToken = (typeof PACK_TOKENS)[number];

/** The pairs a pack's colours must keep readable (4.5:1): card inks on the card, ground words on the ground. */
export const PACK_CONTRAST: readonly [PackToken, PackToken][] = [
  ['--ink', '--surface'], ['--ink-2', '--surface'], ['--accent-ink', '--surface'],
  ['--on-bg', '--bg'], ['--on-bg-2', '--bg'],
];

/** The orb a pack may ask for. */
export const PACK_ORBS = ['gold', 'hud', 'fairies'] as const;
export type PackOrb = (typeof PACK_ORBS)[number];

/** The limits: the zip, any one picture, and how many files a pack holds. */
export const PACK_MAX_BYTES = 25 * 1024 * 1024;
export const PACK_PICTURE_MAX_BYTES = 8 * 1024 * 1024;
export const PACK_MAX_FILES = 40;

/** A pack as the wall wears it: its colours, its assistant, and an address for each filled slot. */
export type WornPack = {
  id: string;
  name: string;
  base: string;
  tokens: Partial<Record<PackToken, string>>;
  assistant: { name?: string; orb?: PackOrb };
  pictures: Partial<Record<PackSlot, string>>;
};

/** A pack as Wall settings lists it. */
export type PackListing = {
  id: string;
  name: string;
  base: string;
  tokens: number;
  assistant: { name?: string; orb?: PackOrb };
  slots: PackSlot[];
  worn: boolean;
  installed_at: string;
};
