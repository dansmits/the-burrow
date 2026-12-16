/**
 * Tonight's dinner at the foot of the home board's Today card (run ISA
 * wall-kit F10, ISC-92, ISC-93): lane D10's file, inside the
 * Today card's dinner place (home/places.ts, WALL_PLACES.dinner). A day with
 * no dinner set says nothing about dinner: the line draws nothing at all.
 *
 * The approved mockup (beats-1-home.html): the dinner mark, DINNER in spaced
 * gold capitals, then the dish in the card's ink, fitted from 32 px down to 24
 * px on one line and, when it is still too long, set on two lines at 24 px, as
 * the mockup's own fitTitle does and its fullest state shows. The server takes
 * 60 letters at most (DISH_MAX), which two lines hold, so a real dish is never
 * cut; the ellipsis is only the backstop past two lines. Before 2026-11-22
 * 18:50 the line cut a long dish at one line, which the pixel pass caught
 * against the mockup. The mark is
 * the look's graphic (LookGlyph, approved icons v3 2026-12-15)
 * for a cream card, in its 50 px box. The word
 * DINNER says what the line is, so nothing rests on the picture.
 */
import { LookGlyph } from '../look/LookGlyph.tsx';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GroceryDinner } from '../../api.ts';
import { DISH_SIZES, dinnerOn } from './dinner.ts';
import { CookMark, DinnerWeek } from './DinnerWeek.tsx';
import { cookWords } from './week.ts';
import './wall-dinner.css';

export const READY: boolean = true;

/** `day` is the header's house day, YYYY-MM-DD. */
export type DinnerLineProps = {
  dinner: GroceryDinner[] | undefined; day: string;
  /** A day's dinner was written or cleared: the wall reads the house again. */
  onChanged?: () => void;
};

/**
 * Steps the dish's type down until it fits its line, measured after layout and again once the fonts are in.
 * A dish too long for one line at the smallest step goes on two lines (`data-lines="2"`, wall-dinner.css).
 */
function useDishFit(dish: React.RefObject<HTMLElement | null>, text: string | null) {
  useLayoutEffect(() => {
    const element = dish.current;
    if (!element) return;
    const fit = () => {
      element.removeAttribute('data-lines');
      for (const size of DISH_SIZES) {
        element.style.fontSize = `${size}px`;
        if (element.scrollWidth <= element.clientWidth + 1) return;
      }
      element.setAttribute('data-lines', '2');
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [dish, text]);
}

/**
 * Since the dinner week (approved mockup wall-next, frame C, Dan 2026-12-15) the
 * line is always drawn while the grocery lane is on, and is a button: a tap opens
 * the week. A day with no dinner asks for one ("Plan dinner for the week"), as the
 * family's dry-erase board did; it never carries yesterday's (ISC-93 still holds).
 */
export function DinnerLine({ dinner, day, onChanged }: DinnerLineProps) {
  const dish = dinnerOn(dinner, day);
  // The dinner board (approved mockup dinner-board v1, frame F): tonight's cook's mark before THE WEEK ▸.
  const cook = dish && Array.isArray(dinner) ? dinner.find((entry) => entry.day === day)?.cook ?? null : null;
  const ref = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  useDishFit(ref, dish);
  if (!Array.isArray(dinner)) return null;
  return (
    <>
      <button
        type="button"
        className="wall-dinner"
        data-dinner={day}
        data-empty={dish ? 'false' : 'true'}
        aria-haspopup="dialog"
        aria-label={dish ? `Dinner tonight: ${dish}${cook ? `. ${cookWords(cook)}` : ''}. Open the week's dinners` : 'No dinner yet tonight. Plan dinner for the week'}
        onClick={(event) => setStage(event.currentTarget.closest<HTMLElement>('[data-wall="stage"]'))}
      >
        <span className="wall-dinner-mark" aria-hidden="true"><LookGlyph name="dinner" on="card" size={50} /></span>
        <span className="wall-dinner-word" aria-hidden="true">Dinner</span>
        {dish
          ? <b ref={ref} className="wall-dinner-dish" aria-hidden="true">{dish}</b>
          : <span className="wall-dinner-plan" aria-hidden="true">Plan dinner for the week</span>}
        {cook ? <span className="wall-dinner-cookmark" aria-hidden="true"><CookMark cook={cook} size="avatar" /></span> : null}
        <span className="wall-dinner-more" aria-hidden="true">{dish ? 'The week ▸' : '▸'}</span>
      </button>
      {stage ? createPortal(<DinnerWeek onClose={() => setStage(null)} onChanged={onChanged} />, stage) : null}
    </>
  );
}
