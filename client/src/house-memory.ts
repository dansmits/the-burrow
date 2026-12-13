/**
 * The house's own words, remembered by this browser between visits.
 *
 * The assistant's name and the wall title reach the client only with a read
 * from the house (the session, or /api/panel). A wall that has just booted can
 * draw its first frames before that read succeeds, for example while its
 * network is still coming up, and would show the built-in defaults (PAT, THE
 * BURROW) until it does. Each word the house sends is remembered here, and
 * that is what shows until the next read arrives. A browser that has never
 * heard from the house still shows the defaults.
 *
 * Storage that is missing or refuses (a private window, a test run) makes
 * every read come back empty and every write do nothing.
 */
const KEYS = {
  assistantName: 'burrow.house.assistantName',
  wallTitle: 'burrow.house.wallTitle',
  assistantOrb: 'burrow.house.assistantOrb',
} as const;

export type HouseWord = keyof typeof KEYS;

/** The longest word kept: past this, the remembered value is not the house's. */
const MAX_LENGTH = 40;

function storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}

/** What this browser last heard the house call this word, if anything. */
export function rememberedHouseWord(word: HouseWord): string | undefined {
  try {
    const value = storage()?.getItem(KEYS[word])?.trim();
    return value && value.length <= MAX_LENGTH ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Keep what the house just sent; a house that sends none forgets the word. */
export function rememberHouseWord(word: HouseWord, value: string | undefined | null): void {
  try {
    const kept = value?.trim();
    if (kept) storage()?.setItem(KEYS[word], kept);
    else storage()?.removeItem(KEYS[word]);
  } catch {
    /* storage refused: the next read from the house still brings the word */
  }
}

/**
 * The wall title to draw: the panel's when the wall holds one (even none,
 * which means the default), else what this browser last heard.
 */
export function wallTitleFor(panel: { branding?: { wallTitle?: string } } | null): string | undefined {
  return panel ? panel.branding?.wallTitle : rememberedHouseWord('wallTitle');
}
