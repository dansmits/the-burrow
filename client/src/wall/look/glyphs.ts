/**
 * The look's graphics (approved mockup icons v3, 2026-12-15): one solid shape
 * per place on a 48 grid, drawn beside a button's words with no badge behind
 * it. Each look draws them in its own style (LookGlyph.tsx); where a look tells
 * its own story it swaps the shape too (the credits coin's C, Workshop's hex, Briar Rose's
 * castle, a season's coin). Static markup only: nothing here comes from a
 * person or the network.
 */

export const GLYPH_NAMES = ['day', 'family', 'house', 'koin', 'timer', 'note', 'dinner', 'countdown', 'intercom', 'lists'] as const;
export type GlyphName = (typeof GLYPH_NAMES)[number];

/** How a look draws its graphics: in its accent, as a hologram, in a cartoon line, or as a princess's. */
export type GlyphStyle = 'classic' | 'hud' | 'yard' | 'fairy';

/** The style a theme word draws in: Workshop, Backyard and Briar Rose have their own, every other look its accent. */
export function glyphStyle(theme: string | undefined): GlyphStyle {
  if (theme === 'workshop') return 'hud';
  if (theme === 'backyard') return 'yard';
  if (theme === 'fairytale') return 'fairy';
  return 'classic';
}

// `lg-line` is a stroke drawn in the shape's own paint (the speaker's waves, an ornament's hook).
const BASE: Record<GlyphName, string> = {
  day: '<rect x="15" y="9" width="4" height="8" rx="2"/><rect x="29" y="9" width="4" height="8" rx="2"/><path fill-rule="evenodd" d="M12 13h24a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V17a4 4 0 0 1 4-4zM11 21v15a1 1 0 0 0 1 1h24a1 1 0 0 0 1-1V21zM14 24h5v4h-5zM21.5 24h5v4h-5zM29 24h5v4h-5zM14 30.5h5v4h-5zM21.5 30.5h5v4h-5z"/>',
  family: '<circle cx="15" cy="16" r="5"/><circle cx="33" cy="16" r="5"/><circle cx="24" cy="21" r="4.2"/><path d="M6 37c0-6 4-11 9-11s9 5 9 11zM24 37c0-6 4-11 9-11s9 5 9 11z"/><path d="M16 40c0-5 3.6-9 8-9s8 4 8 9z"/>',
  house: '<path d="M24 7L5 23h5v17h10V30h8v10h10V23h5z"/><path d="M32 10h5v8l-5-4z"/>',
  koin: '<path fill-rule="evenodd" d="M24 8a16 16 0 1 1 0 32 16 16 0 0 1 0-32zm0 3.5a12.5 12.5 0 1 0 0 25 12.5 12.5 0 0 0 0-25z"/><path d="M30.3 18.7A8.2 8.2 0 1 0 30.3 29.3L27.7 27.1A4.8 4.8 0 1 1 27.7 20.9z"/>',
  timer: '<rect x="20" y="5" width="8" height="4" rx="1.5"/><rect x="22.5" y="8" width="3" height="4"/><path d="M34 11.5l2.8-2.8 2.8 2.8-2.8 2.8z"/><path fill-rule="evenodd" d="M24 12a15 15 0 1 1 0 30 15 15 0 0 1 0-30zm-1.6 6v10.2l7.3 4.2 1.6-2.7-5.7-3.3V18z"/>',
  note: '<path fill-rule="evenodd" d="M11 9h20l8 8v22a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2zm4 13v3h18v-3zm0 6v3h18v-3zm0 6v3h11v-3z"/><path d="M31 9v8h8z" opacity=".55"/>',
  dinner: '<path fill-rule="evenodd" d="M25 14a11 11 0 1 1 0 22 11 11 0 0 1 0-22zm0 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z"/><path d="M6 9h2v8h1.5V9h2v8H13V9h2v9a4 4 0 0 1-3 3.9V40H9V21.9A4 4 0 0 1 6 18z"/><path d="M42 9v31h-3V27h-3V16c0-4 3-7 6-7z"/>',
  countdown: '<path d="M12 6h24v4H12zM12 38h24v4H12z"/><path d="M15 10h18c0 8-6 11-6 14s6 6 6 14H15c0-8 6-11 6-14s-6-6-6-14z" opacity=".45"/><path d="M18 13h12c-.8 3.5-4 5.7-6 7-2-1.3-5.2-3.5-6-7zM17 37c1-3.5 4-5.5 7-6 3 .5 6 2.5 7 6z"/>',
  intercom: '<path d="M6 19h7l13-9v28l-13-9H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z"/><path class="lg-line" d="M31 17.5a8 8 0 0 1 0 13"/><path class="lg-line" d="M35.5 12.5a15 15 0 0 1 0 23"/>',
  // The LISTS button (approved mockup lists v1): a sheet with three ticked boxes and their lines.
  lists: '<path fill-rule="evenodd" d="M12 6h24a3 3 0 0 1 3 3v31a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zm2 8v6h6v-6zm1.5 1.5h3v3h-3zM14 23v6h6v-6zm0 9v6h6v-6zm9-16.5v3h11v-3zm0 9v3h11v-3zm0 9v3h8v-3z"/>',
};

const FAIRY: Partial<Record<GlyphName, string>> = {
  house: '<path d="M7 41V21l3.5-6 3.5 6v20zM34 41V21l3.5-6 3.5 6v20z"/><path fill-rule="evenodd" d="M14 41V25h20v16H27v-6a3 3 0 0 0-6 0v6z"/><path d="M18 25v-8l6-9 6 9v8z"/><path d="M24 8V3l5 2-5 2z"/>',
  koin: '<path d="M9 35l-2-17 9 7 8-13 8 13 9-7-2 17z"/><rect x="9" y="36" width="30" height="5" rx="1.5"/><circle cx="7" cy="17" r="2.4"/><circle cx="24" cy="10.5" r="2.4"/><circle cx="41" cy="17" r="2.4"/>',
  note: '<path fill-rule="evenodd" d="M7 14h34a2 2 0 0 1 2 2v20a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V16a2 2 0 0 1 2-2zm1.5 3.2L24 28.5l15.5-11.3V16h-31z"/><path class="lg-gem" d="M24 25.5c-1.5-2.5-6-2.1-6 1.2 0 2.9 4 5.3 6 7.3 2-2 6-4.4 6-7.3 0-3.3-4.5-3.7-6-1.2z"/>',
  countdown: '<path d="M24 7c-2.5 2-6 2.5-8 6-1.5 3 0 7 3 8.5 1.6.8 3.4 1 5 .5 1.6.5 3.4.3 5-.5 3-1.5 4.5-5.5 3-8.5-2-3.5-5.5-4-8-6z"/><path d="M22.5 23h3v19h-3z"/><path d="M22 34c-4 0-8-2-9.5-6 4-.5 8 1.5 9.5 4zM26 30c4 0 8-2 9.5-6-4-.5-8 1.5-9.5 4z"/>',
  family: '<path d="M6 30l3-14 8 7 7-12 7 12 8-7 3 14z"/><path d="M6 32h36v4H6z"/><circle class="lg-gem" cx="24" cy="25" r="2.6"/><circle class="lg-gem" cx="14" cy="27" r="1.8"/><circle class="lg-gem" cx="34" cy="27" r="1.8"/>',
  timer: BASE.countdown,
  dinner: '<path d="M14 6h20c0 10-4.5 16-10 16S14 16 14 6z"/><path d="M22.5 21h3v15h-3zM15 39c0-2 4-3.5 9-3.5s9 1.5 9 3.5z"/>',
};

const HUD: Partial<Record<GlyphName, string>> = {
  koin: '<path fill-rule="evenodd" d="M24 6l15.6 9v18L24 42 8.4 33V15zm0 5.5L13.2 17.7v12.6L24 36.5l10.8-6.2V17.7z"/><path d="M30.9 18.2A9 9 0 1 0 30.9 29.8L28.1 27.5A5.4 5.4 0 1 1 28.1 20.5z"/>',
  countdown: '<path fill-rule="evenodd" d="M24 6a18 18 0 1 1 0 36 18 18 0 0 1 0-36zm0 4a14 14 0 1 0 0 28 14 14 0 0 0 0-28z"/><path d="M24 12a12 12 0 0 1 10.4 6L24 24z"/><circle cx="24" cy="24" r="3"/>',
};

const petal = 'M24 11c2.5 3 2.5 6.5 0 9-2.5-2.5-2.5-6 0-9z';
/** A season's own coin in the accent looks: a blossom, a pumpkin, an ornament. */
const SEASON_KOIN: Record<string, string> = {
  spring: `<path d="${petal}"/>${[72, 144, 216, 288].map((a) => `<path d="${petal}" transform="rotate(${a} 24 24)"/>`).join('')}<path fill-rule="evenodd" d="M24 6a18 18 0 1 1 0 36 18 18 0 0 1 0-36zm0 3a15 15 0 1 0 0 30 15 15 0 0 0 0-30z"/><circle cx="24" cy="24" r="3.5"/>`,
  fall: '<path d="M24 12c-8 0-13 5.5-13 13s5.5 13 13 13 13-5.5 13-13-5-13-13-13z"/><path d="M10 15c4-6 24-6 28 0-3 3.5-25 3.5-28 0z" opacity=".7"/><path d="M22.5 7h3v6h-3z"/>',
  christmas: '<circle cx="24" cy="27" r="14"/><rect x="19.5" y="7" width="9" height="6" rx="1.5"/><path class="lg-line lg-thin" d="M22 7a2 2 0 0 1 4 0"/>',
};

/** The shape's markup for one place in one look. */
export function glyphShape(name: GlyphName, style: GlyphStyle, theme = 'base'): string {
  if (style === 'fairy') return FAIRY[name] ?? BASE[name];
  if (style === 'hud') return HUD[name] ?? BASE[name];
  if (style === 'classic' && name === 'koin') {
    const season = theme.startsWith('christmas') ? 'christmas' : theme;
    return SEASON_KOIN[season] ?? BASE.koin;
  }
  return BASE[name];
}

// ── the weather marks (approved mockup weather-marks v2, 2026-12-15) ─────────
// One shape per sky (weather/sky.ts names the mark), drawn by every look in its
// own style. Parts carry a class so a look may colour them: `lg-sun`, `lg-moon`,
// `lg-cloud` (`lg-cut` parts it from what is behind), `lg-fall` (rain, snow,
// stars), `lg-bolt`, and `lg-wind` / `lg-fog` lines.

export const WEATHER_NAMES = ['clear', 'clear-night', 'partly-cloudy', 'cloudy', 'fog', 'rain', 'snow', 'storm', 'wind'] as const;
export type WeatherName = (typeof WEATHER_NAMES)[number];

export function isWeatherName(name: string): name is WeatherName {
  return (WEATHER_NAMES as readonly string[]).includes(name);
}

const cloud = (dx: number, dy: number, cls = 'lg-cloud') =>
  `<path class="${cls}" transform="translate(${dx} ${dy})" d="M13 34h22a8 8 0 0 0 1.5-15.9A11 11 0 0 0 15 20a7 7 0 0 0-2 14z"/>`;
const rays = (cx: number, cy: number, r: number, n: number, len: number, w: number) =>
  Array.from({ length: n }, (_, i) => `<path d="M${cx - w} ${cy - r - 2}L${cx} ${cy - r - 2 - len}L${cx + w} ${cy - r - 2}z" transform="rotate(${(i * 360) / n} ${cx} ${cy})"/>`).join('');
/** A four-point star, for the night sky and Briar Rose's sparkle. */
export const starPath = (x: number, y: number, r: number) => {
  const k = 0.18 * r;
  return `M${x} ${y - r}C${x + k} ${y - k} ${x + k} ${y - k} ${x + r} ${y}C${x + k} ${y + k} ${x + k} ${y + k} ${x} ${y + r}C${x - k} ${y + k} ${x - k} ${y + k} ${x - r} ${y}C${x - k} ${y - k} ${x - k} ${y - k} ${x} ${y - r}z`;
};
const flake = (x: number, y: number) => [0, 60, 120].map((a) => `<path class="lg-line lg-thin lg-fall" d="M${x} ${y - 3.6}V${y + 3.6}" transform="rotate(${a} ${x} ${y})"/>`).join('');
const drop = (x: number, y: number) => `<path class="lg-fall" d="M${x} ${y}l2.6 4.4a3 3 0 1 1-5.2 0z"/>`;

const WEATHER: Record<WeatherName, string> = {
  clear: `<g class="lg-sun"><circle cx="24" cy="24" r="8.5"/>${rays(24, 24, 8.5, 8, 5.5, 2)}</g>`,
  'clear-night': `<path class="lg-moon" d="M29 7a17 17 0 1 0 12 28A14 14 0 0 1 29 7z"/><g class="lg-fall lg-star"><path d="${starPath(37, 13, 3.6)}"/><path d="${starPath(42, 22, 2.2)}"/></g>`,
  'partly-cloudy': `<g class="lg-sun"><circle cx="18" cy="17" r="7"/>${rays(18, 17, 7, 7, 4.5, 1.6)}</g>${cloud(1, 5, 'lg-cloud lg-cut')}`,
  cloudy: `<g class="lg-back" opacity=".85">${cloud(5, -7)}</g>${cloud(-2, 4, 'lg-cloud lg-cut')}`,
  fog: `${cloud(0, -6)}<path class="lg-line lg-fog" d="M9 34h26"/><path class="lg-line lg-fog" d="M14 40.5h25"/>`,
  rain: `${cloud(0, -5)}${drop(16, 33)}${drop(25, 34)}${drop(34, 33)}`,
  snow: `${cloud(0, -5)}${flake(15, 37)}${flake(24.5, 40)}${flake(34, 37)}`,
  storm: `${cloud(0, -6)}<path class="lg-bolt" d="M26 27l-8 10h5.5l-3.5 8 10-11.5h-5.5l3.5-6.5z"/>`,
  wind: '<path class="lg-line lg-wind" d="M6 19h22a5 5 0 1 0-5-5"/><path class="lg-line lg-wind" d="M6 27h30a5 5 0 1 1-5 5"/><path class="lg-line lg-wind" d="M6 35h15"/>',
};

/** A sky's mark: the same shape in every look; the look's style colours it. */
export function weatherShape(name: WeatherName): string {
  return WEATHER[name];
}
