/**
 * The parents' wall settings, dinner, one line a day for today and the next 7 days (run ISA wall-kit, ISC-91):
 * lane D10's file, one section of /wall-settings (WallSettings.tsx). A parent
 * signed in on a phone sets it here; nothing in it is reachable from the wall.
 *
 * The approved mockups (beats-9-parents.html, "11 · Dinner"; then the dinner
 * board on the phone, dinner-phone v1, Dan 2026-12-15): one row per day,
 * tonight's marked TONIGHT in words; a row with no dinner reads "Nothing
 * yet"; a line said to Pat says so; each row says who cooks and how many
 * things are still to buy. Under the days, "Add N to groceries" for the week.
 *
 * Tapping a row opens the day's own page: the dish (Change it, or type it and
 * Save, or tap a dish had before), who cooks, and what the dish needs, with
 * "Add N to groceries". Each tap on that page is saved at once, as at the
 * wall; only the dish has a Save. A day with no dinner asks for the dish
 * first, because the cook and the things belong to a dinner.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../../api.ts';
import { createAnswerOrder, type AnswerOrder } from '../../answer-order.ts';
import { houseDay } from '../../wall/home/header.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.ts';
import type { DinnerCookChoice } from '../../api.ts';
import {
  DINNER_HUB, DINNER_PATH, DISH_LETTERS, addedLine, cookBody, cookChosen, cookName, dayName, dayNeeds, dayTile,
  dinnerProblem, itemChoices, letterOf, typedDish, weekToBuy, type DinnerDayRow, type DinnerPage,
} from './dinner-days.ts';
import './dinner-section.css';
import { assistantName } from '../../assistant.ts';
import { Icon } from '../../icons.tsx';

export const READY: boolean = true;

let sectionClock: () => Date = () => new Date();
/** Tests only: the instant DinnerSection reads for the house day. */
export function setDinnerSectionClock(next?: () => Date): void {
  sectionClock = next ?? (() => new Date());
}

function addDinnerDays(day: string, n: number): string {
  const at = new Date(`${day}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/** Shifts the 7-day dinner view forward when the house day has passed midnight. */
export function rolloverDinnerPage(page: DinnerPage, currentToday: string): DinnerPage {
  if (currentToday <= page.today) return page;
  const byDay = new Map(page.days.map((row) => [row.day, row]));
  const span = Math.max(0, page.days.length - 1);
  const days = Array.from({ length: span + 1 }, (_, i) => {
    const day = addDinnerDays(currentToday, i);
    return byDay.get(day) ?? { day, dish: null, via: null };
  });
  const recent: string[] = [];
  const seen = new Set<string>();
  const addRecent = (dish: string | null | undefined) => {
    if (!dish) return;
    const key = dish.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    recent.push(dish);
  };
  for (let i = page.days.length - 1; i >= 0; i -= 1) {
    const row = page.days[i]!;
    if (row.day < currentToday && row.dish) addRecent(row.dish);
  }
  for (const dish of page.recent) {
    if (recent.length >= 8) break;
    addRecent(dish);
  }
  return { today: currentToday, days, recent: recent.slice(0, 8) };
}

/** A tap on a cook button: one of the family, everyone, or no one at home. */
export type CookTap = Exclude<DinnerCookChoice, null>;
/** How long "Added N to the grocery list" stays. */
export const ADDED_MS = 4000;

export type DinnerSectionViewProps = {
  page: DinnerPage | null;
  problem: string;
  /** The day whose page is open, or null for the list of days. */
  open: string | null;
  /** The dish field is open on the day's page (always, for a day with no dinner). */
  editing: boolean;
  draft: string;
  /** The "Add an item" field. */
  item: string;
  busy: boolean;
  /** "Added N to the grocery list", while it shows. */
  toast: string;
  onOpen: (day: string) => void;
  onClose: () => void;
  onEdit: () => void;
  onDraft: (text: string) => void;
  onSave: (day: string, dish: string) => void;
  onClear: (day: string) => void;
  onCancel: () => void;
  onCook: (day: string, choice: CookTap) => void;
  onItem: (text: string) => void;
  onNeed: (day: string, name: string) => void;
  onForget: (day: string, name: string) => void;
  onShopDay: (day: string) => void;
  onShopWeek: () => void;
  onBack: () => void;
};

function Ring({ name }: { name: string }) {
  return <span className="dinner-ring" aria-hidden="true">{letterOf(name)}</span>;
}

/** A row's second line: who cooks, then what is still to buy. */
function RowLine({ row }: { row: DinnerDayRow }) {
  const { toBuy, total } = dayNeeds(row);
  const cook = row.cook ?? null;
  const shop = toBuy.length ? <span className="dinner-buy">{toBuy.length} to buy</span>
    : total ? <span>all listed</span> : null;
  if (!cook && !shop) return null;
  return (
    <span className="dinner-sub">
      {cook?.kind === 'person' ? <Ring name={cook.name} /> : null}
      {cook ? <span>{cookName(cook)}</span> : null}
      {cook && shop ? <span aria-hidden="true">·</span> : null}
      {shop}
    </span>
  );
}

/** The list of days: each opens its own page. */
function DaysList(props: DinnerSectionViewProps & { page: DinnerPage }) {
  const { page, busy } = props;
  const week = weekToBuy(page);
  return (
    <>
      <ol className="dinner-days">
        {page.days.map((row) => {
          const tile = dayTile(row.day);
          const tonight = row.day === page.today;
          const name = dayName(row.day, page.today);
          return (
            <li key={row.day} className="dinner-row" data-dinner-day={row.day} data-tonight={tonight || undefined}>
              <button type="button" className="dinner-open" disabled={busy} onClick={() => props.onOpen(row.day)} aria-label={`${name}: ${row.dish ?? 'nothing yet'}. Open it`}>
                <span className="dinner-tile" aria-hidden="true"><i>{tile.weekday}</i><b>{tile.date}</b></span>
                <span className="dinner-text">
                  {tonight ? <span className="dinner-tonight">Tonight</span> : null}
                  {row.dish ? <b>{row.dish}</b> : <span className="dinner-none">Nothing yet</span>}
                  {row.dish && row.via === 'voice' ? <span className="dinner-pat"><i aria-hidden="true" />said to {assistantName()}</span> : null}
                  {row.dish ? <RowLine row={row} /> : null}
                </span>
                <span className="dinner-change" aria-hidden="true">›</span>
              </button>
            </li>
          );
        })}
      </ol>
      {week.length ? (
        <>
          <button type="button" className="dinner-chip dinner-done dinner-wide" disabled={busy} onClick={props.onShopWeek}>Add {week.length} to groceries</button>
          <p className="dinner-hint">Adds what every dinner this week still needs. Anything already on the list stays as it is.</p>
        </>
      ) : null}
    </>
  );
}

/** One day's page: the dish, who cooks, and what it needs. */
function DayPage(props: DinnerSectionViewProps & { page: DinnerPage; row: DinnerDayRow }) {
  const { page, row, busy, draft } = props;
  const tonight = row.day === page.today;
  const name = dayName(row.day, page.today);
  const tile = dayTile(row.day);
  const editing = props.editing || !row.dish;
  const line = typedDish(draft);
  const { toBuy, total } = dayNeeds(row);
  const item = typedDish(props.item);
  const choices: { key: string; label: string; ring?: string; choice: CookTap }[] = [
    ...(page.people ?? []).map((person) => ({ key: person.id, label: person.name, ring: person.name, choice: { person: person.id } as CookTap })),
    { key: 'together', label: 'Together', choice: 'together' },
    { key: 'out', label: 'Out', choice: 'out' },
  ];
  return (
    <>
      {props.toast ? <p className="dinner-toast" role="status">✓ {props.toast}</p> : null}
      <div className="dinner-sec" data-dinner-day={row.day}>
        <h2>Dinner</h2>
        {editing ? (
          <form className="dinner-form" onSubmit={(event) => { event.preventDefault(); if (line && !busy) props.onSave(row.day, line); }}>
            <label className="dinner-field">
              <span>Dinner {tonight ? 'tonight' : `for ${tile.long} ${tile.date}`}</span>
              <input
                type="text"
                value={draft}
                maxLength={DISH_LETTERS}
                autoComplete="off"
                enterKeyHint="done"
                disabled={busy}
                onChange={(event) => props.onDraft(event.currentTarget.value)}
              />
            </label>
            {page.recent.length ? (
              <div className="dinner-chips" aria-label="Had before">
                {page.recent.map((dish) => (
                  <button key={dish} type="button" className="dinner-chip" disabled={busy} onClick={() => props.onDraft(dish)}>{dish}</button>
                ))}
              </div>
            ) : null}
            <div className="dinner-actions">
              {row.dish ? <button type="button" className="dinner-chip" disabled={busy} onClick={props.onCancel}>Cancel</button> : null}
              {row.dish ? <button type="button" className="dinner-chip" disabled={busy} onClick={() => props.onClear(row.day)}>Clear</button> : null}
              <button type="submit" className="dinner-chip dinner-done" disabled={busy || !line}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        ) : (
          <div className="dinner-dish">
            <b>{row.dish}</b>
            <button type="button" className="dinner-chip" disabled={busy} onClick={props.onEdit} aria-label={`Change ${name}'s dinner`}>Change</button>
          </div>
        )}
      </div>
      {!row.dish ? (
        <div className="dinner-sec dinner-waiting">
          <h2>Who cooks</h2>
          <p className="dinner-hint">Save the dinner first. Then choose who cooks and what it needs.</p>
        </div>
      ) : (
        <>
          <div className="dinner-sec">
            <h2>Who cooks</h2>
            <div className="dinner-chips">
              {choices.map(({ key, label, ring, choice }) => (
                <button
                  key={key}
                  type="button"
                  className="dinner-chip dinner-cook"
                  aria-pressed={cookChosen(row.cook, choice)}
                  disabled={busy}
                  onClick={() => props.onCook(row.day, choice)}
                >
                  {ring ? <Ring name={ring} /> : null}{label}
                </button>
              ))}
            </div>
            <p className="dinner-hint">Tap again to clear it.</p>
          </div>
          <div className="dinner-sec">
            <h2>What it needs</h2>
            {row.needs?.length ? (
              <ul className="dinner-needs">
                {row.needs.map((need) => (
                  <li key={need.norm} className="dinner-need" data-listed={need.listed || undefined}>
                    <span className="dinner-need-name">{need.name}</span>
                    {need.listed ? <span className="dinner-need-state">✓ on the list</span> : <span className="dinner-need-state dinner-buy">to buy</span>}
                    <button type="button" className="dinner-forget" disabled={busy} onClick={() => props.onForget(row.day, need.name)} aria-label={`Forget ${need.name}`}><Icon name="close" /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="dinner-hint">Nothing remembered for {row.dish} yet.</p>}
            <form className="dinner-add" onSubmit={(event) => { event.preventDefault(); if (item && !busy) props.onNeed(row.day, item); }}>
              <label className="dinner-field">
                <span>Add an item</span>
                <input type="text" value={props.item} maxLength={DISH_LETTERS} autoComplete="off" enterKeyHint="done" disabled={busy}
                  list={`dinner-bought-${row.day}`} onChange={(event) => props.onItem(event.currentTarget.value)} />
              </label>
              {/* The phone's own suggestions as you type: things bought before (approved wall mockup dinner-suggest). */}
              <datalist id={`dinner-bought-${row.day}`}>
                {itemChoices(page.bought, row).map((name) => <option key={name} value={name} />)}
              </datalist>
              <button type="submit" className="dinner-chip" disabled={busy || !item}>Add</button>
            </form>
            {toBuy.length ? (
              <button type="button" className="dinner-chip dinner-done dinner-wide" disabled={busy} onClick={() => props.onShopDay(row.day)}>Add {toBuy.length} to groceries</button>
            ) : total ? <button type="button" className="dinner-chip dinner-wide" disabled>All on the list</button> : null}
            <p className="dinner-hint">Remembered for {row.dish}, so it is there the next time it is on.</p>
          </div>
        </>
      )}
    </>
  );
}

/** The page as drawn from its state; DinnerSection below holds the state and talks to the Burrow. */
export function DinnerSectionView(props: DinnerSectionViewProps) {
  const { page, problem } = props;
  const row = page && props.open ? page.days.find((day) => day.day === props.open) ?? null : null;
  const tile = row ? dayTile(row.day) : null;
  return (
    <section className="wall-settings dinner-page" aria-label="Dinner">
      <div className="dinner-bar">
        {row ? <button type="button" className="dinner-back" onClick={props.onClose}>Days</button>
          : <button type="button" className="dinner-back" onClick={props.onBack}>Back</button>}
        <div className="dinner-title">
          {row && page && tile ? (
            <><h1>{row.day === page.today ? 'Tonight' : tile.long}</h1><p>{tile.long} {tile.date}</p></>
          ) : (
            <><h1>Dinner</h1><p>who cooks, what it needs</p></>
          )}
        </div>
      </div>
      {problem ? <p className="dinner-problem" role="alert">{problem}</p> : null}
      {!page ? (
        problem ? null : <p className="dinner-loading">Reading the days ahead…</p>
      ) : row ? <DayPage {...props} page={page} row={row} /> : <DaysList {...props} page={page} />}
    </section>
  );
}

/** Reads the days ahead once, then shows each change's own answer; an older answer never replaces a newer one. */
export function DinnerSection({ go }: WallSettingsSectionProps) {
  const [order] = useState<AnswerOrder>(() => createAnswerOrder());
  const [page, setPage] = useState<DinnerPage | null>(null);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [item, setItem] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const pageRef = useRef<DinnerPage | null>(null);
  pageRef.current = page;

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), ADDED_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const refresh = useCallback(() => {
    const asked = order.ask();
    call<DinnerPage>(DINNER_PATH)
      .then((answer) => { if (order.show(asked)) setPage(answer); })
      .catch((error: unknown) => { if (order.current(asked)) setProblem(dinnerProblem(error)); });
  }, [order]);

  const ensureCurrentWindow = useCallback((): string => {
    const currentToday = houseDay(sectionClock());
    const current = pageRef.current;
    if (current && current.today !== currentToday) {
      const rolled = rolloverDinnerPage(current, currentToday);
      pageRef.current = rolled;
      setPage(rolled);
      refresh();
    }
    return currentToday;
  }, [refresh]);

  useEffect(() => {
    let live = true;
    const asked = order.ask();
    call<DinnerPage>(DINNER_PATH)
      .then((answer) => { if (live && order.show(asked)) setPage(answer); })
      .catch((error: unknown) => { if (live && order.current(asked)) setProblem(dinnerProblem(error)); });
    const onResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      ensureCurrentWindow();
    };
    window.addEventListener('focus', onResume);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onResume);
    return () => {
      live = false;
      window.removeEventListener('focus', onResume);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onResume);
    };
  }, [order, ensureCurrentWindow]);

  const goneBy = () => {
    setOpen(null);
    setEditing(false);
    setDraft('');
    setItem('');
    setProblem('that day has gone by');
  };

  /** Sends one change and shows its answer; `after` runs on success with the answer. */
  async function send(path: string, init: RequestInit, day: string | null, after?: (answer: DinnerPage) => void) {
    const currentToday = ensureCurrentWindow();
    if (day && day < currentToday) { goneBy(); return; }
    setBusy(true);
    setProblem('');
    const asked = order.ask();
    try {
      const answer = await call<DinnerPage>(path, init);
      if (order.show(asked)) setPage(answer);
      after?.(answer);
    } catch (error) {
      setProblem(dinnerProblem(error));
      refresh();
    } finally {
      setBusy(false);
    }
  }
  const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
  const shown = (answer: DinnerPage) => setToast(addedLine(answer.added ?? 0));

  return (
    <DinnerSectionView
      page={page}
      problem={problem}
      open={open}
      editing={editing}
      draft={draft}
      item={item}
      busy={busy}
      toast={toast}
      onOpen={(day) => {
        const currentToday = ensureCurrentWindow();
        if (day < currentToday) { goneBy(); return; }
        setProblem('');
        setToast('');
        setOpen(day);
        setEditing(false);
        setItem('');
        setDraft(pageRef.current?.days.find((row) => row.day === day)?.dish ?? '');
      }}
      onClose={() => { ensureCurrentWindow(); setOpen(null); setEditing(false); setDraft(''); setItem(''); setToast(''); setProblem(''); }}
      onEdit={() => { setEditing(true); setDraft(pageRef.current?.days.find((row) => row.day === open)?.dish ?? ''); }}
      onDraft={setDraft}
      onSave={(day, dish) => void send(`${DINNER_PATH}/${day}`, { method: 'PUT', body: JSON.stringify({ dish }) }, day, () => setEditing(false))}
      onClear={(day) => void send(`${DINNER_PATH}/${day}`, { method: 'DELETE' }, day, () => { setEditing(false); setDraft(''); })}
      onCancel={() => { ensureCurrentWindow(); setEditing(false); setDraft(pageRef.current?.days.find((row) => row.day === open)?.dish ?? ''); }}
      onCook={(day, choice) => {
        const cook = pageRef.current?.days.find((row) => row.day === day)?.cook;
        void send(`${DINNER_PATH}/${day}/cook`, { method: 'PUT', body: JSON.stringify(cookBody(cook, choice)) }, day);
      }}
      onItem={setItem}
      onNeed={(day, name) => void send(`${DINNER_PATH}/${day}/needs`, post({ name }), day, () => setItem(''))}
      onForget={(day, name) => void send(`${DINNER_PATH}/${day}/needs/remove`, post({ name }), day)}
      onShopDay={(day) => void send(`${DINNER_PATH}/${day}/shop`, post({}), day, shown)}
      onShopWeek={() => void send(`${DINNER_PATH}/shop`, post({}), null, shown)}
      onBack={() => go(DINNER_HUB)}
    />
  );
}
