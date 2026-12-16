import { describe, expect, test } from 'bun:test';
import { installTinyDom, TinyElement } from './fixtures/tiny-dom.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DinnerNeed, WallDinnerState } from '../client/src/api.ts';
import { DinnerWeek, NeedsRow } from '../client/src/wall/dinner/DinnerWeek.tsx';
import {
  PICKS_MAX, SUGGEST_MAX, WEEK_DAYS, addedWords, boardList, boardShopping, cookWords, dayShopping, dayTitle, dinnerPicks, dishDraft, editorTitle, needState,
  MORE_PX, PICK_GAP, needPages, needsNewestFirst, suggestNeeds, weekColumns,
} from '../client/src/wall/dinner/week.ts';

const STATE: WallDinnerState = {
  today: '2026-12-15',
  days: Array.from({ length: 8 }, (_, i) => ({
    day: `2026-12-${String(15 + i).padStart(2, '0')}`,
    dish: i === 0 ? 'Chicken tacos' : i === 3 ? 'Pizza night' : null,
    via: i === 0 ? 'wall' as const : i === 3 ? 'phone' as const : null,
    cook: null,
    needs: [],
  })),
  recent: ['pizza NIGHT', 'Shepherd\'s pie', 'Soup', 'Chili', 'Pot roast', 'Stir fry'],
  people: [{ id: 'usr_a', name: 'Alex' }, { id: 'usr_s', name: 'Sam' }],
};

const need = (name: string, listed = false): DinnerNeed => ({ name, norm: name.toLowerCase(), listed });
/** The board's sample week: tacos tonight with all on the list; spaghetti Wednesday with three to buy; pizza Friday sharing one thing. */
const BOARD: WallDinnerState = {
  ...STATE,
  days: STATE.days.map((day, i) => i === 0
    ? { ...day, cook: { kind: 'person', id: 'usr_s', name: 'Sam' }, needs: [need('Tortillas', true), need('Salsa', true)] }
    : i === 1 ? { ...day, dish: 'Spaghetti', via: 'wall', cook: { kind: 'together' }, needs: [need('Spaghetti'), need('Parmesan', true), need('Marinara sauce'), need('Garlic bread')] }
      : i === 3 ? { ...day, cook: { kind: 'out' }, needs: [need('garlic bread'), need('Mozzarella')] }
        : i === 7 ? { ...day, dish: 'Pot pie', via: 'wall', needs: [need('Pie crust')] }
          : day),
};

describe('the dinner week (approved mockup wall-next, frame C)', () => {
  test('seven columns, tonight first and marked, each with its date and dish or none', () => {
    const columns = weekColumns(STATE);
    expect(columns).toHaveLength(WEEK_DAYS);
    expect(columns[0]).toEqual({ day: '2026-12-15', name: 'Tonight', date: 'Dec 15', dish: 'Chicken tacos', today: true, cook: null, toBuy: 0, listed: 0 });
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
    const calls = {
      read: () => new Promise<WallDinnerState>(() => {}), set: async () => STATE, clear: async () => STATE,
      cook: async () => STATE, need: async () => STATE, forget: async () => STATE, shop: async () => STATE, shopAll: async () => STATE,
    };
    const html = renderToStaticMarkup(createElement(DinnerWeek, { onClose: () => {}, calls }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Dinner this week');
    expect(html).toContain('Reading the week…');
    expect(html).toContain('data-dinner="close"');
  });
});

describe('the dinner board (approved mockup dinner-board v1)', () => {
  test('each day says who cooks and how many of its things are to buy or on the list', () => {
    const columns = weekColumns(BOARD);
    expect(columns.slice(0, 4).map(({ cook, toBuy, listed }) => [cook?.kind ?? null, toBuy, listed])).toEqual([
      ['person', 0, 2], ['together', 3, 1], [null, 0, 0], ['out', 2, 0],
    ]);
    expect(cookWords({ kind: 'person', id: 'usr_s', name: 'Sam' })).toBe('Sam cooks');
    expect(cookWords({ kind: 'together' })).toBe('Everyone cooks');
    expect(cookWords({ kind: 'out' })).toBe('Eating out');
    expect(dayTitle('2026-12-15', '2026-12-15')).toBe('Tonight · Dec 15');
    expect(dayTitle('2026-12-19', '2026-12-15')).toBe('Saturday · Dec 19');
  });

  test('the week strip counts each missing thing once, only the board\'s seven days, and the dinners they are for', () => {
    expect(boardShopping(BOARD)).toEqual({ toBuy: ['Spaghetti', 'Marinara sauce', 'Garlic bread', 'Mozzarella'], dinners: 2, listed: 3 });
    expect(boardList(BOARD)).toEqual([
      { day: '2026-12-16', title: 'Wednesday · Dec 16', dish: 'Spaghetti', items: ['Spaghetti', 'Marinara sauce', 'Garlic bread'] },
      { day: '2026-12-18', title: 'Friday · Dec 18', dish: 'Pizza night', items: ['Mozzarella'] },
    ]);
    expect(boardShopping(STATE)).toEqual({ toBuy: [], dinners: 0, listed: 0 });
  });

  test('a day\'s things: to buy, on the list, or at home this time; the foot counts what its button adds', () => {
    const needs = BOARD.days[1]!.needs;
    const have = new Set(['garlic bread']);
    expect(needs.map((n) => needState(n, have))).toEqual(['buy', 'listed', 'buy', 'have']);
    expect(dayShopping(needs, have)).toEqual({ toBuy: 2, listed: 1, words: '2 to buy, 1 already on the list.' });
    expect(dayShopping(BOARD.days[0]!.needs, new Set()).words).toBe('Everything it needs is on the grocery list.');
    expect(dayShopping([], new Set()).words).toBe('Nothing to add to groceries.');
    expect(addedWords(3)).toBe('Added 3 to the grocery list');
    expect(addedWords(0)).toBe('All of it was on the grocery list already');
  });
});

describe('the dinner board sheet, driven', () => {
  test('a day opens its page; a cook is one tap; "have it" holds back a thing; Add sends the rest and says so', async () => {
    const dom = installTinyDom();
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const asked: unknown[][] = [];
      const shopped: WallDinnerState = { ...BOARD, added: 2 };
      const calls = {
        read: async () => BOARD,
        set: async () => BOARD,
        clear: async () => BOARD,
        cook: async (...args: unknown[]) => { asked.push(['cook', ...args]); return BOARD; },
        need: async () => BOARD,
        forget: async () => BOARD,
        shop: async (...args: unknown[]) => { asked.push(['shop', ...args]); return shopped; },
        shopAll: async () => { asked.push(['shopAll']); return shopped; },
      };
      const tap = async (element: TinyElement | null) => {
        expect(element).not.toBeNull();
        const props = Object.entries(element!).find(([key]) => key.startsWith('__reactProps$'))![1] as { onClick: () => void };
        await act(async () => { props.onClick(); });
        await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      };
      const root = createRoot(dom.container as unknown as HTMLElement);
      await act(async () => { root.render(createElement(DinnerWeek, { onClose: () => {}, calls })); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      const sheet = () => dom.container.querySelector('[role="dialog"]')!;
      expect(sheet().attributes.get('data-view')).toBe('week');
      expect(dom.container.querySelector('.wall-dinner-shop')!.textContent).toContain('4 to buy for 2 dinners');

      // Wednesday: Spaghetti, everyone cooks, three to buy.
      await tap(dom.container.querySelectorAll('.wall-dinner-day')[1]!);
      expect(sheet().attributes.get('data-view')).toBe('day');
      expect(dom.container.querySelector('.wall-dinner-cook[data-cook="together"]')!.attributes.get('aria-pressed')).toBe('true');
      await tap(dom.container.querySelector('.wall-dinner-cook[data-cook="usr_a"]'));
      await tap(dom.container.querySelector('.wall-dinner-cook[data-cook="together"]'));
      expect(asked).toEqual([['cook', '2026-12-16', { person: 'usr_a' }], ['cook', '2026-12-16', null]]);

      const items = () => dom.container.querySelectorAll('.wall-dinner-item[data-need]');
      expect(items().map((item) => item.attributes.get('data-need'))).toEqual(['buy', 'listed', 'buy', 'buy', 'new']);
      await tap(items()[3]!);
      expect(items()[3]!.attributes.get('data-need')).toBe('have');
      expect(dom.container.querySelector('[data-dinner="shop"]')!.textContent).toBe('Add 2 to groceries');
      await tap(dom.container.querySelector('[data-dinner="shop"]'));
      expect(asked.at(-1)).toEqual(['shop', '2026-12-16', ['garlic bread']]);
      expect(dom.container.querySelector('.wall-dinner-added')!.textContent).toBe('Added 2 to the grocery list');

      // Back to the week: "See them" lists by dinner, and Add all sends the board's.
      await tap(dom.container.querySelector('[data-dinner="back"]'));
      await tap(dom.container.querySelector('[data-dinner="see"]'));
      expect(sheet().attributes.get('data-view')).toBe('list');
      expect(dom.container.querySelectorAll('.wall-dinner-list-items').map((row) => row.textContent)).toEqual(['Spaghetti · Marinara sauce · Garlic bread', 'Mozzarella']);
      await tap(dom.container.querySelector('[data-dinner="shop-all"]'));
      expect(asked.at(-1)).toEqual(['shopAll']);
      expect(sheet().attributes.get('data-view')).toBe('week');

      // A day with no dinner opens the keyboard first.
      await tap(dom.container.querySelectorAll('.wall-dinner-day')[2]!);
      expect(sheet().attributes.get('data-view')).toBe('dish');
      await act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });
});

describe('suggestions on the item keyboard (approved mockup dinner-suggest)', () => {
  const BOUGHT = ['Bananas', 'Bacon', 'Basil', 'Black beans', 'Baking soda', 'Milk', 'Bagels', 'Baby spinach', 'Bay leaves', 'Kidney  beans'];

  test('names that start with what is typed come first, most used first, then a later word that does; the typed letters are marked', () => {
    expect(suggestNeeds(BOUGHT, 'ba', []).map(({ name }) => name)).toEqual(['Bananas', 'Bacon', 'Basil', 'Baking soda', 'Bagels', 'Baby spinach']);
    expect(SUGGEST_MAX).toBe(6);
    expect(suggestNeeds(BOUGHT, ' BE', [])).toEqual([
      { name: 'Black beans', at: 6, length: 2 },
      { name: 'Kidney beans', at: 7, length: 2 },
    ]);
    expect(suggestNeeds(BOUGHT, 'Mi', [])).toEqual([{ name: 'Milk', at: 0, length: 2 }]);
  });

  test('what the dinner needs already is left out; nothing typed or nothing like it suggests nothing', () => {
    expect(suggestNeeds(BOUGHT, 'Ba', [need('Basil'), need('Bacon', true)]).map(({ name }) => name)).toEqual(['Bananas', 'Baking soda', 'Bagels', 'Baby spinach', 'Bay leaves']);
    expect(suggestNeeds(BOUGHT, '   ', [])).toEqual([]);
    expect(suggestNeeds(BOUGHT, 'Za', [])).toEqual([]);
    expect(suggestNeeds(['Eggs', 'eggs', 'EGGS'], 'e', [])).toEqual([{ name: 'Eggs', at: 0, length: 1 }]);
  });

  test('the keyboard row shows what it needs newest first, so the thing just added is never cut off', () => {
    expect(needsNewestFirst([need('Spaghetti'), need('Basil')]).map(({ name }) => name)).toEqual(['Basil', 'Spaghetti']);
  });

  test('typing turns the row into names bought before; one tap adds one, clears the keyboard, and rings it first in the row', async () => {
    const dom = installTinyDom();
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const asked: unknown[][] = [];
      const board: WallDinnerState = { ...BOARD, bought: BOUGHT };
      const calls = {
        read: async () => board,
        set: async () => board,
        clear: async () => board,
        cook: async () => board,
        need: async (day: string, name: string) => {
          asked.push(['need', day, name]);
          return { ...board, days: board.days.map((entry) => entry.day === day ? { ...entry, needs: [...(entry.needs ?? []), need(name)] } : entry) };
        },
        forget: async () => board,
        shop: async () => board,
        shopAll: async () => board,
      };
      const tap = async (element: TinyElement | null) => {
        expect(element).not.toBeNull();
        const props = Object.entries(element!).find(([key]) => key.startsWith('__reactProps$'))![1] as { onClick: () => void };
        await act(async () => { props.onClick(); });
        await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      };
      const root = createRoot(dom.container as unknown as HTMLElement);
      await act(async () => { root.render(createElement(DinnerWeek, { onClose: () => {}, calls })); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      const row = () => dom.container.querySelector('.wall-dinner-picks')!;
      const chips = () => row().querySelectorAll('.wall-dinner-pick');

      // Wednesday's Spaghetti, then its item keyboard: nothing typed, the row is what it needs, newest first.
      await tap(dom.container.querySelectorAll('.wall-dinner-day')[1]!);
      await tap(dom.container.querySelector('[data-dinner="new-item"]'));
      expect(chips().map((chip) => chip.attributes.get('aria-label'))).toEqual(['Forget Garlic bread', 'Forget Marinara sauce', 'Forget Parmesan', 'Forget Spaghetti']);

      // "Ba": names bought before.
      await tap(dom.container.querySelector('[data-key="b"]'));
      await tap(dom.container.querySelector('[data-key="a"]'));
      expect(row().attributes.get('aria-label')).toBe('Bought before: tap one to add it');
      expect(chips().map((chip) => chip.attributes.get('aria-label'))).toEqual(['Add Bananas', 'Add Bacon', 'Add Basil', 'Add Baking soda', 'Add Bagels', 'Add Baby spinach']);
      expect(chips()[1]!.querySelector('b')!.textContent).toBe('Ba');

      await tap(chips()[1]!);
      expect(asked).toEqual([['need', '2026-12-16', 'Bacon']]);
      expect(dom.container.querySelector('.wall-dinner-field')!.textContent).toBe('Type one thing it needs');
      expect(chips()[0]!.attributes.get('aria-label')).toBe('Forget Bacon');
      expect(chips()[0]!.attributes.get('data-fresh')).toBe('true');

      // Nothing like "Zq": the row says so, and Add still takes it.
      await tap(dom.container.querySelector('[data-key="z"]'));
      await tap(dom.container.querySelector('[data-key="q"]'));
      expect(dom.container.querySelector('[data-dinner="no-suggestion"]')!.textContent).toContain('Nothing bought before starts with “Zq”');
      await tap(dom.container.querySelector('[data-dinner="add-item"]'));
      expect(asked.at(-1)).toEqual(['need', '2026-12-16', 'Zq']);
      await act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });
});

describe('long need lists on the item keyboard (approved mockup dinner-more)', () => {
  test('all on one turn when they fit whole; else as many as fit beside the more chip, every chip on exactly one turn', () => {
    expect(needPages([], 1720)).toEqual([[0, 0]]);
    expect(needPages([200, 200, 200], 1720)).toEqual([[0, 3]]);
    // Nine chips of 180 with gaps of 12 take 1716: they fit whole, no more chip.
    expect(needPages(Array(9).fill(180), 1716)).toEqual([[0, 9]]);
    // Ten take 1908. Beside the more chip there is 1720 - 288 - 12 = 1420: seven of 180 (1332) fit, an eighth (1524) does not.
    expect(MORE_PX).toBe(288);
    expect(PICK_GAP).toBe(12);
    expect(needPages(Array(10).fill(180), 1720)).toEqual([[0, 7], [7, 10]]);
    // A row not laid out yet has no width: one turn until it is measured.
    expect(needPages(Array(10).fill(180), 0)).toEqual([[0, 10]]);
    const eighteen = needPages(Array(18).fill(180), 1720);
    expect(eighteen).toEqual([[0, 7], [7, 14], [14, 18]]);
    // A chip wider than the room is still a turn of its own.
    expect(needPages([2000, 100], 1720)).toEqual([[0, 1], [1, 2]]);
  });

  test('the row shows what fits and "+N more", turns to the rest, then back; the chips off the turn cannot be tapped', async () => {
    const dom = installTinyDom();
    const proto = TinyElement.prototype as unknown as object;
    const sizes = { offsetWidth: Object.getOwnPropertyDescriptor(proto, 'offsetWidth')!, clientWidth: Object.getOwnPropertyDescriptor(proto, 'clientWidth')! };
    // Each chip 20 px a letter and 60 px of padding; the row the wall's 1720.
    Object.defineProperty(proto, 'offsetWidth', { configurable: true, get(this: TinyElement) { return this.textContent.length * 20 + 60; } });
    Object.defineProperty(proto, 'clientWidth', { configurable: true, get(this: TinyElement) { return this.attributes.get('class') === 'wall-dinner-picks' ? 1720 : 0; } });
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const forgot: string[] = [];
      const names = ['Basil', 'Breadcrumbs', 'Onion', 'Eggs', 'Garlic bread', 'Marinara sauce', 'Parmesan', 'Ground beef', 'Spaghetti'];
      const root = createRoot(dom.container as unknown as HTMLElement);
      await act(async () => {
        root.render(createElement(NeedsRow, { needs: names.map((name) => need(name)), fresh: '', busy: false, onForget: (name: string) => { forgot.push(name); } }));
      });
      const shown = () => dom.container.querySelectorAll('[data-dinner="forget"]').filter((chip) => !chip.attributes.has('data-off')).map((chip) => chip.attributes.get('aria-label'));
      const more = () => dom.container.querySelector('[data-dinner="more"]');
      const tap = async (element: TinyElement | null) => {
        expect(element).not.toBeNull();
        const props = Object.entries(element!).find(([key]) => key.startsWith('__reactProps$'))![1] as { onClick: () => void };
        await act(async () => { props.onClick(); });
      };
      // A chip's text is its name and " ✕": Basil 200, Breadcrumbs 320, Onion 200, Eggs 180, Garlic bread 340 take 1288
      // of the 1420 beside the more chip; Marinara sauce (380) does not fit after them.
      expect(shown()).toEqual(['Forget Basil', 'Forget Breadcrumbs', 'Forget Onion', 'Forget Eggs', 'Forget Garlic bread']);
      expect(more()!.textContent).toBe('+4 more');
      const off = dom.container.querySelectorAll('[data-off="true"]');
      expect(off.map((chip) => [chip.attributes.get('aria-hidden'), chip.attributes.get('tabindex')])).toEqual(Array(4).fill(['true', '-1']));
      await tap(more());
      expect(shown()).toEqual(['Forget Marinara sauce', 'Forget Parmesan', 'Forget Ground beef', 'Forget Spaghetti']);
      expect(more()!.textContent).toBe('‹ Back to the first');
      await tap(dom.container.querySelector('[aria-label="Forget Spaghetti"]'));
      expect(forgot).toEqual(['Spaghetti']);
      await tap(more());
      expect(shown()[0]).toBe('Forget Basil');
      // Few enough to fit: no more chip at all.
      await act(async () => {
        root.render(createElement(NeedsRow, { needs: names.slice(0, 3).map((name) => need(name)), fresh: '', busy: false, onForget: () => {} }));
      });
      expect(more()).toBeNull();
      expect(shown()).toHaveLength(3);
      await act(async () => { root.unmount(); });
    } finally {
      Object.defineProperty(proto, 'offsetWidth', sizes.offsetWidth);
      Object.defineProperty(proto, 'clientWidth', sizes.clientWidth);
      dom.restore();
    }
  });
});
