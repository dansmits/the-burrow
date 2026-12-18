/**
 * The parents' Settings › The screen › TIMERS (approved mockup var/mockup-timers.html,
 * Dan 2026-12-15): the quick timers the wall's Timer sheet offers, each a
 * name, a picture and a length that one tap starts; and what happens when a
 * timer is done: it rings on the wall, for how long, and which Echo also says
 * so (server/modules/map/timers.ts). The wall reads a change within seconds.
 */
import { useEffect, useState } from 'react';
import { call } from '../../api.ts';
import { KitPicture } from '../../wall/kit/KitPicture.tsx';
import { lengthWords, NAME_MAX, pictureOf, type QuickTimer } from '../../wall/timer-start/presets.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.tsx';
import './night-hours.css';
import './house-section.css';
import './tap-sounds-section.css';
import './timers-section.css';

export const READY: boolean = true;

export const TIMERS_PATH = '/api/m/map/timers';
const HUB = '/settings';

export type TimerSettings = { announce_entity: string | null; ring_seconds: number; echo_hidden: string[] };
export type TimersPage = {
  quick: QuickTimer[];
  settings: TimerSettings;
  echos: { entity_id: string; name: string }[];
  /** Every Echo with a timer sensor; `on` while its own timers show on the wall. */
  echo_timers: { echo: string; name: string; on: boolean }[];
  pictures: string[];
  max: number;
  ring_choices: number[];
};

/** The Echos to keep off the wall once `echo` is ticked on or off. */
export function hiddenAfter(page: Pick<TimersPage, 'echo_timers'>, echo: string, on: boolean): string[] {
  return page.echo_timers.filter((one) => (one.echo === echo ? !on : !one.on)).map((one) => one.echo).sort();
}

/** The length chips under −/+ in the editor, in minutes. */
export const EDIT_LENGTHS = [2, 5, 10, 15, 20, 25, 30, 45, 60] as const;

const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');

/** A ring length in words: "30 seconds", "1 minute", "5 minutes". */
export function ringWords(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`;
  return seconds === 60 ? '1 minute' : `${seconds / 60} minutes`;
}

/** A fresh id for a new quick timer, from its name, not already taken. */
export function quickId(name: string, taken: readonly string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'timer';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

function Picture({ picture, size }: { picture: string; size: number }) {
  const at = pictureOf(picture);
  return at ? <KitPicture place={at.place} name={at.name} on="card" size={size} /> : null;
}

type Draft = { index: number | null; name: string; picture: string; minutes: number };

export function TimersSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<TimersPage | null>(null);
  const [problem, setProblem] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    call<TimersPage>(TIMERS_PATH).then((answer) => { if (live) setPage(answer); }, (error) => { if (live) setProblem(problemOf(error)); });
    return () => { live = false; };
  }, []);

  async function saveQuick(quick: QuickTimer[]): Promise<boolean> {
    setProblem('');
    setSaving(true);
    try {
      setPage(await call<TimersPage>(`${TIMERS_PATH}/quick`, { method: 'PUT', body: JSON.stringify({ quick }) }));
      return true;
    } catch (error) {
      setProblem(problemOf(error));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function changeSettings(next: Partial<TimerSettings>) {
    if (!page) return;
    setProblem('');
    const hidden = next.echo_hidden;
    setPage({
      ...page, settings: { ...page.settings, ...next },
      echo_timers: hidden ? page.echo_timers.map((one) => ({ ...one, on: !hidden.includes(one.echo) })) : page.echo_timers,
    });
    try {
      setPage(await call<TimersPage>(`${TIMERS_PATH}/settings`, { method: 'PUT', body: JSON.stringify(next) }));
    } catch (error) {
      setProblem(problemOf(error));
      try { setPage(await call<TimersPage>(TIMERS_PATH)); } catch { /* the problem line already says so */ }
    }
  }

  function move(index: number, delta: -1 | 1) {
    if (!page) return;
    const to = index + delta;
    if (to < 0 || to >= page.quick.length) return;
    const quick = [...page.quick];
    [quick[index], quick[to]] = [quick[to]!, quick[index]!];
    void saveQuick(quick);
  }

  async function saveDraft() {
    if (!page || !draft) return;
    const name = draft.name.replace(/\s+/g, ' ').trim();
    if (!name) { setProblem('Give the timer a name.'); return; }
    const seconds = draft.minutes * 60;
    const quick = [...page.quick];
    if (draft.index === null) quick.push({ id: quickId(name, quick.map((one) => one.id)), name, picture: draft.picture, seconds });
    else quick[draft.index] = { ...quick[draft.index]!, name, picture: draft.picture, seconds };
    if (await saveQuick(quick)) setDraft(null);
  }

  async function removeDraft() {
    if (!page || !draft || draft.index === null) return;
    if (await saveQuick(page.quick.filter((_, i) => i !== draft.index))) setDraft(null);
  }

  const bar = (
    <div className="night-bar">
      <button type="button" className="night-back" onClick={() => (draft ? setDraft(null) : go(HUB))}>Back</button>
      <div className="night-title"><h1>Timers</h1><p>{draft ? (draft.index === null ? 'Add a quick timer' : 'Change a quick timer') : 'quick timers and the ring'}</p></div>
    </div>
  );

  if (!page) {
    return (
      <section className="wall-settings house-set" aria-label="Timers">
        {bar}
        {problem ? <p className="night-problem" role="alert">{problem}</p> : <p className="night-loading">Reading the timers…</p>}
      </section>
    );
  }

  if (draft) {
    const set = (next: Partial<Draft>) => setDraft({ ...draft, ...next });
    return (
      <section className="wall-settings house-set" aria-label="Timers">
        {bar}
        {problem ? <p className="night-problem" role="alert">{problem}</p> : null}
        <div className="night-card house-set-card">
          <label className="house-set-label" htmlFor="tmr-name">Name</label>
          <input id="tmr-name" className="house-set-name" value={draft.name} maxLength={NAME_MAX} autoComplete="off"
            onChange={(event) => { const value = event.currentTarget.value; set({ name: value }); }} />
          <p className="house-set-note">{`On the wall's button and in “${draft.name.trim() || 'Pizza'} timer is done”. Up to ${NAME_MAX} letters.`}</p>
        </div>
        <div className="night-card house-set-card">
          <h2 className="house-set-h">Picture</h2>
          <div className="tmr-pics" role="radiogroup" aria-label="Picture">
            {page.pictures.map((picture) => (
              <button key={picture} type="button" className="tmr-pic" role="radio" aria-checked={draft.picture === picture}
                aria-label={picture.split('/')[1]} onClick={() => set({ picture })}>
                <Picture picture={picture} size={48} />
              </button>
            ))}
          </div>
        </div>
        <div className="night-card house-set-card">
          <h2 className="house-set-h">How long</h2>
          <div className="tmr-len">
            <button type="button" className="house-set-btn" aria-label="One minute less" disabled={draft.minutes <= 1} onClick={() => set({ minutes: Math.max(1, draft.minutes - 1) })}>−</button>
            <b>{lengthWords(draft.minutes)}</b>
            <button type="button" className="house-set-btn" aria-label="One minute more" disabled={draft.minutes >= 1440} onClick={() => set({ minutes: Math.min(1440, draft.minutes + 1) })}>+</button>
          </div>
          <div className="tmr-chips">
            {EDIT_LENGTHS.map((minutes) => (
              <button key={minutes} type="button" className="tmr-chip" aria-pressed={draft.minutes === minutes} onClick={() => set({ minutes })}>{minutes}</button>
            ))}
          </div>
        </div>
        <button type="button" className="house-set-big tmr-save" disabled={saving} onClick={() => void saveDraft()}>Save</button>
        {draft.index !== null
          ? <button type="button" className="house-set-btn tmr-remove" disabled={saving} onClick={() => void removeDraft()}>Remove from the wall</button>
          : null}
      </section>
    );
  }

  const full = page.quick.length >= page.max;
  const echoKnown = page.settings.announce_entity === null || page.echos.some((echo) => echo.entity_id === page.settings.announce_entity);
  return (
    <section className="wall-settings house-set" aria-label="Timers">
      {bar}
      {problem ? <p className="night-problem" role="alert">{problem}</p> : null}
      <div className="night-card house-set-card" data-timers-admin="alexa">
        <h2 className="house-set-h">Alexa timers</h2>
        <p className="house-set-note">Timers set by asking an Echo show on the wall beside the wall's own, named for the Echo's room. Dismiss asks that Echo to cancel it; when one rings, the wall shows it and STOP silences the Echo. Untick an Echo to keep its timers off the wall.</p>
        {page.echo_timers.length === 0
          ? <p className="house-set-note">No Echos found. Once Home Assistant has an Echo, its timers can show here.</p>
          : (
            <ul className="house-set-list">
              {page.echo_timers.map((one) => (
                <li className="tmr-echo" key={one.echo}>
                  <b>{one.name}</b>
                  <button
                    type="button"
                    className="snd-toggle"
                    role="switch"
                    aria-checked={one.on}
                    aria-label={`Show ${one.name}'s timers on the wall`}
                    onClick={() => void changeSettings({ echo_hidden: hiddenAfter(page, one.echo, !one.on) })}
                  />
                </li>
              ))}
            </ul>
          )}
        {page.echo_timers.length ? <p className="house-set-note">Each Echo tells Home Assistant only its soonest timer, so a second timer on the same Echo shows once the first is done.</p> : null}
      </div>
      <div className="night-card house-set-card">
        <h2 className="house-set-h">Quick timers</h2>
        <p className="house-set-note">Each one is a button on the wall's timer sheet; one tap starts it for its length. A Custom button is always there too.</p>
        {page.quick.length === 0 ? <p className="house-set-note">No quick timers. The wall still has Custom and plain lengths.</p> : null}
        <ul className="house-set-list" data-timers-admin="quick">
          {page.quick.map((one, index) => (
            <li className="tmr-row" key={one.id}>
              <span className="tmr-row-pic"><Picture picture={one.picture} size={48} /></span>
              <span className="tmr-row-words"><b>{one.name}</b><span>{lengthWords(one.seconds / 60)}</span></span>
              <button type="button" className="house-set-btn tmr-move" aria-label={`Move ${one.name} up`} disabled={saving || index === 0} onClick={() => move(index, -1)}>▲</button>
              <button type="button" className="house-set-btn tmr-move" aria-label={`Move ${one.name} down`} disabled={saving || index === page.quick.length - 1} onClick={() => move(index, 1)}>▼</button>
              <button type="button" className="house-set-btn" onClick={() => { setProblem(''); setDraft({ index, name: one.name, picture: one.picture, minutes: one.seconds / 60 }); }}>Change</button>
            </li>
          ))}
        </ul>
        <button type="button" className="house-set-big" disabled={full || saving}
          onClick={() => { setProblem(''); setDraft({ index: null, name: '', picture: page.pictures[1] ?? page.pictures[0] ?? 'mark/timer', minutes: 10 }); }}>
          Add a quick timer
        </button>
        {full ? <p className="house-set-note">{`The wall holds ${page.max}. Remove one to add another.`}</p> : null}
      </div>
      <div className="night-card house-set-card">
        <h2 className="house-set-h">When a timer is done</h2>
        <div className="tmr-field"><span>Ring on the wall</span><b>Always</b></div>
        <label className="tmr-field" htmlFor="tmr-echo">
          <span>Also announce on</span>
          <select id="tmr-echo" className="house-set-pick" value={page.settings.announce_entity ?? ''}
            onChange={(event) => { const value = event.currentTarget.value; void changeSettings({ announce_entity: value || null }); }}>
            <option value="">No Echo</option>
            {page.echos.map((echo) => <option key={echo.entity_id} value={echo.entity_id}>{echo.name}</option>)}
            {!echoKnown ? <option value={page.settings.announce_entity!}>The Echo picked before</option> : null}
          </select>
        </label>
        <label className="tmr-field" htmlFor="tmr-ring">
          <span>Stop ringing after</span>
          <select id="tmr-ring" className="house-set-pick" value={page.settings.ring_seconds}
            onChange={(event) => { const value = Number(event.currentTarget.value); void changeSettings({ ring_seconds: value }); }}>
            {page.ring_choices.map((seconds) => <option key={seconds} value={seconds}>{ringWords(seconds)}</option>)}
          </select>
        </label>
        <p className="house-set-note">{page.echos.length
          ? 'The Echo rings with Alexa’s own timer alarm until someone taps STOP on the wall or the ringing time is up. A group such as Everywhere says “The pizza timer is done” once instead. Speakers come from Home Assistant, as the Intercom finds them.'
          : 'No Echos found. Once Home Assistant has an Echo, it can say when a timer is done.'}</p>
      </div>
    </section>
  );
}
