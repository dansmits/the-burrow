/**
 * Curated drawing color palettes and HSV <-> Hex math for the Note Board's
 * 12 quick swatches and full Color Picker sheet.
 */
import { NOTE_ERASER, NOTE_INKS, type NoteInkId, type NotePen } from './ink.ts';

/** Twelve one-tap swatches: the 5 classic Burrow inks plus 7 bright art colors. */
export const NOTE_QUICK_SWATCHES: readonly { id: NoteInkId | `#${string}`; label: string; hex: `#${string}`; token?: string }[] = [
  { id: 'black', label: 'Ink Black', hex: '#1f2422', token: '--kit-note-black' },
  { id: 'blue', label: 'Cobalt Blue', hex: '#1d4f91', token: '--kit-note-blue' },
  { id: 'red', label: 'Crimson Red', hex: '#a8232e', token: '--kit-note-red' },
  { id: 'green', label: 'Forest Green', hex: '#1f6b45', token: '--kit-note-green' },
  { id: 'gold', label: 'Warm Gold', hex: '#94700f', token: '--kit-note-gold' },
  { id: '#e06b20', label: 'Tangerine', hex: '#e06b20' },
  { id: '#6f3296', label: 'Royal Plum', hex: '#6f3296' },
  { id: '#d14784', label: 'Berry Pink', hex: '#d14784' },
  { id: '#2889cc', label: 'Sky Blue', hex: '#2889cc' },
  { id: '#13827d', label: 'Sea Teal', hex: '#13827d' },
  { id: '#784826', label: 'Chestnut', hex: '#784826' },
  { id: '#ffffff', label: 'Chalk White', hex: '#ffffff' },
];

/** Eighteen curated one-tap shades inside the expanded Color Picker sheet. */
export const NOTE_EXTRA_PALETTE: readonly `#${string}`[] = [
  '#e63946', '#f4a261', '#e9c46a', '#2a9d8f', '#264653', '#457b9d',
  '#ff6b6b', '#ffd166', '#06d6a0', '#118ab2', '#073b4c', '#8338ec',
  '#ff99c8', '#fcf6bd', '#d0f4de', '#a9def9', '#e4c1f9', '#adb5bd',
];

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [28, 42, 41];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export function hsvToHex(h: number, s: number, v: number): `#${string}` {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(1, Math.max(0, s));
  const val = Math.min(1, Math.max(0, v));
  const f = (n: number) => {
    const k = (n + hue / 60) % 6;
    return val - val * sat * Math.max(Math.min(k, 4 - k, 1), 0);
  };
  const byte = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${byte(f(5))}${byte(f(3))}${byte(f(1))}`;
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const [r, g, b] = hexToRgb(hex).map((n) => n / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** Human-readable name and hex for any NotePen colour (used in words beside colour swatches). */
export function penColorInfo(pen: NotePen): { label: string; hex: string } {
  if (pen === NOTE_ERASER) return { label: 'Eraser', hex: '' };
  const quick = NOTE_QUICK_SWATCHES.find((s) => s.id === pen || s.hex.toLowerCase() === pen.toLowerCase());
  if (quick) return { label: quick.label, hex: quick.hex };
  const classic = NOTE_INKS.find((i) => i.id === pen);
  if (classic) return { label: classic.label, hex: NOTE_QUICK_SWATCHES.find((s) => s.id === classic.id)?.hex ?? '#1d4f91' };
  return { label: 'Custom Color', hex: pen };
}
