/**
 * FAMILY's second page, TURNS · KOIN (approved mockup
 * var/mockup-family-page.html, frame A, 2026-12-15): in place of the verse
 * counts, typing and the Telly, the two things the children look up at the
 * wall.
 *
 * - Whose turn: every chore they take turns at (server/modules/tasks/turns-board.ts),
 *   who has it on its next due day and who has it after.
 * - Saving for: each child who earns Koin, her Koin and the thing she is saving
 *   for, with a bar that fills (server/modules/tasks/koin-goals.ts). Tapping her
 *   row opens her list with her PIN, where the shop's "Save for this" picks it.
 *
 * Both read the tasks block the wall already has, so the page asks for nothing
 * of its own. Each card holds a fixed number of rows, so the wall never scrolls.
 */
import type { TasksBoard, TasksTurn } from '../../api.ts';
import { TaskPersonMark, TaskPictureMark } from '../../screens/TaskMarks.tsx';
import { KitPicture } from '../kit/KitPicture.tsx';
import { shopPictureKey } from '../../../../shared/koin-shop.ts';
import './family-turns-koin.css';

/** Rows each card holds at 1920×1080 before it says how many more. */
export const TURN_ROWS = 5;
export const SAVER_ROWS = 4;
export const SHOP_STRIP = 3;

/** "+2 more turns · Set the table: Leo": what the turns card could not fit. */
export function moreTurnsWords(rows: readonly TasksTurn[], shown: number): string | null {
  const rest = rows.slice(shown);
  if (!rest.length) return null;
  const first = rest[0]!;
  return `+${rest.length} more ${rest.length === 1 ? 'turn' : 'turns'} · ${first.name}: ${first.now.name}`;
}

/** Under her goal's bar: how far, or that she can ask for it now. */
export function goalWords(more: number): string {
  return more <= 0 ? 'Ready to ask for!' : `${more} more to go`;
}

/** How full her bar is, 0 to 100. */
export function goalPercent(have: number, price: number): number {
  if (price <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((have * 100) / price)));
}

export function FamilyTurns({ turns }: { turns: readonly TasksTurn[] }) {
  const shown = turns.slice(0, TURN_ROWS);
  const more = moreTurnsWords(turns, TURN_ROWS);
  return (
    <section className="wall-card fp-card fp-turns" aria-label="Whose turn">
      <h2 className="wall-label">Whose turn <em>coming up</em></h2>
      {shown.length ? (
        <div className="fp-rows">
          {shown.map((turn) => (
            <div className="fp-turn" key={turn.task_id} data-turn={turn.task_id}>
              <span className="fp-pic"><TaskPictureMark picture={turn.picture} name={turn.name} size={96} /></span>
              <span className="fp-chore"><b>{turn.name}</b><small>{turn.repeat}</small></span>
              <span className="fp-who">
                <TaskPersonMark id={turn.now.id} name={turn.now.name} size={84} />
                <span><b>{turn.now.name}</b>{turn.next ? <small>then {turn.next.name}</small> : null}</span>
              </span>
            </div>
          ))}
        </div>
      ) : <p className="fp-empty">No chores take turns yet. On a phone, set a chore in Tasks to take turns between the kids.</p>}
      <p className="fp-foot">{more ?? 'Turns move on by themselves: a weekly chore each week, a daily one each day.'}</p>
    </section>
  );
}

export function FamilyKoin({ board, coinName, onPerson }: { board: TasksBoard | undefined; coinName: string; onPerson: (id: string) => void }) {
  const savers = (board?.lists ?? []).filter((list) => list.koin).slice(0, SAVER_ROWS);
  const shop = (board?.shop ?? []).slice(0, SHOP_STRIP);
  return (
    <section className="wall-card fp-card fp-koin" aria-label={`${coinName}: saving for`}>
      <h2 className="wall-label">{coinName} <em>saving for</em></h2>
      {savers.length ? (
        <div className="fp-rows">
          {savers.map((list) => {
            const have = list.koin!.balance;
            const goal = list.goal ?? null;
            const label = goal
              ? `${list.name}: ${have} ${coinName}, saving for ${goal.item.name}. ${goalWords(goal.more)}. Tap to open her list with her PIN`
              : `${list.name}: ${have} ${coinName}, no goal yet. Tap to open her list with her PIN and pick one in the shop`;
            return (
              <button type="button" className="fp-saver" key={list.id} data-saver={list.id} aria-label={label} onClick={() => onPerson(list.id)}>
                <TaskPersonMark id={list.id} name={list.name} size={84} />
                <span className="fp-name" aria-hidden="true"><b>{list.name}</b><small><em>{have}</em> {have === 1 ? 'credit' : 'credits'}</small></span>
                {goal ? (
                  <span className="fp-goal" aria-hidden="true">
                    <span className="fp-pic is-small"><KitPicture place="shop" name={shopPictureKey(goal.item.picture)} on="card" size={64} /></span>
                    <span className="fp-goal-words">
                      <b>{goal.item.name}</b>
                      <span className="fp-bar"><i style={{ width: `${goalPercent(goal.have, goal.item.price)}%` }} /></span>
                      <small data-ready={goal.more <= 0 ? '' : undefined}>{goalWords(goal.more)}</small>
                    </span>
                  </span>
                ) : (
                  <span className="fp-goal is-none" aria-hidden="true"><span className="fp-goal-words"><b>No goal yet</b><small>Tap your face to pick one</small></span></span>
                )}
              </button>
            );
          })}
        </div>
      ) : <p className="fp-empty">Nobody earns {coinName.toLowerCase()} yet. A parent turns it on in Settings › Tasks &amp; credits.</p>}
      {shop.length ? (
        <div className="fp-shop">
          <span className="fp-shop-lead">In the shop</span>
          {shop.map((item) => (
            <span className="fp-item" key={item.id}>
              <span className="fp-pic is-tiny" aria-hidden="true"><KitPicture place="shop" name={shopPictureKey(item.picture)} on="card" size={44} /></span>
              <span>{item.name}</span><b>{item.price}</b>
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
