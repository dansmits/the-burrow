/**
 * The phones' Lists page (approved mockup var/mockup-lists.html v1, Dan
 * 2026-12-16): the same family lists the kitchen wall's LISTS sheet holds,
 * every one of them (the wall shows the six most recently used). Make a list,
 * add to it, check things off, clear what is checked, rename or delete it. A list kept with
 * Alexa (server/modules/alexa) says so, and is renamed or deleted in the Alexa app instead.
 * Groceries keep their own page; this is the family's other lists.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, isRefusal, type ListsState, type ListView } from '../api.ts';
import { kept } from '../kept.ts';
import { Masthead } from '../ui.tsx';
import '../lists.css';

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'The lists did not answer.';
}

export function Lists() {
  const [state, setState] = useState<ListsState | null>(() => kept(() => api.listsState()) ?? null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    api.listsState()
      .then((next) => { if (mounted.current) setState(next); })
      .catch((error) => { if (mounted.current) { setFailed(true); setNotice(errorMessage(error)); if (isRefusal(error)) setState(null); } });
    return () => { mounted.current = false; };
  }, []);

  const list: ListView | null = state?.lists.find((entry) => entry.id === chosen) ?? state?.lists[0] ?? null;

  /** Every write answers the whole state; a refusal says why, and the page keeps what it had. */
  async function send(write: () => Promise<ListsState>, after?: (next: ListsState) => void): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setNotice(null);
    try {
      const next = await write();
      if (!mounted.current) return false;
      setState(next);
      after?.(next);
      return true;
    } catch (error) {
      if (mounted.current) setNotice(errorMessage(error));
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (!state) {
    return (
      <main className="grocery-page lists-page">
        <Masthead title="Lists" sub="The family’s own lists" />
        <div className="grocery-stack">
          {failed ? <section className="card grocery-card grocery-status-card" role="alert"><p>{notice ?? 'The lists could not be opened.'}</p></section>
            : <p className="grocery-loading" role="status">Gathering the lists…</p>}
        </div>
      </main>
    );
  }

  return (
    <main className="grocery-page lists-page">
      <Masthead title="Lists" sub="The family’s own lists · Groceries have their own page" />
      <div className="grocery-stack">
        {notice ? <p className="grocery-notice page-notice" role="status">{notice}</p> : null}
        <nav className="lists-picker" aria-label="The lists">
          {state.lists.map((entry) => (
            <button key={entry.id} type="button" className="lists-chip" aria-pressed={entry.id === list?.id} onClick={() => setChosen(entry.id)}>
              <span aria-hidden="true">{entry.mark}</span> {entry.name}{entry.owner ? <span className="lists-by"> · {entry.owner}</span> : null} <small>{entry.open || (entry.done ? '✓' : '')}</small>
            </button>
          ))}
        </nav>
        <NewList marks={state.marks} busy={busy} onMake={(name, mark) => send(() => api.listsCreate(name, mark), (next) => {
          const made = next.lists.find((entry) => entry.name.toLowerCase() === name.trim().toLowerCase());
          if (made) setChosen(made.id);
        })} />
        {list ? <ListCard key={list.id} list={list} marks={state.marks} busy={busy} send={send} /> : (
          <section className="card grocery-card grocery-empty">No lists yet. Make one above, or from LISTS on the kitchen wall.</section>
        )}
      </div>
    </main>
  );
}

function NewList({ marks, busy, onMake }: { marks: string[]; busy: boolean; onMake: (name: string, mark: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [mark, setMark] = useState(marks[0] ?? '📝');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    if (await onMake(name.trim(), mark)) setName('');
  }
  return (
    <form className="card grocery-card lists-new" onSubmit={(event) => void submit(event)}>
      <label className="grocery-field">
        <span>A new list</span>
        <input className="grocery-text-input" type="text" value={name} maxLength={40} autoComplete="off" enterKeyHint="done"
          placeholder="Packing, Hardware store…" disabled={busy} onChange={(event) => setName(event.currentTarget.value)} />
      </label>
      <label className="grocery-field lists-mark-field">
        <span>Mark</span>
        <select value={mark} disabled={busy} onChange={(event) => setMark(event.currentTarget.value)}>
          {marks.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
        </select>
      </label>
      <button className="grocery-action" type="submit" disabled={busy || !name.trim()}>Make it</button>
    </form>
  );
}

function ListCard({ list, marks, busy, send }: {
  list: ListView; marks: string[]; busy: boolean; send: (write: () => Promise<ListsState>) => Promise<boolean>;
}) {
  const [item, setItem] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = item.trim();
    if (!name || busy) return;
    if (await send(() => api.listsAdd(list.id, name))) { setItem(''); field.current?.focus(); }
  }
  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = renaming?.trim();
    if (!name || busy) return;
    if (await send(() => api.listsChange(list.id, { name }))) setRenaming(null);
  }
  const remove = () => {
    const things = list.items.length ? ` and the ${list.items.length} ${list.items.length === 1 ? 'thing' : 'things'} on it` : '';
    if (window.confirm(`Delete ${list.name}${things}? It goes from the wall and every phone.`)) void send(() => api.listsDelete(list.id));
  };
  return (
    <section className="grocery-region" aria-labelledby="lists-heading">
      <div className="lists-head">
        {renaming === null ? (
          <>
            <h2 className="grocery-region-title" id="lists-heading"><span aria-hidden="true">{list.mark}</span> {list.name}</h2>
            <select aria-label="Its mark" value={list.mark} disabled={busy} onChange={(event) => { const mark = event.currentTarget.value; void send(() => api.listsChange(list.id, { mark })); }}>
              {marks.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
            </select>
            {list.owner ? (
              <p className="lists-owned">{list.owner}’s list: rename or delete it in the {list.owner} app.</p>
            ) : (
              <>
                <button type="button" className="lists-link" disabled={busy} onClick={() => setRenaming(list.name)}>Rename</button>
                <button type="button" className="lists-link" disabled={busy} onClick={remove}>Delete</button>
              </>
            )}
          </>
        ) : (
          <form className="lists-rename" onSubmit={(event) => void rename(event)}>
            <input className="grocery-text-input" type="text" aria-label="The list's name" value={renaming} maxLength={40} autoFocus onChange={(event) => setRenaming(event.currentTarget.value)} />
            <button className="grocery-action" type="submit" disabled={busy || !renaming.trim()}>Save</button>
            <button type="button" className="lists-link" onClick={() => setRenaming(null)}>Cancel</button>
          </form>
        )}
      </div>
      <form className="card grocery-card lists-add" onSubmit={(event) => void add(event)}>
        <label className="grocery-field">
          <span>Add to {list.name}</span>
          <input ref={field} className="grocery-text-input" type="text" value={item} maxLength={60} autoComplete="off" enterKeyHint="done"
            disabled={busy} onChange={(event) => setItem(event.currentTarget.value)} />
        </label>
        <button className="grocery-action" type="submit" disabled={busy || !item.trim()}>Add</button>
      </form>
      {list.items.length ? (
        <section className="card grocery-card">
          <ul className="grocery-intake-list">
            {list.items.map((entry) => (
              <li key={entry.id} className="grocery-intake-item lists-item" data-done={entry.done ? 'true' : 'false'}>
                <div className="grocery-item-copy"><strong>{entry.name}</strong></div>
                <label className="grocery-check">
                  <input type="checkbox" checked={entry.done} disabled={busy} aria-label={entry.done ? `Uncheck ${entry.name}` : `Check off ${entry.name}`}
                    onChange={() => void send(() => api.listsCheck(entry.id, !entry.done))} />
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : <section className="card grocery-card grocery-empty">Nothing on {list.name} yet.</section>}
      {list.done ? (
        <div className="lists-actions">
          <button type="button" className="grocery-action" disabled={busy} onClick={() => void send(() => api.listsUncheck(list.id))}>Uncheck all</button>
          <button type="button" className="grocery-action" disabled={busy} onClick={() => void send(() => api.listsClear(list.id))}>Clear {list.done} checked</button>
        </div>
      ) : null}
    </section>
  );
}
