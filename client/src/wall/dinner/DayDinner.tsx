/**
 * One day's dinner on the Week page and the front page (run ISA
 * wall-kit F10, ISC-92): lane D10's file, imported by lanes C and F.
 *
 * It draws the word Dinner and the dish on one line in the type of the box it
 * sits in, `on` naming the ink scale (`card` on a cream card, `ground` on the
 * jewel ground), and ends a dish too long for its box in an ellipsis. A day
 * with no dinner draws nothing. The mark is
 * the look's graphic (LookGlyph, approved icons v3 2026-12-15)
 * for that same ground, in its 28 px box. A lane that lays
 * the dish out its own way (the front page's headline) reads it with `dinnerOn`.
 */
import { LookGlyph } from '../look/LookGlyph.tsx';
import type { GroceryDinner } from '../../api.ts';
import { dinnerOn } from './dinner.ts';
import './wall-dinner.css';

export const READY: boolean = true;

export type DayDinnerProps = { dinner: GroceryDinner[] | undefined; day: string; on: 'card' | 'ground' };

export function DayDinner({ dinner, day, on }: DayDinnerProps) {
  const dish = dinnerOn(dinner, day);
  if (!dish) return null;
  return (
    <span className="wall-day-dinner" data-on={on} data-dinner={day}>
      <span className="wall-day-dinner-mark" aria-hidden="true"><LookGlyph name="dinner" on={on} size={28} /></span>
      <span className="wall-day-dinner-word">Dinner</span>
      <span className="wall-day-dinner-dish">{dish}</span>
    </span>
  );
}
