/**
 * The kitchen wall never lets an answer asked for before a newer state was
 * shown replace that newer state, whatever order the answers land in (run ISA
 * burrow-wall-command-center, the review round after the grocery fix
 * 3147a924). Every test holds each request open on a promise the test
 * resolves, so the landing order is the test's, not the network's. No real
 * house control is reached: every command and read here is a fake.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAnswerOrder } from '../client/src/answer-order.ts';
import type { GroceryPanelState, MapDevice, MapPanelBlock, TasksBoard, TasksToday } from '../client/src/api.ts';
import { createWallTaskState } from '../client/src/screens/TasksWall.tsx';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { createPanelReader } from '../client/src/wall/home/reader.ts';
import { createWallGroceryList } from '../client/src/wall/views/WallDay.tsx';
import { runWallMedia } from '../client/src/wall/WallPage.tsx';

const SPEAKER = 'media_player.starter_kitchen';

function speaker(state: string): MapDevice {
  return {
    entity_id: SPEAKER, kind: 'media', room: 'Kitchen', floor: 1, x: 1, y: 1, hero: 0,
    room_x: null, room_y: null, display_name: 'Kitchen', state,
  } as MapDevice;
}

function panelWith(state: string): WallPanel {
  return { today: '2026-11-21', blocks: { map: { devices: [speaker(state)] } } } as unknown as WallPanel;
}

const speakerOn = (panel: WallPanel | null) => panel?.blocks.map?.devices.find((device) => device.entity_id === SPEAKER)?.state;

const flush = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };

/** A panel reader whose every load waits for the test to answer it, and the panel it puts on screen. */
function heldReader() {
  const answers: ((panel: WallPanel) => void)[] = [];
  const shown: WallPanel[] = [];
  const reader = createPanelReader({
    load: () => new Promise<WallPanel>((resolve) => { answers.push(resolve); }),
    apply: (panel) => { shown.push(panel); },
    now: () => 0,
  });
  return { reader, answers, shown, screen: () => shown.at(-1) ?? null };
}

/** The Music card's Play/Pause through the wall page's own flow; the card's patch lands on the same screen. */
function media(rig: ReturnType<typeof heldReader>, answer: () => Promise<unknown>) {
  const problems: string[] = [];
  const done = runWallMedia({
    command: answer as never,
    accepted: rig.reader.mark,
    showEntity: (entity) => {
      const current = rig.screen();
      if (!current?.blocks.map) return;
      rig.shown.push({ ...current, blocks: { ...current.blocks, map: { ...current.blocks.map, devices: current.blocks.map.devices.map((device) => device.entity_id === entity.entity_id ? entity : device) } } });
    },
    setBusy: () => {},
    setProblem: (message) => { problems.push(message); },
    reload: () => rig.reader.read(),
  });
  return { done, problems };
}

describe('the home board Music card (WallPage.tsx)', () => {
  test('a poll that went out while the speaker played never puts Playing back after a Pause the house accepted', async () => {
    const rig = heldReader();
    const first = rig.reader.read();
    rig.answers[0]!(panelWith('playing'));
    await first;
    expect(speakerOn(rig.screen())).toBe('playing');

    // The reviewer's order: a poll captures the speaker while it plays ...
    const poll = rig.reader.read();
    await flush();
    expect(rig.answers).toHaveLength(2);
    // ... Pause is tapped, the house accepts it and the card shows Paused ...
    const pause = media(rig, async () => ({ ok: true, entity: speaker('paused') }));
    await pause.done;
    expect(speakerOn(rig.screen())).toBe('paused');
    // ... then the earlier poll lands with its Playing snapshot.
    rig.answers[1]!(panelWith('playing'));
    await poll;
    expect(speakerOn(rig.screen())).toBe('paused');

    // The read asked after the command is shown, whatever it finds.
    await flush();
    expect(rig.answers).toHaveLength(3);
    const count = rig.shown.length;
    rig.answers[2]!(panelWith('paused'));
    await flush();
    expect(rig.shown).toHaveLength(count + 1);
    expect(speakerOn(rig.screen())).toBe('paused');
  });

  test('an accepted command with no speaker in its answer still keeps an older poll off the card', async () => {
    const rig = heldReader();
    const first = rig.reader.read();
    rig.answers[0]!(panelWith('playing'));
    await first;
    const poll = rig.reader.read();
    await flush();
    await media(rig, async () => ({ ok: true })).done;
    const count = rig.shown.length;
    rig.answers[1]!(panelWith('playing'));
    await poll;
    expect(rig.shown).toHaveLength(count);
    await flush();
    rig.answers[2]!(panelWith('paused'));
    await flush();
    expect(speakerOn(rig.screen())).toBe('paused');
  });

  test('a refused or failed command changes nothing in the house, so a poll already out is still shown', async () => {
    for (const answer of [async () => ({ ok: false, reason: 'busy', message: 'The speaker is busy.' }), async () => { throw new Error('The music would not answer.'); }]) {
      const rig = heldReader();
      const first = rig.reader.read();
      rig.answers[0]!(panelWith('paused'));
      await first;
      const poll = rig.reader.read();
      await flush();
      const run = media(rig, answer);
      await run.done;
      expect(run.problems.at(-1)).toMatch(/busy|would not answer/);
      rig.answers[1]!(panelWith('playing'));
      await poll;
      expect(speakerOn(rig.screen())).toBe('playing');
    }
  });

  test('the reader keeps hearing the house while it holds an old answer back', async () => {
    let at = 100;
    const answers: ((panel: WallPanel) => void)[] = [];
    const reader = createPanelReader({
      load: () => new Promise<WallPanel>((resolve) => { answers.push(resolve); }),
      apply: () => {},
      now: () => at,
    });
    const poll = reader.read();
    await flush();
    reader.mark();
    at = 200;
    answers[0]!(panelWith('playing'));
    await poll;
    expect(reader.heardAt()).toBe(200);
  });
});

/** A number on the page's answer-order count, as the panel reader gives the read it applies. */
const pageMoment = () => createAnswerOrder().ask();

/** A Family board snapshot: Maya's one task, done or not. */
function familyBoard(done: boolean): TasksBoard {
  return { lists: [{ id: 'u-maya', name: 'Maya', glyph: 'C', done: done ? 1 : 0, total: 1 }] } as unknown as TasksBoard;
}
const mayaDone = (board: TasksBoard | undefined) => (board as unknown as { lists: { done: number }[] } | undefined)?.lists[0]?.done;

/** The Family board's controller as TasksWall wires it, every read held until the test answers it. */
function familyRig(panelAsked: number) {
  const reads: { resolve: (board: TasksBoard) => void; reject: (error: Error) => void }[] = [];
  const shown: TasksBoard[] = [];
  const problems: string[] = [];
  const tasks = createWallTaskState<TasksBoard>({
    read: () => new Promise<TasksBoard>((resolve, reject) => { reads.push({ resolve, reject }); }),
    show: (board) => { shown.push(board); },
    problem: (message) => { problems.push(message); },
    live: () => true,
  }, panelAsked);
  return { tasks, reads, shown, problems, screen: () => shown.at(-1) };
}

describe('the Family board (TasksWall.tsx)', () => {
  test('a delayed poll that saw the task unchecked never undoes the tick the post-save panel refresh showed', async () => {
    const family = familyRig(pageMoment());
    const poll = family.tasks.read(); // the board's poll captures the unchecked task, and is slow
    family.tasks.mark(); // Maya ticks it off and the house saves it
    family.tasks.fromPanel(familyBoard(true), pageMoment()); // the post-save panel refresh reaches the board
    expect(mayaDone(family.screen())).toBe(1);
    family.reads[0]!.resolve(familyBoard(false)); // the delayed poll arrives
    await poll;
    expect(mayaDone(family.screen())).toBe(1);
  });

  test('a panel snapshot asked after the poll wins whichever lands first; one asked before it never replaces it', async () => {
    const family = familyRig(pageMoment());
    const poll = family.tasks.read();
    const laterPanel = pageMoment();
    family.tasks.fromPanel(familyBoard(true), laterPanel);
    family.reads[0]!.resolve(familyBoard(false));
    await poll;
    expect(mayaDone(family.screen())).toBe(1);

    const earlierPanel = pageMoment();
    const next = family.tasks.read();
    family.reads[1]!.resolve(familyBoard(false));
    await next;
    expect(mayaDone(family.screen())).toBe(0);
    family.tasks.fromPanel(familyBoard(true), earlierPanel); // asked before the poll that is showing
    expect(mayaDone(family.screen())).toBe(0);
  });

  test('a saved tick keeps every read already out off the board, even with no panel refresh behind it', async () => {
    const family = familyRig(pageMoment());
    const poll = family.tasks.read();
    family.tasks.mark();
    const count = family.shown.length;
    family.reads[0]!.resolve(familyBoard(false));
    await poll;
    expect(family.shown).toHaveLength(count);
    const after = family.tasks.read(); // the next read, asked after the save, is shown
    family.reads[1]!.resolve(familyBoard(true));
    await after;
    expect(mayaDone(family.screen())).toBe(1);
  });

  test('two of the board\'s own reads (the poll and the read when a list closes) land in either order and the newer stays', async () => {
    const family = familyRig(pageMoment());
    const poll = family.tasks.read();
    const closing = family.tasks.read(true);
    family.reads[1]!.resolve(familyBoard(true));
    await closing;
    family.reads[0]!.resolve(familyBoard(false));
    await poll;
    expect(mayaDone(family.screen())).toBe(1);
  });

  test('an older read failing after a newer answer writes no problem; the newest failing does, and a quiet one never does', async () => {
    const family = familyRig(pageMoment());
    const poll = family.tasks.read();
    family.tasks.fromPanel(familyBoard(true), pageMoment());
    family.reads[0]!.reject(new Error('offline'));
    await poll;
    expect(family.problems).toEqual([]);
    const quiet = family.tasks.read(true);
    family.reads[1]!.reject(new Error('offline'));
    await quiet;
    expect(family.problems).toEqual([]);
    const last = family.tasks.read();
    family.reads[2]!.reject(new Error('offline'));
    await last;
    expect(family.problems).toEqual(['offline']);
  });

  test('the wall hands the board the moment its panel read was asked', () => {
    const familyView = readFileSync(join(import.meta.dir, '../client/src/wall/views/WallFamily.tsx'), 'utf8');
    const host = readFileSync(join(import.meta.dir, '../client/src/wall/views/WallViewHost.tsx'), 'utf8');
    const wall = readFileSync(join(import.meta.dir, '../client/src/screens/TasksWall.tsx'), 'utf8');
    expect(host).toContain('<WallFamily panel={panel} panelAsked={panelAsked}');
    expect(familyView).toContain('initialAsked={panelAsked}');
    expect(wall).toContain('tasks.fromPanel(initial,initialAsked)');
    expect(wall).toContain('onMarked={()=>{tasks.mark();');
    // The board's reads all go through the ordered read; nothing else sets the board from a request.
    expect(wall).not.toMatch(/panelTasksToday\(\)\.then/);
  });
});

/** A girl's open list: one task, done or not. */
function openList(done: boolean): TasksToday {
  return { day: '2026-11-21', items: [{ id: 't1', done }] } as unknown as TasksToday;
}
const firstDone = (list: TasksToday | undefined) => (list as unknown as { items: { done: boolean }[] } | undefined)?.items[0]?.done;

/** OpenWallList's list state as TasksWall wires it: the same controller, every read held. */
function openListRig() {
  const reads: { resolve: (list: TasksToday) => void; reject: (error: Error) => void }[] = [];
  const shown: TasksToday[] = [];
  const list = createWallTaskState<TasksToday>({
    read: () => new Promise<TasksToday>((resolve, reject) => { reads.push({ resolve, reject }); }),
    show: (value) => { shown.push(value); },
    problem: () => {},
    live: () => true,
  }, 0);
  return { list, reads, shown, screen: () => shown.at(-1) };
}

describe('a girl\'s open list (OpenWallList, TasksWall.tsx)', () => {
  test('two list reads with no tick between them land in either order, and the older never replaces the newer', async () => {
    const open = openListRig();
    const poll = open.list.read(); // the 30-second poll
    const again = open.list.read(); // the read after a failed save, or the next poll while the first is slow
    open.reads[1]!.resolve(openList(true));
    await again;
    open.reads[0]!.resolve(openList(false));
    await poll;
    expect(firstDone(open.screen())).toBe(true);
  });

  test('a read out when a tick goes out never lands over the box while it saves, nor over the saved list', async () => {
    const open = openListRig();
    const before = open.list.read();
    open.list.mark(); // the tick's write goes out
    open.reads[0]!.resolve(openList(false));
    await before;
    expect(open.shown).toHaveLength(0);
    const during = open.list.read();
    open.list.mark(); // the save lands: the list as saved goes on screen
    open.shown.push(openList(true));
    open.reads[1]!.resolve(openList(false));
    await during;
    expect(firstDone(open.screen())).toBe(true);
  });

  test('the open list reads and writes only through its ordered state', () => {
    const wall = readFileSync(join(import.meta.dir, '../client/src/screens/TasksWall.tsx'), 'utf8');
    const openWallList = /export function OpenWallList[\s\S]*?\n}\n/.exec(wall)?.[0] ?? '';
    expect(openWallList.length).toBeGreaterThan(500);
    expect(openWallList).not.toContain('revision');
    expect(openWallList).toContain("createWallTaskState<TasksToday>({read:()=>requestNow.current<TasksToday>('/list')");
    expect(openWallList).toContain('write:()=>{list.mark();');
    expect(openWallList).toContain('landed:saved=>{if(active.current){list.mark();setToday(saved);');
    expect(openWallList.match(/setToday\(/g)).toHaveLength(1);
  });
});

describe('THE DAY\'s grocery list (WallDay.tsx, ISC-180)', () => {
  const empty = { needs: 0, items: [] } as unknown as GroceryPanelState;
  const eggs = { needs: 1, items: [{ id: 'g1', name: 'Eggs', qty_note: null }] } as unknown as GroceryPanelState;

  /** THE DAY's list with every read held open for the test: the lists it showed and its problem line. */
  function groceryRig(add: () => Promise<unknown> = async () => undefined) {
    const reads: { resolve: (state: GroceryPanelState) => void; reject: (error: Error) => void }[] = [];
    const shown: GroceryPanelState[] = [];
    let problem = '';
    const list = createWallGroceryList({
      read: () => new Promise<GroceryPanelState>((resolve, reject) => { reads.push({ resolve, reject }); }),
      add,
      show: (state) => { shown.push(state); },
      problem: (update) => { problem = update(problem); },
      clear: () => undefined,
      focus: () => undefined,
    });
    return { list, reads, shown, problem: () => problem };
  }

  test('a failed read takes its place in order: an older good answer landing after it neither clears the warning nor is drawn as current', async () => {
    const day = groceryRig();
    const slow = day.list.poll(); // saw the list while it was empty, and is slow
    await flush();
    const next = day.list.poll(); // an item is added elsewhere; the next minute's read fails
    await flush();
    day.reads[1]!.reject(new Error('offline'));
    await next;
    expect(day.problem()).toBe('The grocery list lost the house.');
    day.reads[0]!.resolve(empty); // the older read lands at last
    await slow;
    expect(day.problem()).toBe('The grocery list lost the house.');
    expect(day.shown).not.toContain(empty);
    // A read asked after the failure is newer than it: it is shown and clears the warning.
    const after = day.list.poll();
    await flush();
    day.reads[2]!.resolve(eggs);
    await after;
    expect(day.shown.at(-1)).toBe(eggs);
    expect(day.problem()).toBe('');
  });

  test('a failed read after an add\'s refresh went out: the older refresh landing after it is not drawn as current', async () => {
    const day = groceryRig();
    const add = day.list.add('Lemons'); // the add answers; its refresh goes out and is slow
    await flush();
    const poll = day.list.poll(); // the minute's read goes out after it, and fails
    await flush();
    day.reads[1]!.reject(new Error('offline'));
    await poll;
    day.reads[0]!.resolve(eggs);
    await add;
    expect(day.shown).not.toContain(eggs);
    expect(day.problem()).toBe('The grocery list lost the house.');
  });

  test('the newest good read clears the lost-the-house line whichever path asked for it: an add\'s own read after a poll failed while the add was out', async () => {
    const adds: (() => void)[] = [];
    const day = groceryRig(() => new Promise<void>((resolve) => { adds.push(resolve); }));
    const add = day.list.add('Eggs'); // submitted off the kiosk; the house has not answered the add yet
    await flush();
    const poll = day.list.poll(); // the minute's read goes out while the add waits, and fails
    await flush();
    day.reads[0]!.reject(new Error('offline'));
    await poll;
    expect(day.problem()).toBe('The grocery list lost the house.');
    adds[0]!(); // the house takes the add, and the add's own read goes out after it
    await flush();
    day.reads[1]!.resolve(eggs);
    await add;
    expect(day.shown.at(-1)).toBe(eggs);
    expect(day.problem()).toBe('');
  });
});
