/**
 * The wall's page shell (run ISA burrow-wall-command-center): the one panel
 * reader, the host of the three doors, and the order of the stage's layers.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createAnswerOrder } from '../client/src/answer-order.ts';
import type { MapDevice, MapPanelBlock, TasksBoard } from '../client/src/api.ts';
import type { WallDoor, WallPanel, WallViewHostProps } from '../client/src/wall/contract.ts';
import { createPanelReader } from '../client/src/wall/home/reader.ts';
import { TASKS_COMPACT, tasksLayout } from '../client/src/wall/home/places.ts';
import { TasksCard } from '../client/src/wall/home/TasksCard.tsx';
import { WallViewHost } from '../client/src/wall/views/WallViewHost.tsx';
import { runWallMedia } from '../client/src/wall/WallPage.tsx';

const flush = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };

const ROOT = join(import.meta.dir, '..');
const source = (path: string) => readFileSync(join(ROOT, path), 'utf8');
/** The declarations of the one rule whose whole selector is `selector`, comments dropped. */
function rule(css: string, selector: string): string {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const at = bare.search(new RegExp(`(^|[}\\s])${escaped}\\s*\\{`));
  expect(at).toBeGreaterThanOrEqual(0);
  const open = bare.indexOf('{', at);
  return bare.slice(open + 1, bare.indexOf('}', open));
}
/** One property's value in a rule's declarations, or null. */
function prop(declarations: string, name: string): string | null {
  return new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+)`).exec(declarations)?.[1]?.trim() ?? null;
}

/** A tasks board with one girl who has done `done` of four. */
function tasksPanel(done: number): WallPanel {
  const items = [0, 1, 2, 3].map((i) => ({ id: `t${i}`, done: i < done })) as unknown as TasksBoard['lists'][number]['items'];
  return { today: '2026-11-22T15:00:00Z', blocks: { tasks: { day: '2026-11-22', current_part: 'morning', lists: [{ id: 'u-eli', name: 'Eli', glyph: '', items }] } } } as unknown as WallPanel;
}
const doneOf = (panel: WallPanel | undefined) => panel?.blocks.tasks?.lists[0]?.items.filter((item) => item.done).length;

describe('ISC-19 saved tick: the read after a save goes out at once', () => {
  test('saved tick: a reload asked while a poll is in flight reads now, shows its answer, and the older poll never replaces it', async () => {
    const answers: ((panel: WallPanel) => void)[] = [];
    const shown: WallPanel[] = [];
    const reader = createPanelReader({
      load: () => new Promise<WallPanel>((resolve) => { answers.push(resolve); }),
      apply: (panel) => { shown.push(panel); },
      now: () => 0,
    });
    // A poll goes out and is still waiting when Eli saves her last task.
    const poll = reader.read();
    await flush();
    expect(answers).toHaveLength(1);
    // The save asks for a read: it goes to the house now, not after the poll.
    const afterSave = reader.read();
    await flush();
    expect(answers).toHaveLength(2);
    answers[1]!(tasksPanel(4));
    await afterSave;
    expect(doneOf(shown.at(-1))).toBe(4);
    // The poll began before the save; its answer lands later and is not shown.
    answers[0]!(tasksPanel(3));
    await poll;
    expect(doneOf(shown.at(-1))).toBe(4);
    expect(shown).toHaveLength(1);
  });
});

describe('ISC-197 cold start: a door opened before the house has answered', () => {
  const host = (view: WallDoor, panel: WallPanel | null) =>
    renderToStaticMarkup(createElement(WallViewHost, { view, panel, reload: async () => {}, onHome: () => {}, focusPerson: null }));
  // What each door draws of its own once it is open: THE DAY's Month page and
  // THE HOUSE's Map read the house themselves; FAMILY's pages are its own.
  const OWN: Record<WallDoor, string> = { day: 'wall-month-body', family: 'wall-family', house: 'wall-house' };

  test('cold start: with no panel yet, every door opens its own screen and starts its own reads, never a loading line', () => {
    for (const view of ['day', 'family', 'house'] as const) {
      const html = host(view, null);
      expect(html).not.toContain('Reading the house');
      expect(html).toContain(OWN[view]);
    }
  });

  test('cold start: when the first panel arrives the same door shows it', () => {
    const html = host('family', tasksPanel(2));
    expect(html).toContain('Eli');
    expect(html).not.toContain('No task lists are on the wall today');
  });
});

describe('ISC-198 layers: nothing inside a door paints above Pat or a done card', () => {
  const zOf = (declarations: string): number | null => {
    const z = /z-index:\s*(-?\d+)/.exec(declarations);
    return z ? Number(z[1]) : null;
  };

  test('layers: the door host is its own stacking context with no z-index, under Pat (50) and the done card (120)', () => {
    const host = rule(source('client/src/wall/wall-views.css'), '.wall-view');
    // Layout or paint containment, or isolation, makes the host a stacking context: whatever z-index a screen
    // inside it uses is ordered inside the host, and the host paints at the stage's level 0.
    expect(host).toMatch(/\bcontain:\s*(layout|paint|strict|content)\b|\bisolation:\s*isolate\b/);
    expect(zOf(host)).toBeNull();
    expect(zOf(rule(source('client/src/wall/wall-pat.css'), '.wall-pat'))).toBe(50);
    expect(zOf(rule(source('client/src/wall/wall-timers.css'), '.wall-timer-done'))).toBe(120);
    // The timers' layer makes no stacking context of its own, so the done card's 120 counts on the stage.
    expect(zOf(rule(source('client/src/wall/wall-timers.css'), '.wall-timers'))).toBeNull();
  });

  test('layers: the hosted screens really reach above Pat, so the host is what keeps them under her', () => {
    // The Burrow's own screens a door hosts are styled in client/src/*.css; the highest stacking number there.
    const sheets = readdirSync(join(ROOT, 'client/src')).filter((name) => name.endsWith('.css'));
    expect(sheets.length).toBeGreaterThan(10);
    const numbers = sheets.flatMap((name) => [...source(`client/src/${name}`).matchAll(/z-index:\s*(\d+)/g)].map((m) => Number(m[1])));
    expect(Math.max(...numbers)).toBeGreaterThanOrEqual(100);
    expect(source('client/src/tasks.css')).toMatch(/\.tasks-overlay \{[^}]*z-index: 100;/);
  });

  test('layers: Pat and the timers are drawn on the stage after the door host, never inside it', () => {
    const page = source('client/src/wall/WallPage.tsx');
    const stage = page.slice(page.indexOf('data-wall="stage"'));
    const host = stage.indexOf('<WallViewHost');
    const pat = stage.indexOf('<PatLayer />');
    expect(host).toBeGreaterThan(0);
    expect(pat).toBeGreaterThan(host);
    expect(stage.indexOf('<TimersLayer')).toBeGreaterThan(pat);
    // The host closes itself (it has no closing tag and no children), so every layer written after it on the
    // stage, the memories viewer's and then Pat's and the timers', is its sibling and paints over it.
    expect(stage).not.toContain('</WallViewHost>');
    expect(stage.slice(host, pat)).toContain('/>');
  });
});

describe('ISC-17 tasks card: every roster up to twelve lists fits the bottom-right box (2026-12-15)', () => {
  const n = (value: string | null): number => {
    expect(value).not.toBeNull();
    return parseFloat(value!);
  };

  test('tasks card: its box, and its three layouts add up inside it from the stylesheet\'s own numbers', () => {
    const css = source('client/src/wall/wall.css');
    const card = rule(css, '.wall-tasks');
    expect([prop(card, 'left'), prop(card, 'top'), prop(card, 'width'), prop(card, 'height')]).toEqual(['1340px', '560px', '536px', '280px']);
    const [padY, padX] = prop(card, 'padding')!.split(/\s+/).map(parseFloat) as [number, number];
    const inside = n(prop(card, 'height')) - 2 * padY;
    const label = 28;
    // One row: ring 100, the count's ribbon (30 tall, 18 over the ring), name, balance place.
    const ring = n(prop(rule(css, '.wall-ring'), 'height'));
    const name = n(prop(rule(css, '.wall-girl b'), 'font-size'));
    const koinPlace = 46;
    const row = ring + (30 - 18) + 4 + name * n(prop(rule(css, '.wall-girl b'), 'line-height')) + 2 + koinPlace;
    expect(label + 8 + row).toBeLessThanOrEqual(inside);
    // ISC-3 for the row of up to four: a child's name at 32 px.
    expect(name).toBeGreaterThanOrEqual(32);
    // Five to twelve: four rows of 48 with three 4 px gaps under the label.
    const list = TASKS_COMPACT.list2;
    expect(label + 8 + 4 * list.row + 3 * list.gap).toBeLessThanOrEqual(inside);
    const LIST = '.wall-tasks:is([data-layout="list2"], [data-layout="list3"])';
    expect(prop(rule(css, `${LIST} .wall-girl`), 'height')).toBe(`${list.row}px`);
    expect(n(prop(rule(css, `${LIST} .wall-girl b`), 'font-size'))).toBeGreaterThanOrEqual(20);
    expect(n(prop(rule(css, `${LIST} .wall-girl-count`), 'font-size'))).toBeGreaterThanOrEqual(20);
    // Two columns hold a ring, a name and a balance place; three columns hold a ring and a name.
    const width = n(prop(card, 'width')) - 2 * padX;
    expect((width - 12) / 2).toBeGreaterThanOrEqual(list.ring + 8 + 70 + 8 + list.koinWidth);
    expect((width - 24) / 3).toBeGreaterThanOrEqual(TASKS_COMPACT.list3.ring + 8 + 100);
    expect(padX).toBeGreaterThan(0);
  });

  test('tasks card: the card names its layout from its lists', () => {
    const shape = (count: number) => {
      const lists = Array.from({ length: count }, (_, i) => ({ id: `u${i}`, name: `Girl ${i}`, glyph: '', items: [] }));
      const html = renderToStaticMarkup(createElement(TasksCard, { board: { day: '2026-11-22', current_part: 'morning', lists } as unknown as TasksBoard, onRing: () => {} }));
      return `${/data-layout="(\w+)"/.exec(html)?.[1]}:${/data-rows="(\d+)"/.exec(html)?.[1]}x${/data-across="(\d+)"/.exec(html)?.[1]}`;
    };
    expect([1, 4, 5, 8, 9, 12].map(shape)).toEqual(['row:1x1', 'row:1x4', 'list2:3x2', 'list2:4x2', 'list3:3x3', 'list3:4x3']);
    expect(tasksLayout(0)).toEqual({ kind: 'row', rows: 1, across: 1 });
  });
});
