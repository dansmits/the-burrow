import type { CSSProperties } from 'react';
import type { TasksBoard } from '../../api.ts';
import { taskRings, tasksPartLine } from './tasks.ts';
import { tasksLayout, type WallPlaceId } from './places.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { KoinBadge } from '../koin/KoinBadge.tsx';

/**
 * TASKS on the home board: one ring per child, filled to how much she has done,
 * the count in words, a gold ring and "All done!" when she finishes (ISC-17,
 * ISC-18). A ring is a button: it opens her list behind her PIN (ISC-21).
 * No hooks here, so the card renders the same on the server and in a test.
 *
 * Since the approved mockup var/mockup-wall-next.html (frame A, 2026-12-15)
 * the card sits in the bottom-right box: one row of up to four rings with each
 * child's Burrow Koin under her name (lane G), or two rows of four smaller
 * rings without them. The countdown moved to UPCOMING EVENTS. With lane G on,
 * the balances take their room only while some girl on the board earns.
 */
export function TasksCard({ board, onRing, places = [] }: {
  board: TasksBoard | null | undefined;
  onRing: (id: string) => void;
  /** The board's places that are on. */
  places?: readonly WallPlaceId[];
}) {
  const rings = board ? taskRings(board) : [];
  // The bottom-right box (approved mockup var/mockup-wall-next.html, frame A): one row of up to four
  // with each child's coins under her name, or two rows of four smaller rings without them.
  const layout = tasksLayout(rings.length);
  const koin = places.includes('koin') && layout.kind !== 'list3' && Boolean(board?.lists.some((list) => list.koin));
  return (
    <section className="wall-card wall-tasks" data-wall-card="tasks" data-layout={layout.kind} data-rows={layout.rows} data-across={layout.across} data-koin={koin ? 'true' : undefined} aria-label="Tasks">
      <h2 className="wall-label">Tasks {board ? <em>{tasksPartLine(board)}</em> : null}</h2>
      {/* No board is not an empty board: the wall does not have today's (ISC-178), in FAMILY's words. */}
      {!board ? <p className="wall-tasks-none">No task lists are on the wall today</p> : rings.length === 0 ? <p className="wall-tasks-none">No task lists today</p> : (
        <div className="wall-girls">
          {rings.map((ring) => (
            <button
              key={ring.id}
              type="button"
              className="wall-girl"
              data-wall-ring={ring.id}
              data-done={ring.finished ? 'true' : 'false'}
              aria-label={`${ring.name}: ${ring.total === 0 ? 'nothing today' : ring.finished ? 'all done' : `${ring.words} tasks done`}. Open her list with her PIN`}
              onClick={() => onRing(ring.id)}
            >
              <span className="wall-ring" style={{ '--p': ring.finished ? 100 : ring.pct } as CSSProperties}><PersonMark shape="ring" id={ring.id} initial={ring.initial} /></span>
              <b>{ring.name}</b>
              <span className="wall-girl-count">{ring.words}</span>
              {koin ? <span className="wall-place" data-place="koin"><KoinBadge koin={board.lists.find((list) => list.id === ring.id)?.koin} name={ring.name} /></span> : null}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
