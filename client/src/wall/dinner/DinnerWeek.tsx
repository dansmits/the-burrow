/**
 * The dinner week over the home board (approved mockup var/mockup-wall-next.html,
 * frame C, Dan 2026-12-15): the board that replaces the family's dry-erase
 * board. Seven days, tonight first. Since the dinner board (approved mockup
 * var/mockup-dinner-board.html v1, Dan 2026-12-15) each day also says who
 * cooks and what its dish still needs, and a strip at the foot puts the whole
 * board's missing things on the grocery list in one tap.
 *
 * A tap on a day with a dinner opens its page: the dish (⌨ Change opens the
 * wall's keyboard with one-tap picks, as before), who cooks (one of the
 * family, everyone, or out), and what the dish needs, remembered by the dish's
 * name: + is to buy, ✓ is on the grocery list already, and a tap marks one
 * "have it" for this time only. A day with no dinner opens the keyboard first.
 * Anyone at the wall may write, as anyone may write on a board; the house
 * takes it only from its own network. It closes by itself after the wall's
 * idle wait and holds the wall from reloading while open.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, type DinnerCook, type DinnerCookChoice, type DinnerNeed, type WallDinnerState } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { LookGlyph } from '../look/LookGlyph.tsx';
import { FaceRing, FamilyRing, type FaceRingSize } from '../people/FaceRing.tsx';
import { useWallPerson } from '../people/faces.tsx';
import { PersonMark } from '../people/PersonMark.tsx';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import {
  ADDED_MS, DISH_MAX, FRESH_MS, NEEDS_MAX, addedWords, boardList, boardShopping, cookWords, dayShopping, dayTitle,
  dinnerPicks, dishDraft, editorTitle, needPages, needState, needsNewestFirst, suggestNeeds, weekColumns,
} from './week.ts';
import '../people/people.css';

type Calls = {
  read: () => Promise<WallDinnerState>;
  set: (day: string, dish: string) => Promise<WallDinnerState>;
  clear: (day: string) => Promise<WallDinnerState>;
  cook: (day: string, cook: DinnerCookChoice) => Promise<WallDinnerState>;
  need: (day: string, name: string) => Promise<WallDinnerState>;
  forget: (day: string, name: string) => Promise<WallDinnerState>;
  shop: (day: string, have: string[]) => Promise<WallDinnerState>;
  shopAll: () => Promise<WallDinnerState>;
};
const HOUSE: Calls = {
  read: api.panelDinner, set: api.panelDinnerSet, clear: api.panelDinnerClear, cook: api.panelDinnerCook,
  need: api.panelDinnerNeed, forget: api.panelDinnerForget, shop: api.panelDinnerShop, shopAll: api.panelDinnerShopAll,
};

/** Where the sheet is: the week, its shopping list, a day's page, or the keyboard for a dish or for a thing it needs. */
type View =
  | { kind: 'week' }
  | { kind: 'list' }
  | { kind: 'day'; day: string }
  | { kind: 'dish'; day: string }
  | { kind: 'item'; day: string };

/**
 * The item keyboard's row of what a dinner needs, newest first (approved mockup
 * var/mockup-dinner-more.html, 2026-12-15). The screen has room for one row:
 * when the chips do not all fit whole, it shows as many as fit and a chip that
 * says how many are left, which turns the row to the rest and, on the last
 * turn, back to the first. Chips off the turn keep their size, unseen, so the
 * row can measure them; it measures again whenever the list changes.
 */
export function NeedsRow({ needs, fresh, busy, onForget }: {
  needs: readonly DinnerNeed[]; fresh: string; busy: boolean; onForget: (name: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<[number, number][]>([[0, needs.length]]);
  const [turn, setTurn] = useState(0);
  const listed = needs.map((need) => need.norm).join('|');
  useLayoutEffect(() => {
    const box = row.current;
    if (!box) return;
    const widths = box.querySelectorAll<HTMLElement>('[data-dinner="forget"]');
    setPages(needPages([...widths].map((chip) => chip.offsetWidth || 0), box.clientWidth || 0));
    setTurn(0);
  }, [listed]);
  const at = Math.min(turn, pages.length - 1);
  const [start, end] = pages[at] ?? [0, needs.length];
  const last = at >= pages.length - 1;
  const left = Math.max(0, needs.length - end);
  return (
    <div className="wall-dinner-picks" role="group" aria-label="What it needs now: tap one to forget it" ref={row}>
      {needs.length === 0 ? <span className="wall-dinner-hint wall-dinner-picks-none">Each thing you add is remembered for this dinner.</span> : null}
      {needs.map((need, index) => {
        const off = index < start || index >= end;
        return (
          <button key={need.norm} type="button" className="wall-dinner-pick" data-dinner="forget" data-fresh={need.norm === fresh ? 'true' : undefined}
            data-off={off ? 'true' : undefined} aria-hidden={off || undefined} tabIndex={off ? -1 : undefined}
            aria-label={`Forget ${need.name}`} disabled={busy} onClick={() => onForget(need.name)}>
            {need.name} <span aria-hidden="true">✕</span>
          </button>
        );
      })}
      {pages.length > 1 ? (
        <button type="button" className="wall-dinner-pick wall-dinner-turn" data-dinner="more"
          aria-label={last ? 'Back to the first things it needs' : `${left} more things it needs`}
          onClick={() => setTurn(last ? 0 : at + 1)}>
          {last ? '‹ Back to the first' : `+${left} more`}
        </button>
      ) : null}
    </div>
  );
}

/** A cook's mark: the person's face or letter, the family's ring, or the dinner mark for eating out. */
export function CookMark({ cook, size }: { cook: DinnerCook; size: FaceRingSize }) {
  const known = useWallPerson(cook.kind === 'person' ? cook.id : '');
  if (cook.kind === 'together') return <FamilyRing size={size} />;
  if (cook.kind === 'out') {
    return (
      <span className="wall-kring wall-dinner-out" data-size={size} role="img" aria-label="Eating out">
        <LookGlyph name="dinner" on="card" size={size === 'avatar' ? 32 : 36} />
      </span>
    );
  }
  return known ? <PersonMark shape="event" id={cook.id} size={size} /> : <FaceRing person={{ name: cook.name }} size={size} />;
}

const sameCook = (cook: DinnerCook | null, choice: DinnerCookChoice) =>
  !!cook && (choice && typeof choice === 'object' ? cook.kind === 'person' && cook.id === choice.person : cook.kind === choice);

/**
 * Inside the LISTS sheet (approved mockup lists v1, frame C) the board draws
 * without its own card: the week fills the sheet's pane, and a day's page or a
 * keyboard asks the sheet for its whole card (`onWide`). The sheet holds the
 * wall and closes itself when idle, so the board does neither there.
 */
export type DinnerEmbed = { onWide: (wide: boolean) => void };

export function DinnerWeek({ onClose, onChanged, calls = HOUSE, embed }: { onClose: () => void; onChanged?: () => void; calls?: Calls; embed?: DinnerEmbed }) {
  const [state, setState] = useState<WallDinnerState | null>(null);
  const [problem, setProblem] = useState('');
  const [view, setView] = useState<View>({ kind: 'week' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(0);
  const [have, setHave] = useState<ReadonlySet<string>>(() => new Set());
  const [added, setAdded] = useState<string | null>(null);
  /** The thing just added on the item keyboard, ringed in the row for a moment (folded, as the server's norm). */
  const [fresh, setFresh] = useState('');
  useWallHold(!embed, 'dinner week', touched);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (busy || embed) return undefined;
    const id = setTimeout(() => close.current(), WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [touched, busy, embed]);
  useEffect(() => {
    let live = true;
    calls.read()
      .then((next) => { if (live) setState(next); })
      .catch(() => { if (live) setProblem('The dinner week could not be read. Try again in a moment.'); });
    return () => { live = false; };
  }, [calls]);
  useEffect(() => {
    if (!added) return undefined;
    const id = setTimeout(() => setAdded(null), ADDED_MS);
    return () => clearTimeout(id);
  }, [added]);
  useEffect(() => {
    if (!fresh) return undefined;
    const id = setTimeout(() => setFresh(''), FRESH_MS);
    return () => clearTimeout(id);
  }, [fresh]);

  const dayOf = (day: string) => state?.days.find((entry) => entry.day === day) ?? null;
  // "Have it" marks last while a day stays open (through its keyboards), and start over when another day is opened (openDay).
  const go = (next: View) => {
    setView(next);
    setProblem('');
  };
  const openDay = (day: string) => {
    const dish = dayOf(day)?.dish ?? null;
    setHave(new Set());
    if (dish) go({ kind: 'day', day });
    else { setDraft(''); go({ kind: 'dish', day }); }
  };
  const send = (write: () => Promise<WallDinnerState>, after?: (next: WallDinnerState) => void) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    write()
      .then((next) => { setState(next); after?.(next); onChanged?.(); })
      .catch(() => setProblem('The house did not take that. Try again in a moment.'))
      .finally(() => setBusy(false));
  };

  const shopping = state ? boardShopping(state) : null;

  const body = () => {
    if (!state) {
      return (
        <>
          <div className="wall-dinner-head">
            <span className="wall-dinner-title">Dinner this week</span>
            <button type="button" className="wall-dinner-button" data-dinner="close" onClick={onClose}>Done</button>
          </div>
          {problem ? <p className="wall-dinner-problem" role="alert">{problem}</p> : <p className="wall-dinner-sub">Reading the week…</p>}
        </>
      );
    }

    if (view.kind === 'dish') {
      const { day } = view;
      const saved = dayOf(day)?.dish ?? null;
      const dish = dishDraft(draft);
      return (
        <>
          <div className="wall-dinner-head">
            <button type="button" className="wall-dinner-button" data-dinner="back" onClick={() => go(saved ? { kind: 'day', day } : { kind: 'week' })}>‹ {saved ? 'Back' : 'Week'}</button>
            <span className="wall-dinner-title">{editorTitle(day, state.today)}</span>
            <button type="button" className="wall-dinner-button is-go" data-dinner="save" disabled={busy || !dish || dish === saved} onClick={() => send(() => calls.set(day, dish), () => go({ kind: 'day', day }))}>Save</button>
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
      );
    }

    if (view.kind === 'item') {
      const { day } = view;
      const entry = dayOf(day);
      const name = dishDraft(draft);
      const needs = entry?.needs ?? [];
      const full = needs.length >= NEEDS_MAX && !needs.some((need) => need.norm === name.toLowerCase());
      // Every value the taps need is read here, at render; the adds clear the keyboard and ring what they put in.
      const add = (thing: string) => send(() => calls.need(day, thing), () => { setDraft(''); setFresh(thing.toLowerCase()); });
      const suggestions = name ? suggestNeeds(state.bought ?? [], name, needs) : null;
      return (
        <>
          <div className="wall-dinner-head">
            <button type="button" className="wall-dinner-button" data-dinner="back" onClick={() => go({ kind: 'day', day })}>‹ Back</button>
            <span className="wall-dinner-title">What {entry?.dish ?? 'it'} needs</span>
            <button type="button" className="wall-dinner-button is-go" data-dinner="add-item" disabled={busy || !name || full} onClick={() => add(name)}>Add</button>
          </div>
          <p className="wall-dinner-field" aria-live="polite">
            {draft ? <span>{draft}</span> : <span className="wall-dinner-hint">{full ? `A dinner remembers ${NEEDS_MAX} things at most` : 'Type one thing it needs'}</span>}
            <i aria-hidden="true" />
          </p>
          {suggestions === null ? (
            <NeedsRow needs={needsNewestFirst(needs)} fresh={fresh} busy={busy} onForget={(name) => send(() => calls.forget(day, name))} />
          ) : (
            <div className="wall-dinner-picks" role="group" aria-label="Bought before: tap one to add it">
              {suggestions.length === 0 ? (
                <span className="wall-dinner-hint wall-dinner-picks-lead" data-dinner="no-suggestion">Nothing bought before starts with “{name}”. Keep typing, then tap Add.</span>
              ) : (
                <>
                  <span className="wall-dinner-hint wall-dinner-picks-lead" aria-hidden="true">Bought before</span>
                  {suggestions.map(({ name: thing, at, length }) => (
                    <button key={thing} type="button" className="wall-dinner-pick" data-dinner="suggest" aria-label={`Add ${thing}`} disabled={busy || full} onClick={() => add(thing)}>
                      <span className="wall-dinner-pick-plus" aria-hidden="true">+</span>
                      {thing.slice(0, at)}<b>{thing.slice(at, at + length)}</b>{thing.slice(at + length)}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
          {problem ? <p className="wall-dinner-problem" role="alert">{problem}</p> : null}
          <Keyboard value={draft} onChange={setDraft} max={DISH_MAX} label="Keyboard for what the dinner needs" />
        </>
      );
    }

    if (view.kind === 'day') {
      const { day } = view;
      const entry = dayOf(day);
      if (!entry?.dish) {
        return null;
      }
      const cookChoices: { key: string; choice: DinnerCookChoice; mark: DinnerCook; label: string }[] = [
        ...state.people.map((person) => ({ key: person.id, choice: { person: person.id }, mark: { kind: 'person', id: person.id, name: person.name } as DinnerCook, label: person.name })),
        { key: 'together', choice: 'together', mark: { kind: 'together' }, label: 'Together' },
        { key: 'out', choice: 'out', mark: { kind: 'out' }, label: 'Out' },
      ];
      const foot = dayShopping(entry.needs, have);
      return (
        <>
          <div className="wall-dinner-head">
            <button type="button" className="wall-dinner-button" data-dinner="back" onClick={() => go({ kind: 'week' })}>‹ Week</button>
            <span className="wall-dinner-title">{dayTitle(day, state.today)}</span>
            <button type="button" className="wall-dinner-button" data-dinner="clear" disabled={busy} onClick={() => send(() => calls.clear(day), () => go({ kind: 'week' }))}>Clear</button>
          </div>
          <div className="wall-dinner-dishrow">
            <b className="wall-dinner-dishname">{entry.dish}</b>
            <button type="button" className="wall-dinner-button" data-dinner="change" onClick={() => { setDraft(entry.dish ?? ''); go({ kind: 'dish', day }); }}>⌨ Change</button>
          </div>
          <p className="wall-dinner-label">Who cooks <span>optional · tap again to clear</span></p>
          <div className="wall-dinner-cooks" role="group" aria-label="Who cooks" style={{ gridTemplateColumns: `repeat(${cookChoices.length}, minmax(0, 1fr))` }}>
            {cookChoices.map(({ key, choice, mark, label }) => {
              const pressed = sameCook(entry.cook, choice);
              return (
                <button key={key} type="button" className="wall-dinner-cook" data-cook={key} aria-pressed={pressed} disabled={busy} onClick={() => send(() => calls.cook(day, pressed ? null : choice))}>
                  <CookMark cook={mark} size="small" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <p className="wall-dinner-label">What it needs <span>{entry.needs.length ? 'remembered for this dinner · tap what you have' : 'remembered for each dinner'}</span></p>
          {entry.needs.length ? (
            <div className="wall-dinner-items" role="group" aria-label="What it needs">
              {entry.needs.map((need) => {
                const at = needState(need, have);
                return (
                  <button
                    key={need.norm}
                    type="button"
                    className="wall-dinner-item"
                    data-need={at}
                    aria-label={at === 'buy' ? `${need.name}: to buy. Tap if you have it` : at === 'have' ? `${need.name}: have it. Tap to buy it` : `${need.name}: on the grocery list`}
                    disabled={at === 'listed'}
                    onClick={() => setHave((prev) => {
                      const next = new Set(prev);
                      if (next.has(need.norm)) next.delete(need.norm); else next.add(need.norm);
                      return next;
                    })}
                  >
                    <span className="wall-dinner-item-mark" aria-hidden="true">{at === 'buy' ? '+' : at === 'listed' ? '✓' : ''}</span>
                    <span className="wall-dinner-item-name">{need.name}</span>
                    {at === 'buy' ? null : <small>{at === 'listed' ? 'on the list' : 'have it'}</small>}
                  </button>
                );
              })}
              <button type="button" className="wall-dinner-item" data-need="new" data-dinner="new-item" onClick={() => { setDraft(''); go({ kind: 'item', day }); }}>
                <span className="wall-dinner-item-mark" aria-hidden="true">+</span>Add an item
              </button>
            </div>
          ) : (
            <div className="wall-dinner-none">
              <span>Nothing remembered for <b>{entry.dish}</b> yet.</span>
              <span>Add what it takes once, and the board remembers it the next time this dinner comes round.</span>
              <button type="button" className="wall-dinner-button" data-dinner="new-item" onClick={() => { setDraft(''); go({ kind: 'item', day }); }}>+ Add an item</button>
            </div>
          )}
          {problem ? <p className="wall-dinner-problem" role="alert">{problem}</p> : null}
          <div className="wall-dinner-foot" data-ok={foot.toBuy === 0 && foot.listed > 0 ? 'true' : 'false'}>
            <span className="wall-dinner-foot-words">{foot.toBuy === 0 && foot.listed > 0 ? '✓ ' : ''}{foot.words}</span>
            <button
              type="button"
              className="wall-dinner-button is-go"
              data-dinner="shop"
              disabled={busy || foot.toBuy === 0}
              onClick={() => send(() => calls.shop(day, [...have]), (next) => setAdded(addedWords(next.added ?? 0)))}
            >
              {foot.toBuy ? `Add ${foot.toBuy} to groceries` : foot.listed ? 'All on the list' : 'Add to groceries'}
            </button>
          </div>
        </>
      );
    }

    if (view.kind === 'list') {
      const groups = boardList(state);
      return (
        <>
          <div className="wall-dinner-head">
            <button type="button" className="wall-dinner-button" data-dinner="back" onClick={() => go({ kind: 'week' })}>‹ Week</button>
            <span className="wall-dinner-title">This week's shopping</span>
            <button type="button" className="wall-dinner-button is-go" data-dinner="shop-all" disabled={busy || !shopping?.toBuy.length} onClick={() => send(() => calls.shopAll(), (next) => { setAdded(addedWords(next.added ?? 0)); go({ kind: 'week' }); })}>
              {shopping?.toBuy.length ? `Add ${shopping.toBuy.length} to groceries` : 'All on the list'}
            </button>
          </div>
          <p className="wall-dinner-sub">Not on the grocery list yet, by dinner. Each thing shows once.</p>
          {problem ? <p className="wall-dinner-problem" role="alert">{problem}</p> : null}
          <ul className="wall-dinner-list">
            {groups.map((group) => (
              <li key={group.day}>
                <b>{group.title}</b>
                <span className="wall-dinner-list-dish">{group.dish}</span>
                <span className="wall-dinner-list-items">{group.items.join(' · ')}</span>
              </li>
            ))}
          </ul>
        </>
      );
    }

    return (
      <>
        <div className="wall-dinner-head">
          <span className="wall-dinner-title">Dinner this week</span>
          {embed ? null : <button type="button" className="wall-dinner-button" data-dinner="close" onClick={onClose}>Done</button>}
        </div>
        <p className="wall-dinner-sub">Tap a day to write its dinner, say who cooks, and what it needs.</p>
        {problem ? <p className="wall-dinner-problem" role="alert">{problem}</p> : null}
        <ol className="wall-dinner-week">
          {weekColumns(state).map((column) => (
            <li key={column.day}>
              <button
                type="button"
                className="wall-dinner-day"
                data-today={column.today ? 'true' : 'false'}
                data-empty={column.dish ? 'false' : 'true'}
                aria-label={`${column.name}, ${column.date}: ${column.dish ?? 'no dinner yet'}${column.cook ? `, ${cookWords(column.cook)}` : ''}. Open it`}
                onClick={() => openDay(column.day)}
              >
                <b>{column.name}</b>
                <small>{column.date}</small>
                {column.dish ? <span className="wall-dinner-day-dish">{column.dish}</span> : <span className="wall-dinner-day-add">+ Add dinner</span>}
                {column.dish ? (
                  <span className="wall-dinner-day-foot" aria-hidden="true">
                    {column.cook
                      ? <span className="wall-dinner-who"><CookMark cook={column.cook} size="avatar" /><span>{cookWords(column.cook)}</span></span>
                      : <span className="wall-dinner-who" data-none="true"><span className="wall-kring wall-dinner-nobody" data-size="avatar">?</span><span>Who cooks?</span></span>}
                    {column.toBuy
                      ? <span className="wall-dinner-needs"><b>{column.toBuy} to buy</b>{column.listed ? ` · ${column.listed} on the list` : ''}</span>
                      : column.listed ? <span className="wall-dinner-needs" data-ok="true">✓ All on the list</span> : null}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ol>
        <div className="wall-dinner-shop" data-ok={shopping && !shopping.toBuy.length && shopping.listed ? 'true' : 'false'}>
          <span className="wall-dinner-shop-word">{shopping?.toBuy.length || shopping?.listed ? 'This week' : 'Shopping'}</span>
          <span className="wall-dinner-shop-words">
            {shopping?.toBuy.length
              ? <>{shopping.toBuy.length} to buy for {shopping.dinners} {shopping.dinners === 1 ? 'dinner' : 'dinners'}{shopping.listed ? <i> · {shopping.listed} already on the list</i> : null}</>
              : shopping?.listed ? '✓ Everything the week needs is on the grocery list.'
                : <i>Say what a dinner needs and the board adds up the week.</i>}
          </span>
          {shopping?.toBuy.length ? (
            <>
              <button type="button" className="wall-dinner-button" data-dinner="see" onClick={() => go({ kind: 'list' })}>See them</button>
              <button type="button" className="wall-dinner-button is-go" data-dinner="shop-all" disabled={busy} onClick={() => send(() => calls.shopAll(), (next) => setAdded(addedWords(next.added ?? 0)))}>
                Add {shopping.toBuy.length} to groceries
              </button>
            </>
          ) : null}
        </div>
      </>
    );
  };

  // A day page whose dinner was cleared elsewhere goes back to the week.
  useEffect(() => {
    if (view.kind === 'day' && state && !state.days.find((entry) => entry.day === view.day)?.dish) setView({ kind: 'week' });
  }, [state, view]);

  const keyboard = view.kind === 'dish' || view.kind === 'item';
  const wide = view.kind !== 'week';
  const onWide = embed?.onWide;
  useEffect(() => { onWide?.(wide); }, [onWide, wide]);
  if (embed) {
    return (
      <div className="wall-dinner-embed" data-dinner="week" data-view={view.kind} data-editing={keyboard ? 'true' : 'false'}>
        {body()}
        {added ? <p className="wall-dinner-added" role="status">{added}</p> : null}
      </div>
    );
  }
  return (
    <div className="wall-dinner-sheet" data-dinner="week" data-view={view.kind} role="dialog" aria-modal="true" aria-label="Dinner this week">
      <button type="button" className="wall-dinner-backdrop" data-no-press="" aria-label="Close" onClick={onClose} />
      <div className="wall-dinner-card" data-editing={keyboard ? 'true' : 'false'} onPointerDown={() => setTouched((n) => n + 1)}>
        {body()}
      </div>
      {added ? <p className="wall-dinner-added" role="status">{added}</p> : null}
    </div>
  );
}
