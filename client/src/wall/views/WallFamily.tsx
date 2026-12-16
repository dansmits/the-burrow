/**
 * FAMILY (ISC-21, ISC-29, ISC-32): the tasks board for every child, ticking
 * behind each child's own PIN, then a second page, TURNS · KOIN (approved
 * mockup var/mockup-family-page.html, frame A): whose turn it is for the shared
 * chores, and what each child is saving their Koin for. It took the place of the
 * Remembrall counts, typing and the Telly, which stay on phones and the portal.
 * Two pages, so neither scrolls (ISC-2).
 *
 * The tasks board stays mounted on both pages, because it is also how the wall
 * hears Zone Mode: while a session runs or holds its ending the board is the
 * scoreboard, it takes the whole stage, and the bar and the second page step
 * aside (ISC-85), as the old page's `.is-zone` did.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { TasksWall } from '../../screens/TasksWall.tsx';
import { zoneWallScreen, type ZoneWallScreen } from '../../zone-mode.ts';
import type { WallPanel } from '../contract.ts';
import { FamilyKoin, FamilyTurns } from './FamilyTurnsKoin.tsx';
import { WallViewBar, type WallPage } from './WallViewBar.tsx';
import type { WallAutoView } from './auto-view.ts';

export const FAMILY_PAGES: readonly WallPage[] = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'turns', label: 'Turns · Koin' },
];

/**
 * The shell's Zone Mode reader while the wall runs it (useWallAutoView hands
 * it over): the one reader FAMILY's scoreboard draws from, so the scoreboard is
 * up as soon as the takeover is, however FAMILY was opened (ISC-192).
 */
let shellZone: WallAutoView | null = null;
export function shareWallZone(auto: WallAutoView | null): void { shellZone = auto; }
const noShell = () => () => {};

/** That reader as TasksWall takes one; null where no shell runs (a render outside the wall), and TasksWall reads for itself. */
function useWallZone() {
  const auto = shellZone;
  const reading = useSyncExternalStore(auto?.subscribe ?? noShell, () => auto?.reading() ?? null, () => auto?.reading() ?? null);
  return useMemo(() => (auto && reading ? { ...reading, refresh: () => { void auto.poll(); }, accept: auto.accept } : null), [auto, reading]);
}

export function WallFamily({
  panel,
  panelAsked = 0,
  reload,
  onHome,
  focusPerson,
}: {
  panel: WallPanel;
  /** When the read that brought `panel` was asked (answer-order.ts); the tasks board shows its snapshot only when it is the newer. */
  panelAsked?: number;
  reload: () => Promise<void>;
  onHome: () => void;
  focusPerson: string | null;
}) {
  const blocks = panel.blocks;
  const [page, setShownPage] = useState('tasks');
  // A child's row on TURNS · KOIN opens her list at her PIN, as a ring on the home board does. Leaving the
  // tasks page lets it go, so tapping the same child again opens her PIN again.
  const [tapped, setTapped] = useState<string | null>(null);
  // The ring the board was opened on, once its page was left: not opened again by coming back.
  const [left, setLeft] = useState<string | null>(null);
  const setPage = (next: string) => {
    if (next !== 'tasks') { setTapped(null); setLeft(focusPerson); }
    // TURNS · KOIN reads afresh as it opens, so a goal just picked in her shop is on it at once.
    if (next === 'turns') void reload();
    setShownPage(next);
  };
  const [zone, setZone] = useState<ZoneWallScreen['kind']>('normal');
  const reader = useWallZone();
  // A ring tap lands on her PIN, which lives on the tasks page.
  useEffect(() => { if (focusPerson) setPage('tasks'); }, [focusPerson]);
  // The scoreboard draws from the shell's reader, not from the panel's tasks block, so while that reader holds a session
  // the board mounts with no block too (the panel not answered yet, failed, or withheld as another day's); TasksWall then
  // reads the board itself and says what waits for it.
  const readerOn = reader !== null && zoneWallScreen(reader.view, Date.now() + reader.skew).kind !== 'normal';
  const board = Boolean(blocks.tasks) || readerOn;
  // What the mounted board last reported; an unmounted board reports nothing, so it holds no takeover.
  const kind = board ? zone : 'normal';
  const zoneOn = kind !== 'normal';
  const shown = zoneOn ? 'tasks' : page;
  // Off the tasks page no one is focused, so the next tap on a row (even the same child's) opens her PIN again.
  const focus = shown !== 'tasks' ? null : tapped ?? (focusPerson === left ? null : focusPerson);
  return (
    <div className={`wall-family${zoneOn ? ' is-zone' : ''}`} data-zone={kind}>
      {zoneOn ? null : <WallViewBar door="family" onHome={onHome} pages={FAMILY_PAGES} page={shown} onPage={setPage} />}
      <div className="wall-view-body wall-family-tasks" hidden={shown !== 'tasks'}>
        {board ? (
          <TasksWall
            initial={blocks.tasks}
            hosted
            zone={reader}
            initialAsked={panelAsked}
            focusPerson={focus}
            onTicked={() => { void reload(); }}
            onZoneScreen={setZone}
          />
        ) : <p className="wall-pane-empty">No task lists are on the wall today.</p>}
      </div>
      <div className="wall-view-body wall-family-turns" hidden={shown !== 'turns'}>
        <FamilyTurns turns={blocks.tasks?.turns ?? []} />
        <FamilyKoin
          board={blocks.tasks}
          coinName={panel.branding?.coinName?.trim() || 'Burrow Koin'}
          onPerson={(id) => { setTapped(id); setShownPage('tasks'); }}
        />
      </div>
    </div>
  );
}
