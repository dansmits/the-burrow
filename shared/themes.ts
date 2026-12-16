/**
 * The house's look: which theme the whole house wears (the kitchen wall and
 * every portal), chosen by a parent on Wall settings → Theme.
 *
 * "Automatic" follows the seasons by the house's calendar day; any other choice
 * holds one theme all year. Christmas comes in three looks (christmas.ts LOOKS),
 * and the house keeps which one it wears, for Automatic's December and for the
 * Christmas choice alike.
 */
import { DEFAULT_LOOK, LOOKS, type LookId, type SeasonPayload } from './christmas.ts';

export const HOUSE_THEME_CHOICES = ['auto', 'base', 'workshop', 'backyard', 'fairytale', 'spring', 'summer', 'fall', 'halloween', 'christmas'] as const;
export type HouseThemeChoice = (typeof HOUSE_THEME_CHOICES)[number];

/** The picker's words for each choice, in the order it shows them. */
export const HOUSE_THEME_OPTIONS: readonly { id: HouseThemeChoice; name: string; hint: string }[] = [
  { id: 'auto', name: 'Automatic', hint: 'Spring Mar–May, Summer Jun–Aug, Fall Sep–Nov with Halloween Oct 15–31, Christmas in December, Everyday in Jan–Feb.' },
  { id: 'base', name: 'Everyday', hint: 'Deep teal, cream cards and gold keylines. The Burrow as it ships.' },
  { id: 'workshop', name: 'Workshop', hint: "An inventor's lab: dark glass, cyan HUD lines, red and gold. Turns on the HUD orb." },
  { id: 'backyard', name: 'Backyard', hint: 'A sunny afternoon: sky blue, warm cream, orange and grass green.' },
  { id: 'fairytale', name: 'Briar Rose', hint: 'A fairytale evening after the pink gown: plum and stars, blush cards, rose and gold. Turns on the three-fairy orb.' },
  { id: 'spring', name: 'Spring', hint: 'Leaf green, blossom pink and fresh cream, with drifting petals.' },
  { id: 'summer', name: 'Summer', hint: 'Ocean blue, sandy cream, sunshine and coral, with a sun in the corner.' },
  { id: 'fall', name: 'Fall', hint: 'Chestnut, parchment, amber and burnt orange, with falling leaves.' },
  { id: 'halloween', name: 'Halloween', hint: 'Aubergine and pumpkin, all year round.' },
  { id: 'christmas', name: 'Christmas', hint: 'Fireside red, Evergreen or Gingerbread, all year round.' },
];

export type HouseLook = { choice: HouseThemeChoice; christmasLook: LookId };

/** A house that has never chosen wears Everyday, as the Burrow always has. */
export const DEFAULT_HOUSE_LOOK: HouseLook = { choice: 'base', christmasLook: DEFAULT_LOOK };

export function isHouseThemeChoice(raw: unknown): raw is HouseThemeChoice {
  return typeof raw === 'string' && (HOUSE_THEME_CHOICES as readonly string[]).includes(raw);
}

export function isChristmasLook(raw: unknown): raw is LookId {
  return typeof raw === 'string' && LOOKS.some((look) => look.id === raw);
}

/** The season a house day (YYYY-MM-DD) falls in, for Automatic. */
export function seasonOfDay(day: string): 'base' | 'spring' | 'summer' | 'fall' | 'halloween' | 'christmas' {
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  if (month === 12) return 'christmas';
  if (month === 10 && date >= 15) return 'halloween';
  if (month >= 9 && month <= 11) return 'fall';
  if (month >= 6) return 'summer';
  if (month >= 3) return 'spring';
  return 'base';
}

/** What the house wears on a house day: the season's name and the `data-theme` word. */
export function houseSeasonOn(look: HouseLook, day: string): SeasonPayload {
  const name = look.choice === 'auto' ? seasonOfDay(day) : look.choice;
  if (name === 'christmas') {
    const theme = LOOKS.find((entry) => entry.id === look.christmasLook)?.theme ?? 'christmas';
    return { name, theme };
  }
  return { name, theme: name };
}
