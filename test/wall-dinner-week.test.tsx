import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WallDinnerState } from '../client/src/api.ts';
import { DinnerWeek } from '../client/src/wall/dinner/DinnerWeek.tsx';
import { PICKS_MAX, WEEK_DAYS, dinnerPicks, dishDraft, editorTitle, weekColumns } from '../client/src/wall/dinner/week.ts';

const STATE: WallDinnerState = {
  today: '2026-12-15',
  days: Array.from({ length: 8 }, (_, i) => ({
    day: `2026-12-${String(15 + i).padStart(2, '0')}`,
    dish: i === 0 ? 'Chicken tacos' : i === 3 ? 'Pizza night' : null,
    via: i === 0 ? 'wall' as const : i === 3 ? 'phone' as const : null,
  })),
  recent: ['pizza NIGHT', 'Shepherd\'s pie', 'Soup', 'Chili', 'Pot roast', 'Stir fry'],
};

describe('the dinner week (approved mockup wall-next, frame C)', () => {
  test('seven columns, tonight first and marked, each with its date and dish or none', () => {
    const columns = weekColumns(STATE);
    expect(columns).toHaveLength(WEEK_DAYS);
    expect(columns[0]).toEqual({ day: '2026-12-15', name: 'Tonight', date: 'Dec 15', dish: 'Chicken tacos', today: true });
    expect(columns.map((c) => c.name).slice(1, 4)).toEqual(['Wednesday', 'Thursday', 'Friday']);
    expect(columns[3]!.dish).toBe('Pizza night');
    expect(columns.filter((c) => c.today)).toHaveLength(1);
  });

  test('picks: the usual dishes, then the ones had lately, none twice whatever its case, eight at most', () => {
    const picks = dinnerPicks(STATE.recent);
    expect(picks.slice(0, 4)).toEqual(['Leftovers', 'Eating out', 'Pizza night', 'Tacos']);
    expect(picks).not.toContain('pizza NIGHT');
    expect(picks).toHaveLength(PICKS_MAX);
  });

  test('the dish is one line with its spaces folded; the editor names its day', () => {
    expect(dishDraft('  Pot   roast\n')).toBe('Pot roast');
    expect(dishDraft('x'.repeat(80))).toHaveLength(60);
    expect(editorTitle('2026-12-15', '2026-12-15')).toBe("Tonight's dinner");
    expect(editorTitle('2026-12-17', '2026-12-15')).toBe("Thursday's dinner");
  });

  test('the sheet opens as a dialog and reads the week before drawing it', () => {
    const calls = { read: () => new Promise<WallDinnerState>(() => {}), set: async () => STATE, clear: async () => STATE };
    const html = renderToStaticMarkup(createElement(DinnerWeek, { onClose: () => {}, calls }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Dinner this week');
    expect(html).toContain('Reading the week…');
    expect(html).toContain('data-dinner="close"');
  });
});
