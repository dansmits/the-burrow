/**
 * The dinner week over the home board (approved mockup var/mockup-wall-next.html,
 * frame C, Dan 2026-12-15): the board that replaces the family's dry-erase
 * board. Seven days, tonight first; a tap on a day opens its line with the
 * wall's keyboard and one-tap picks (the family's usual dishes, then the ones
 * had lately). Anyone at the wall may write, as anyone may write on a board;
 * the house takes it only from its own network. It closes by itself after the
 * wall's idle wait and holds the wall from reloading while open.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type WallDinnerState } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import { DISH_MAX, dinnerPicks, dishDraft, editorTitle, weekColumns } from './week.ts';

type Calls = {
  read: () => Promise<WallDinnerState>;
  set: (day: string, dish: string) => Promise<WallDinnerState>;
  clear: (day: string) => Promise<WallDinnerState>;
};
const HOUSE: Calls = { read: api.panelDinner, set: api.panelDinnerSet, clear: api.panelDinnerClear };

export function DinnerWeek({ onClose, onChanged, calls = HOUSE }: { onClose: () => void; onChanged?: () => void; calls?: Calls }) {
  const [state, setState] = useState<WallDinnerState | null>(null);
  const [problem, setProblem] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(0);
  useWallHold(true, 'dinner week', touched);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (busy) return undefined;
    const id = setTimeout(() => close.current(), WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [touched, busy]);
  useEffect(() => {
    let live = true;
    calls.read()
      .then((next) => { if (live) setState(next); })
      .catch(() => { if (live) setProblem('The dinner week could not be read. Try again in a moment.'); });
    return () => { live = false; };
  }, [calls]);

  const open = (day: string) => {
    const dish = state?.days.find((entry) => entry.day === day)?.dish ?? '';
    setEditing(day);
    setDraft(dish);
    setProblem('');
  };
  const send = (write: () => Promise<WallDinnerState>) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    write()
      .then((next) => { setState(next); setEditing(null); onChanged?.(); })
      .catch(() => setProblem('The house did not take that. Try again in a moment.'))
      .finally(() => setBusy(false));
  };
  const day = editing;
  const saved = day ? state?.days.find((entry) => entry.day === day)?.dish ?? null : null;
  const dish = dishDraft(draft);

  return (
    <div className="wall-dinner-sheet" data-dinner="week" role="dialog" aria-modal="true" aria-label="Dinner this week">
      <button type="button" className="wall-dinner-backdrop" data-no-press="" aria-label="Close" onClick={onClose} />
      <div className="wall-dinner-card" data-editing={day ? 'true' : 'false'} onPointerDown={() => setTouched((n) => n + 1)}>
        {day && state ? (
          <>
            <div className="wall-dinner-head">
              <button type="button" className="wall-dinner-button" data-dinner="back" onClick={() => setEditing(null)}>‹ Week</button>
              <span className="wall-dinner-title">{editorTitle(day, state.today)}</span>
              {saved ? <button type="button" className="wall-dinner-button" data-dinner="clear" disabled={busy} onClick={() => send(() => calls.clear(day))}>Clear</button> : null}
              <button type="button" className="wall-dinner-button is-go" data-dinner="save" disabled={busy || !dish || dish === saved} onClick={() => send(() => calls.set(day, dish))}>Save</button>
            </div>
            <p className="wall-dinner-field" aria-live="polite">
              {draft ? <span>{draft}</span> : <span className="wall-dinner-hint">Type a dinner, or tap one below</span>}
              <i aria-hidden="true" />
            </p>
            <div className="wall-dinner-picks" role="group" aria-label="Dinners to pick">
              {dinnerPicks(state.recent).map((pick) => (
                <button key={pick} type="button" className="wall-dinner-pick" aria-pressed={dish.toLowerCase() === pick.toLowerCase()} onClick={() => setDraft(pick)}>{pick}</button>
              ))}
            </div>
            {problem ? <p className="wall-dinner-problem" role="alert">{problem}</p> : null}
            <Keyboard value={draft} onChange={setDraft} max={DISH_MAX} label="Keyboard for the dinner" />
          </>
        ) : (
          <>
            <div className="wall-dinner-head">
              <span className="wall-dinner-title">Dinner this week</span>
              <button type="button" className="wall-dinner-button" data-dinner="close" onClick={onClose}>Done</button>
            </div>
            <p className="wall-dinner-sub">Tap a day to write or change its dinner.</p>
            {problem ? <p className="wall-dinner-problem" role="alert">{problem}</p> : null}
            {state ? (
              <ol className="wall-dinner-week">
                {weekColumns(state).map((column) => (
                  <li key={column.day}>
                    <button
                      type="button"
                      className="wall-dinner-day"
                      data-today={column.today ? 'true' : 'false'}
                      data-empty={column.dish ? 'false' : 'true'}
                      aria-label={`${column.name}, ${column.date}: ${column.dish ?? 'no dinner yet'}. Change it`}
                      onClick={() => open(column.day)}
                    >
                      <b>{column.name}</b>
                      <small>{column.date}</small>
                      {column.dish ? <span className="wall-dinner-day-dish">{column.dish}</span> : <span className="wall-dinner-day-add">+ Add dinner</span>}
                    </button>
                  </li>
                ))}
              </ol>
            ) : problem ? null : <p className="wall-dinner-sub">Reading the week…</p>}
          </>
        )}
      </div>
    </div>
  );
}
