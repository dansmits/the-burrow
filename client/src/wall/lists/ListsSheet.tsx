/**
 * LISTS (approved mockup var/mockup-lists.html v1, Dan 2026-12-16): the
 * header's button and the sheet it opens. The rail on the left holds
 * Groceries and Dinner this week first, then the family's own lists (the six
 * most recently used) and + New list; the pane on the right is the one picked.
 *
 * A tap checks a thing off. It stays, struck through, until "Clear checked",
 * so a mis-tap is one more tap to undo. On Groceries a checked thing is done
 * at once on the phones too; the sheet keeps showing it struck through while
 * it is open. Dinner this week is the dinner board itself: its day pages and
 * keyboards take the whole card. + Add, + New list and Rename open the wall's
 * keyboard over the whole card.
 *
 * Anyone at the wall may write, as on the grocery list and the dinner board;
 * the house takes it only from its own network. The sheet holds the wall
 * from reloading while open and closes itself after the wall's idle wait.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, type GroceryPanelItem, type GroceryPanelState, type ListsState, type ListView } from '../../api.ts';
import { DinnerWeek } from '../dinner/DinnerWeek.tsx';
import { useWallHold } from '../hold.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { LookGlyph } from '../look/LookGlyph.tsx';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import {
  TOAST_MS, cleanName, groceryFoot, groceryRows, listSub, newListPicks, pageOf, railCount, type GroceryRow,
} from './lists.ts';
import './wall-lists.css';

/** The longest list name and item the house takes (server/modules/lists/store.ts). */
const LIST_NAME_MAX = 40;
const ITEM_MAX = 60;
/** How often the open sheet reads the house again. */
const REREAD_MS = 30_000;

export type ListsCalls = {
  groceries: () => Promise<GroceryPanelState>;
  groceryAdd: (name: string) => Promise<unknown>;
  groceryDone: (id: string) => Promise<GroceryPanelState>;
  groceryUndo: (id: string) => Promise<GroceryPanelState>;
  read: () => Promise<ListsState>;
  create: (name: string, mark: string) => Promise<ListsState>;
  change: (id: string, change: { name?: string; mark?: string }) => Promise<ListsState>;
  remove: (id: string) => Promise<ListsState>;
  add: (id: string, name: string) => Promise<ListsState>;
  check: (itemId: string, done: boolean) => Promise<ListsState>;
  clear: (id: string) => Promise<ListsState>;
  uncheck: (id: string) => Promise<ListsState>;
};
const HOUSE: ListsCalls = {
  groceries: api.panelGroceryState,
  groceryAdd: (name) => api.panelAddGroceryItem(name),
  groceryDone: api.panelGroceryDone,
  groceryUndo: api.panelGroceryUndo,
  read: api.panelLists,
  create: api.panelListsCreate,
  change: api.panelListsChange,
  remove: api.panelListsDelete,
  add: api.panelListsAdd,
  check: api.panelListsCheck,
  clear: api.panelListsClear,
  uncheck: api.panelListsUncheck,
};

/** What the header knows from the panel block: the grocery count and the week's planned dinners. */
export type ListsCounts = { needs: number; dinners: number };

/**
 * The header's LISTS button: the wide pill with its words, or 80 by 80 while
 * timers run. Its count is what is left on Groceries, hidden at none.
 */
export function ListsButton({ counts, compact, onChanged, calls }: {
  counts: ListsCounts; compact: boolean; onChanged?: () => void; calls?: ListsCalls;
}) {
  const [stage, setStage] = useState<HTMLElement | null>(null);
  const label = counts.needs ? `Lists: ${counts.needs} on the grocery list` : 'Lists';
  return (
    <>
      <button
        type="button"
        className="wall-lists-button"
        data-lists="open"
        data-compact={compact ? 'true' : 'false'}
        aria-haspopup="dialog"
        aria-label={label}
        onClick={(event) => setStage(event.currentTarget.closest<HTMLElement>('[data-wall="stage"]'))}
      >
        <LookGlyph name="lists" on="ground" size={40} />
        {compact ? null : <b>LISTS</b>}
        {counts.needs ? <span className="wall-lists-count" aria-hidden="true">{counts.needs > 99 ? '99+' : counts.needs}</span> : null}
      </button>
      {stage ? createPortal(<ListsSheet dinners={counts.dinners} onClose={() => setStage(null)} onChanged={onChanged} calls={calls} />, stage) : null}
    </>
  );
}

type Tab = { kind: 'groceries' } | { kind: 'dinner' } | { kind: 'list'; id: string };
/** What covers the pane or the card: the keyboard for a thing, a new list or a name, a list's menu, or deleting it. */
type Mode = null | { kind: 'add' } | { kind: 'new' } | { kind: 'rename' } | { kind: 'menu' } | { kind: 'delete' };

export function ListsSheet({ onClose, onChanged, dinners = 0, calls = HOUSE }: {
  onClose: () => void; onChanged?: () => void; dinners?: number; calls?: ListsCalls;
}) {
  const [tab, setTab] = useState<Tab>({ kind: 'groceries' });
  const [mode, setMode] = useState<Mode>(null);
  const [groceries, setGroceries] = useState<GroceryPanelState | null>(null);
  const [checked, setChecked] = useState<GroceryPanelItem[]>([]);
  const [lists, setLists] = useState<ListsState | null>(null);
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState('');
  const [mark, setMark] = useState('📝');
  const [added, setAdded] = useState<string[]>([]);
  const [wide, setWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [touched, setTouched] = useState(0);
  useWallHold(true, 'lists', touched);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (busy) return undefined;
    const id = setTimeout(() => close.current(), WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [touched, busy]);
  // Read on opening, again on each tab picked, and every half minute, so a phone's change shows here too.
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    calls.groceries().then((next) => { if (live) setGroceries(next); }).catch(() => { if (live) setProblem('The grocery list could not be read. Try again in a moment.'); });
    calls.read().then((next) => { if (live) setLists(next); }).catch(() => { if (live) setProblem('The lists could not be read. Try again in a moment.'); });
    return () => { live = false; };
  }, [calls, asked]);
  useEffect(() => {
    const id = setInterval(() => setAsked((n) => n + 1), REREAD_MS);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(id);
  }, [toast]);

  const current: ListView | null = tab.kind === 'list' ? lists?.lists.find((list) => list.id === tab.id) ?? null : null;
  // A list deleted or pushed off the rail elsewhere: back to Groceries.
  useEffect(() => {
    if (tab.kind === 'list' && lists && !lists.lists.some((list) => list.id === tab.id)) { setTab({ kind: 'groceries' }); setMode(null); }
  }, [lists, tab]);

  const pick = (next: Tab) => {
    setAsked((n) => n + 1);
    setTab(next);
    setMode(null);
    setPage(0);
    setProblem('');
    if (next.kind !== 'dinner') setWide(false);
  };
  const send = <T,>(write: () => Promise<T>, after: (next: T) => void) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    write()
      .then((next) => { after(next); onChanged?.(); })
      .catch((error: unknown) => setProblem(error instanceof Error && error.message ? error.message : 'The house did not take that. Try again in a moment.'))
      .finally(() => setBusy(false));
  };
  const openKeyboard = (next: Mode, text = '') => { setDraft(text); setAdded([]); setProblem(''); setMode(next); };

  // ── the keyboard screens, over the whole card ─────────────────────────────
  const keyboardScreen = () => {
    if (mode?.kind === 'add') {
      const into = tab.kind === 'list' ? current?.name ?? 'the list' : 'Groceries';
      const name = cleanName(draft);
      const add = () => {
        if (tab.kind === 'list' && current) {
          const id = current.id;
          send(() => calls.add(id, name), (next) => { setLists(next); setAdded((prev) => [...prev, name]); setDraft(''); });
        } else {
          send(async () => { await calls.groceryAdd(name); return calls.groceries(); }, (next) => { setGroceries(next); setAdded((prev) => [...prev, name]); setDraft(''); });
        }
      };
      return (
        <>
          <div className="wall-lists-head">
            <button type="button" className="wall-lists-btn" data-lists="back" onClick={() => setMode(null)}>‹ Done adding</button>
            <span className="wall-lists-title">Add to {into}</span>
            <button type="button" className="wall-lists-btn is-go" data-lists="add-item" disabled={busy || !name} onClick={add}>Add</button>
          </div>
          <p className="wall-lists-field" aria-live="polite">
            {draft ? <span>{draft}</span> : <span className="wall-lists-hint">Type one thing, then tap Add</span>}
            <i aria-hidden="true" />
          </p>
          <div className="wall-lists-picks" aria-live="polite">
            {added.length
              ? <><span className="wall-lists-hint wall-lists-picks-lead">Added</span>{added.map((thing, index) => <span key={`${thing}-${index}`} className="wall-lists-chip" data-lists="added">✓ {thing}</span>)}</>
              : <span className="wall-lists-hint wall-lists-picks-lead">Add as many as you like; each one shows on the phones too.</span>}
          </div>
          {problem ? <p className="wall-lists-problem" role="alert">{problem}</p> : null}
          <Keyboard value={draft} onChange={setDraft} max={ITEM_MAX} label={`Keyboard for ${into}`} />
        </>
      );
    }
    if (mode?.kind === 'new' || mode?.kind === 'rename') {
      const naming = mode.kind === 'new';
      const name = cleanName(draft);
      const picks = naming ? newListPicks(lists?.lists.map((list) => list.name) ?? []) : [];
      const save = () => {
        if (naming) {
          send(() => calls.create(name, mark), (next) => {
            setLists(next);
            const made = next.lists.find((list) => list.name.toLowerCase() === name.toLowerCase());
            if (made) pick({ kind: 'list', id: made.id }); else setMode(null);
            setToast(`Made “${name}”`);
          });
        } else if (current) {
          const id = current.id;
          send(() => calls.change(id, { name }), (next) => { setLists(next); setMode(null); });
        }
      };
      return (
        <>
          <div className="wall-lists-head">
            <button type="button" className="wall-lists-btn" data-lists="back" onClick={() => setMode(naming ? null : { kind: 'menu' })}>‹ Back</button>
            <span className="wall-lists-title">{naming ? 'A new list' : 'Rename the list'}</span>
            <button type="button" className="wall-lists-btn is-go" data-lists={naming ? 'make' : 'save-name'}
              disabled={busy || !name || (!naming && name === current?.name)} onClick={save}>{naming ? 'Make it' : 'Save'}</button>
          </div>
          <p className="wall-lists-field" aria-live="polite">
            {naming ? <span className="wall-lists-field-mark" aria-hidden="true">{mark}</span> : null}
            {draft ? <span>{draft}</span> : <span className="wall-lists-hint">{naming ? 'Name it, or tap a name below' : 'Type its new name'}</span>}
            <i aria-hidden="true" />
          </p>
          {naming ? (
            <>
              <div className="wall-lists-picks" role="group" aria-label="Names to pick">
                {picks.map((name) => (
                  <button key={name} type="button" className="wall-lists-chip" aria-pressed={cleanName(draft).toLowerCase() === name.toLowerCase()} onClick={() => setDraft(name)}>{name}</button>
                ))}
              </div>
              <Marks marks={lists?.marks ?? []} chosen={mark} onPick={setMark} label="The list's mark" />
            </>
          ) : null}
          {problem ? <p className="wall-lists-problem" role="alert">{problem}</p> : null}
          <Keyboard value={draft} onChange={setDraft} max={LIST_NAME_MAX} label="Keyboard for the list's name" />
        </>
      );
    }
    return null;
  };

  // ── the rail ─────────────────────────────────────────────────────────────
  const rail = () => (
    <nav className="wall-lists-rail" aria-label="The lists">
      <RailTab mark="🛒" name="Groceries" by={lists?.groceries_owner} count={groceries ? String(groceries.needs) : ''} on={tab.kind === 'groceries'} onPick={() => pick({ kind: 'groceries' })} />
      <RailTab mark="🍽" name="Dinner this week" count={`${dinners} of 7`} on={tab.kind === 'dinner'} onPick={() => pick({ kind: 'dinner' })} />
      <p className="wall-lists-cap">OUR LISTS{lists?.hidden ? <span> · {lists.hidden} more on the phones</span> : null}</p>
      {lists?.lists.map((list) => (
        <RailTab key={list.id} mark={list.mark} name={list.name} by={list.owner} count={railCount(list)} on={tab.kind === 'list' && tab.id === list.id} onPick={() => pick({ kind: 'list', id: list.id })} />
      ))}
      <button type="button" className="wall-lists-tab" data-lists="new" data-new="true" onClick={() => { setMark(lists?.marks[0] ?? '📝'); openKeyboard({ kind: 'new' }); }}>
        <span className="wall-lists-tab-mark" aria-hidden="true">+</span>
        <span className="wall-lists-tab-name">New list</span>
      </button>
    </nav>
  );

  // ── the panes ────────────────────────────────────────────────────────────
  const rows = (all: readonly { id: string; name: string; done: boolean; note?: string; dinner?: boolean }[], onTap: (id: string, done: boolean) => void) => {
    const shown = pageOf(all, page);
    const last = shown.page >= shown.pages - 1;
    return (
      <ul className="wall-lists-rows">
        {shown.rows.map((row) => (
          <li key={row.id}>
            <button type="button" className="wall-lists-row" data-done={row.done ? 'true' : 'false'} data-dinner={row.dinner ? 'true' : undefined}
              aria-pressed={row.done} aria-label={row.done ? `${row.name}: checked. Tap to uncheck` : `${row.name}${row.note ? `, ${row.note}` : ''}. Tap to check it off`}
              disabled={busy} onClick={() => onTap(row.id, row.done)}>
              <span className="wall-lists-check" aria-hidden="true">✓</span>
              <span className="wall-lists-row-name">{row.name}</span>
              {row.note ? <small>{row.note}</small> : null}
            </button>
          </li>
        ))}
        {shown.pages > 1 ? (
          <li>
            <button type="button" className="wall-lists-row" data-turn="true" data-lists="more" onClick={() => setPage(last ? 0 : shown.page + 1)}>
              {last ? '‹ Back to the first' : `+${shown.left} more ▸`}
            </button>
          </li>
        ) : null}
      </ul>
    );
  };

  const groceryPane = () => {
    if (!groceries) return <p className="wall-lists-sub">{problem || 'Reading the grocery list…'}</p>;
    const all: GroceryRow[] = groceryRows(groceries.items, checked);
    const tap = (id: string, done: boolean) => {
      const item = all.find((row) => row.id === id);
      if (!item) return;
      if (done) send(() => calls.groceryUndo(id), (next) => { setGroceries(next); setChecked((prev) => prev.filter((row) => row.id !== id)); });
      else send(() => calls.groceryDone(id), (next) => { setGroceries(next); setChecked((prev) => [...prev.filter((row) => row.id !== id), item]); });
    };
    return (
      <>
        <PaneHead
          mark="🛒"
          name="Groceries"
          sub={lists?.groceries_owner
            ? <>The family’s list · {groceries.needs} to get · on every phone and <b className="wall-lists-by">in {lists.groceries_owner}</b></>
            : `The family’s list · ${groceries.needs} to get · on every phone too`}
        >
          <button type="button" className="wall-lists-btn is-go" data-lists="add" onClick={() => openKeyboard({ kind: 'add' })}>+ Add</button>
        </PaneHead>
        {problem ? <p className="wall-lists-problem" role="alert">{problem}</p> : null}
        {all.length
          ? rows(all.map((row) => ({ id: row.id, name: row.name, done: row.done, note: row.for ? `for ${row.for}` : row.qty_note ?? undefined, dinner: !!row.for })), tap)
          : <div className="wall-lists-empty"><span>Nothing is needed right now.</span><button type="button" className="wall-lists-btn is-go" data-lists="add" onClick={() => openKeyboard({ kind: 'add' })}>+ Add something</button></div>}
        <div className="wall-lists-foot">
          <span className="wall-lists-foot-words">{groceryFoot(all)}</span>
          <button type="button" className="wall-lists-btn" data-lists="clear" disabled={!checked.length} onClick={() => setChecked([])}>Clear checked</button>
        </div>
      </>
    );
  };

  const listPane = (list: ListView) => {
    if (mode?.kind === 'menu' || mode?.kind === 'delete') {
      return (
        <>
          <PaneHead mark={list.mark} name={list.name} sub={ownedSub(list)}>
            <button type="button" className="wall-lists-btn" data-lists="menu-back" onClick={() => setMode(null)}>‹ Back</button>
          </PaneHead>
          {problem ? <p className="wall-lists-problem" role="alert">{problem}</p> : null}
          {mode.kind === 'delete' ? (
            <div className="wall-lists-empty" data-lists="confirm">
              <span>Delete <b>{list.name}</b>{list.items.length ? <> and the {list.items.length} {list.items.length === 1 ? 'thing' : 'things'} on it</> : null}? It goes from the wall and every phone.</span>
              <span className="wall-lists-row-actions">
                <button type="button" className="wall-lists-btn" data-lists="keep" onClick={() => setMode({ kind: 'menu' })}>Keep it</button>
                <button type="button" className="wall-lists-btn is-go" data-lists="delete-yes" disabled={busy} onClick={() => send(() => calls.remove(list.id), (next) => { setLists(next); pick({ kind: 'groceries' }); setToast(`Deleted “${list.name}”`); })}>Delete</button>
              </span>
            </div>
          ) : (
            <div className="wall-lists-menu">
              <p className="wall-lists-label">Its name</p>
              {list.owner ? (
                <p className="wall-lists-say" data-lists="owned">
                  <b>{list.name}</b> is one of {list.owner}’s lists. Rename it or delete it in the {list.owner} app, and the wall follows within a minute.
                  Everything on it is the family’s to add, check off and clear, here or by asking {list.owner}.
                </p>
              ) : <button type="button" className="wall-lists-btn" data-lists="rename" onClick={() => openKeyboard({ kind: 'rename' }, list.name)}>⌨ Rename</button>}
              <p className="wall-lists-label">Its mark <span>one tap changes it</span></p>
              <Marks marks={lists?.marks ?? []} chosen={list.mark} onPick={(next) => { if (next !== list.mark) send(() => calls.change(list.id, { mark: next }), setLists); }} label="The list's mark" busy={busy} />
              {list.owner ? null : (
                <>
                  <p className="wall-lists-label">The list</p>
                  <button type="button" className="wall-lists-btn" data-lists="delete" onClick={() => setMode({ kind: 'delete' })}>Delete this list</button>
                </>
              )}
            </div>
          )}
        </>
      );
    }
    const tap = (id: string, done: boolean) => send(() => calls.check(id, !done), setLists);
    return (
      <>
        <PaneHead mark={list.mark} name={list.name} sub={ownedSub(list)}>
          <button type="button" className="wall-lists-btn is-quiet" data-lists="menu" onClick={() => setMode({ kind: 'menu' })}>⋯ List</button>
          <button type="button" className="wall-lists-btn is-go" data-lists="add" onClick={() => openKeyboard({ kind: 'add' })}>+ Add</button>
        </PaneHead>
        {problem ? <p className="wall-lists-problem" role="alert">{problem}</p> : null}
        {list.items.length
          ? rows(list.items, tap)
          : (
            <div className="wall-lists-empty">
              <span><b>{list.name}</b> is ready. Add the first thing and it shows up here and on everyone’s phone.</span>
              <button type="button" className="wall-lists-btn is-go" data-lists="add" onClick={() => openKeyboard({ kind: 'add' })}>+ Add the first thing</button>
            </div>
          )}
        <div className="wall-lists-foot">
          <span className="wall-lists-foot-words">{list.owner ? `Checked here or in ${list.owner}: checked in both.` : 'Checked things stay until cleared.'}</span>
          <button type="button" className="wall-lists-btn" data-lists="uncheck" disabled={busy || !list.done} onClick={() => send(() => calls.uncheck(list.id), setLists)}>Uncheck all</button>
          <button type="button" className="wall-lists-btn" data-lists="clear" disabled={busy || !list.done} onClick={() => send(() => calls.clear(list.id), setLists)}>Clear checked</button>
        </div>
      </>
    );
  };

  const typing = mode?.kind === 'add' || mode?.kind === 'new' || mode?.kind === 'rename';
  const dinnerWide = tab.kind === 'dinner' && wide;
  return (
    <div className="wall-lists-sheet" data-lists="sheet" role="dialog" aria-modal="true" aria-label="Lists">
      <button type="button" className="wall-lists-backdrop" data-no-press="" aria-label="Close" onClick={onClose} />
      <div className="wall-lists-card" data-typing={typing ? 'true' : 'false'} onPointerDown={() => setTouched((n) => n + 1)}>
        {typing ? keyboardScreen() : (
          <>
            {dinnerWide ? null : (
              <div className="wall-lists-head">
                <span className="wall-lists-title">Lists</span>
                <button type="button" className="wall-lists-btn" data-lists="close" onClick={onClose}>Done</button>
              </div>
            )}
            <div className="wall-lists-body" data-wide={dinnerWide ? 'true' : 'false'}>
              {dinnerWide ? null : rail()}
              <section className="wall-lists-pane" aria-label={tab.kind === 'groceries' ? 'Groceries' : tab.kind === 'dinner' ? 'Dinner this week' : current?.name ?? 'A list'}>
                {tab.kind === 'groceries' ? groceryPane()
                  : tab.kind === 'dinner' ? <DinnerWeek embed={{ onWide: setWide }} onClose={onClose} onChanged={onChanged} />
                    : current ? listPane(current) : <p className="wall-lists-sub">Reading the list…</p>}
              </section>
            </div>
          </>
        )}
      </div>
      {toast ? <p className="wall-lists-toast" role="status">{toast}</p> : null}
    </div>
  );
}

/** A list's line under its name, led by who else keeps it (approved mockup var/mockup-alexa-lists.html). */
function ownedSub(list: ListView): ReactNode {
  return list.owner ? <><b className="wall-lists-by">{list.owner}’s list</b> · {listSub(list)}</> : listSub(list);
}

function RailTab({ mark, name, by, count, on, onPick }: { mark: string; name: string; by?: string | null; count: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" className="wall-lists-tab" aria-current={on ? 'true' : undefined} onClick={onPick}>
      <span className="wall-lists-tab-mark" aria-hidden="true">{mark}</span>
      {by
        ? <span className="wall-lists-tab-words"><span className="wall-lists-tab-name">{name}</span><span className="wall-lists-tab-by">{by}</span></span>
        : <span className="wall-lists-tab-name">{name}</span>}
      {count ? <span className="wall-lists-tab-count">{count}</span> : null}
    </button>
  );
}

function PaneHead({ mark, name, sub, children }: { mark: string; name: string; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="wall-lists-pane-head">
      <span className="wall-lists-pane-mark" aria-hidden="true">{mark}</span>
      <h2>{name}<small>{sub}</small></h2>
      {children}
    </div>
  );
}

function Marks({ marks, chosen, onPick, label, busy = false }: { marks: readonly string[]; chosen: string; onPick: (mark: string) => void; label: string; busy?: boolean }) {
  return (
    <div className="wall-lists-marks" role="group" aria-label={label}>
      {marks.map((mark) => (
        <button key={mark} type="button" className="wall-lists-mark" aria-pressed={mark === chosen} disabled={busy} onClick={() => onPick(mark)}>{mark}</button>
      ))}
    </div>
  );
}
