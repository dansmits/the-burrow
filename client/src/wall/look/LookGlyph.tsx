/**
 * One of the look's graphics (glyphs.ts), drawn in the look the house wears:
 * the accent looks fill it from their accent (on a card) or their gold (on the
 * ground); Workshop draws a translucent hologram with orb arcs; Backyard a
 * yellow shape in a navy line; Briar Rose the gown's pinks with a gold edge and
 * sparkles. A picture only (aria-hidden): the button around it says its job in
 * words. Its paints are its own (a per-graphic id), so it needs no sheet of
 * shared definitions anywhere on the page.
 */
import { createContext, useContext, useId, type CSSProperties } from 'react';
import { glyphShape, glyphStyle, type GlyphName, type GlyphStyle } from './glyphs.ts';
import { LookPackContext } from './pack.ts';
import './look-glyph.css';

/** The theme word the house wears; the wall provides it from its season, and everything else draws Everyday. */
/**
 * The looks that write the wall's two big words, the house name and the
 * assistant's, in a script face as their family wrote them (approved mockup
 * var/mockup-theme-fairytale.html): Briar Rose.
 */
export function scriptLook(theme: string | undefined): boolean {
  return theme === 'fairytale';
}

export const LookThemeContext = createContext<string>('base');

const SPARK = (x: number, y: number, r: number) => {
  const k = 0.15 * r;
  return `M${x} ${y - r}C${x + k} ${y - k} ${x + k} ${y - k} ${x + r} ${y}C${x + k} ${y + k} ${x + k} ${y + k} ${x} ${y + r}C${x - k} ${y + k} ${x - k} ${y + k} ${x - r} ${y}C${x - k} ${y - k} ${x - k} ${y - k} ${x} ${y - r}z`;
};

export function LookGlyph({ name, on, size, style, className }: {
  name: GlyphName;
  /** The cream card or the jewel ground: the accent looks draw differently on each. */
  on: 'card' | 'ground';
  /** A test's or a preview's own style; the wall reads its look. */
  style?: GlyphStyle;
  /** Its width and height in CSS px, when no rule of the place's own sets them. */
  size?: number;
  className?: string;
}) {
  const theme = useContext(LookThemeContext);
  // A worn look pack's own picture for this place stands in for the drawing (docs/LOOK-PACKS.md).
  const picture = useContext(LookPackContext)[`icons.${name}`];
  const drawn = style ?? glyphStyle(theme);
  const id = `lg${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const inner = { __html: glyphShape(name, drawn, theme) };
  const paint = { '--lg-paint': `url(#${id}f)` } as CSSProperties;
  const classes = ['look-glyph', className].filter(Boolean).join(' ');
  if (picture) {
    return <img className={`${classes} look-glyph-picture`} data-glyph={name} data-glyph-style="pack" src={picture} alt="" aria-hidden="true" width={size} height={size} draggable={false} />;
  }
  if (drawn === 'hud') {
    return (
      <svg className={classes} data-glyph={name} data-glyph-style="hud" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--glyph-holo-1)' }} />
            <stop offset=".55" style={{ stopColor: 'var(--glyph-holo-2)' }} />
            <stop offset="1" style={{ stopColor: 'var(--glyph-holo-3)' }} />
          </linearGradient>
          <filter id={`${id}g`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="1.1" result="b" />
            <feFlood style={{ floodColor: 'var(--glyph-holo-glow)', floodOpacity: 0.9 }} />
            <feComposite in2="b" operator="in" />
            <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <g className="lg-arc"><path d="M5 17A20.5 20.5 0 0 1 17 4.6" /><path d="M43 31A20.5 20.5 0 0 1 31 43.4" /></g>
        <circle className="lg-dot" cx="40" cy="8" r="1.1" /><circle className="lg-dot is-dim" cx="43.4" cy="12.4" r="1.1" /><circle className="lg-dot is-dim" cx="8" cy="40" r="1.1" />
        <g filter={`url(#${id}g)`}>
          <g className="lg-shape lg-holo" style={paint} transform="translate(4 4) scale(.8333)" dangerouslySetInnerHTML={inner} />
        </g>
      </svg>
    );
  }
  if (drawn === 'fairy') {
    return (
      <svg className={classes} data-glyph={name} data-glyph-style="fairy" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--glyph-gown-1)' }} />
            <stop offset=".5" style={{ stopColor: 'var(--glyph-gown-2)' }} />
            <stop offset="1" style={{ stopColor: 'var(--glyph-gown-3)' }} />
          </linearGradient>
          <linearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--glyph-trim-1)' }} />
            <stop offset=".45" style={{ stopColor: 'var(--glyph-trim-2)' }} />
            <stop offset=".7" style={{ stopColor: 'var(--glyph-trim-3)' }} />
            <stop offset="1" style={{ stopColor: 'var(--glyph-trim-4)' }} />
          </linearGradient>
          <filter id={`${id}s`} x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="1" stdDeviation=".8" style={{ floodColor: 'var(--glyph-gown-shadow)' }} />
          </filter>
        </defs>
        <g filter={`url(#${id}s)`}>
          <g className="lg-shape lg-gown" style={{ ...paint, '--lg-trim': `url(#${id}t)` } as CSSProperties} transform="translate(2 3) scale(.9167)" dangerouslySetInnerHTML={inner} />
        </g>
        <path className="lg-spark" style={{ fill: `url(#${id}t)` }} d={SPARK(41, 8, 4)} />
        <path className="lg-spark" style={{ fill: `url(#${id}t)` }} d={SPARK(6, 10, 2.4)} />
      </svg>
    );
  }
  if (drawn === 'yard') {
    return (
      <svg className={classes} data-glyph={name} data-glyph-style="yard" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
        <g className="lg-shape lg-yard" transform="translate(2 2) scale(.9167)" dangerouslySetInnerHTML={inner} />
      </svg>
    );
  }
  return (
    <svg className={classes} data-glyph={name} data-glyph-style="classic" data-on={on} viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: on === 'ground' ? 'var(--glyph-ground-hi)' : 'var(--glyph-card-hi)' }} />
          <stop offset="1" style={{ stopColor: on === 'ground' ? 'var(--glyph-ground-lo)' : 'var(--glyph-card-lo)' }} />
        </linearGradient>
      </defs>
      <g className="lg-shape" style={paint} transform="translate(2 2) scale(.9167)" dangerouslySetInnerHTML={inner} />
    </svg>
  );
}
