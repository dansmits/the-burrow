import { describe, expect, test } from 'bun:test';
import type { CalendarEvent } from '../client/src/api.ts';
import { UPCOMING_BUDGET, UPCOMING_ROW_PX, dayWords, eventMark, upcomingCard } from '../client/src/wall/home/upcoming.ts';
import { WALL_CARDS } from '../client/src/wall/home/places.ts';

const FROM = '2026-12-15'; // a Tuesday

function ev(id: string, day: string, extra: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: `family:${id}`, feed: 'family', title: id, location: null, all_day: false,
    start: `${day}T15:00:00Z`, end: `${day}T16:00:00Z`, start_date: null, end_date: null,
    days: [day], start_label: '9:00 AM', end_label: '10:00 AM', ...extra,
  };
}

describe('UPCOMING EVENTS on the home board', () => {
  test('the card takes the middle column and Tasks the bottom-right box', () => {
    expect(WALL_CARDS.upcoming).toEqual({ left: 772, top: 152, width: 540, height: 688 });
    expect(WALL_CARDS.tasks).toEqual({ left: 1340, top: 560, width: 536, height: 280 });
    expect('verse' in WALL_CARDS).toBe(false);
  });

  test('days read Tomorrow, then the weekday, then a short date past this week', () => {
    expect(dayWords('2026-12-15', FROM)).toBe('Tomorrow');
    expect(dayWords('2026-12-17', FROM)).toBe('Thursday');
    expect(dayWords('2026-12-21', FROM)).toBe('Mon 21');
  });

  test('events group under their day, in the order the house sent them', () => {
    const model = upcomingCard([ev('a', '2026-12-15'), ev('b', '2026-12-15'), ev('c', '2026-12-17')], FROM);
    expect(model.rows.map((row) => row.kind === 'day' ? `# ${row.words}` : row.event.title)).toEqual(['# Tomorrow', 'a', 'b', '# Thursday', 'c']);
    expect(model.more).toBe(0);
  });

  test('a multi-day event that began before tomorrow is listed under tomorrow', () => {
    const model = upcomingCard([ev('trip', '2026-12-14', { all_day: true, days: ['2026-12-14', '2026-12-15'] })], FROM);
    expect(model.rows[0]).toEqual({ kind: 'day', day: '2026-12-15', words: 'Tomorrow' });
  });

  test('rows stop at the budget, never leave a heading alone, and count the rest', () => {
    const many = Array.from({ length: 12 }, (_, i) => ev(`e${i}`, `2026-12-${15 + (i % 6)}`));
    const model = upcomingCard(many, FROM);
    const used = model.rows.reduce((px, row) => px + UPCOMING_ROW_PX[row.kind], 0);
    expect(used).toBeLessThanOrEqual(UPCOMING_BUDGET);
    expect(model.rows.at(-1)?.kind).toBe('event');
    expect(model.more).toBe(12 - model.rows.filter((row) => row.kind === 'event').length);
    expect(model.more).toBeGreaterThan(0);
  });

  test('a ticked calendar brings its own colour; otherwise the feed\'s token', () => {
    expect(eventMark(ev('a', FROM, { calendar: { id: 'x', name: 'Amanda', color: '#f691b2' } }))).toBe('#f691b2');
    expect(eventMark(ev('a', FROM))).toBe('var(--cal-family)');
    expect(eventMark(ev('a', FROM, { feed: 'work' }))).toBe('var(--cal-work)');
  });
});
