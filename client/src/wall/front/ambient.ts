/**
 * The ambient screen's glance card and photographs (approved mockup
 * var/mockup-ambient.html, 2026-12-14): pure, with no DOM and no React, so
 * every rule is proven on made-up panels (test/wall-front-page.test.tsx).
 *
 * The glance card shows one thing from the board at a time and turns every
 * GLANCE_MS: what is next on the calendar, tonight's dinner, the nearest
 * countdown, the family's note and the kids' task rings. Each is offered only
 * when the board has it today; a day with none of them says so in one line.
 * A running timer takes the card over (AmbientView.tsx); that is drawn live,
 * not counted here.
 */
import type { CalendarCountdown, PensieveSlide } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { houseDay } from '../home/header.ts';
import { taskRings, type TaskRing } from '../home/tasks.ts';
import { photoShows, type PhotoFailures } from '../home/photo.ts';
import { dinnerOn } from '../dinner/dinner.ts';
import { comingCountdowns } from '../countdowns/countdowns.ts';
import { readNote, type NoteStroke } from '../note/ink.ts';
import { wallSlides } from '../../screens/PensieveWall.tsx';
import { calendarHeard, dayAhead, houseMinutes } from './front.ts';

/** The glance card turns to the next thing this often. */
export const GLANCE_MS = 9_000;
/** The photograph turns to the next this often. */
export const AMBIENT_PHOTO_MS = 30_000;
/** The cross-fade between two photographs. */
export const AMBIENT_FADE_MS = 2_000;
/** The words move a few pixels this often, so nothing stands in one place on the screen all day. */
export const DRIFT_MS = 3 * 60_000;
/** Where the words stand, in turn, in px from home. */
export const DRIFT_SPOTS: readonly (readonly [number, number])[] = [[0, 0], [10, -8], [-8, 6], [6, 10]];
/** From this house hour the photographs are dimmed a little for the evening kitchen. */
export const EVENING_FROM = 19;

export type Glance =
  | { kind: 'next'; time: string; title: string; now: boolean; then: string | null }
  | { kind: 'dinner'; dish: string }
  | { kind: 'countdown'; countdown: CalendarCountdown }
  | { kind: 'note'; strokes: readonly NoteStroke[] }
  | { kind: 'tasks'; rings: TaskRing[] }
  | { kind: 'quiet' };

/**
 * Everything the glance card can show today, in the order it turns through
 * them. While the wall has lost the house (`lost`), the calendar is left out
 * rather than shown stale; the rest is the panel the board itself reads.
 */
export function glances(panel: WallPanel | null | undefined, now: Date, lost: string | null): Glance[] {
  const blocks = panel?.blocks;
  const day = houseDay(now);
  const out: Glance[] = [];

  const calendar = blocks?.calendar;
  if (lost === null && calendarHeard(calendar, now)) {
    const ahead = dayAhead(calendar, now).rows;
    const first = ahead[0];
    if (first) {
      const second = ahead[1];
      out.push({
        kind: 'next',
        time: first.time,
        title: first.title,
        now: first.flag === 'Now' || first.flag === 'Happening now',
        then: second ? `${second.time ? `${second.time} · ` : ''}${second.title}` : null,
      });
    }
  }

  const dish = dinnerOn(blocks?.grocery?.dinner, day);
  if (dish) out.push({ kind: 'dinner', dish });

  const countdown = comingCountdowns(blocks?.calendar?.countdowns, day)[0];
  if (countdown) out.push({ kind: 'countdown', countdown });

  const strokes = readNote(blocks?.owlery?.note)?.strokes ?? [];
  if (strokes.length) out.push({ kind: 'note', strokes });

  const board = blocks?.tasks;
  const rings = board ? taskRings(board).filter((ring) => ring.total > 0) : [];
  if (rings.length) out.push({ kind: 'tasks', rings });

  return out.length ? out : [{ kind: 'quiet' }];
}

/** The glance on screen at `turn` (one turn every GLANCE_MS), and which dot is lit. */
export function glanceAt(list: readonly Glance[], turn: number): { glance: Glance; index: number } {
  const index = ((turn % list.length) + list.length) % list.length;
  return { glance: list[index]!, index };
}

/** The day's photographs the ambient screen may show: the panel's own Pensieve slides, never anything else. */
export function ambientSlides(panel: WallPanel | null | undefined): PensieveSlide[] {
  return wallSlides(panel?.blocks.pensieve);
}

/**
 * The photograph shown at `turn`: that turn's slide, or the next one after it
 * that has not just failed to load (photo.ts, the home card's rule). Null on a
 * day with no photographs, or when every one of them has failed just now.
 */
export function ambientPhoto(slides: readonly PensieveSlide[], turn: number, failures: PhotoFailures, now: number): PensieveSlide | null {
  if (!slides.length) return null;
  const at = ((turn % slides.length) + slides.length) % slides.length;
  for (let step = 0; step < slides.length; step++) {
    const slide = slides[(at + step) % slides.length]!;
    if (photoShows(slide.src, failures, now)) return slide;
  }
  return null;
}

/** True in the evening, house time, when the photographs are dimmed a little. */
export const isEvening = (now: Date) => houseMinutes(now) >= EVENING_FROM * 60;
