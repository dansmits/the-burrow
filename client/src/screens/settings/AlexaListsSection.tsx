/**
 * The parents' settings, ALEXA LISTS (approved mockup
 * var/mockup-alexa-settings.html, Dan 2026-12-17): whether the Burrow keeps
 * every list in the Alexa app the same as the wall's (server/modules/alexa),
 * and which Alexa list is the wall's Groceries. It also shows where each Alexa
 * list lives on the wall and when they last matched.
 *
 * The switch and the picker save as they change. The page asks again every few
 * seconds while it is open, so a change shows once the next sync has run.
 */
import { useEffect, useState } from 'react';
import { call } from '../../api.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.tsx';
import './night-hours.css';
import './house-section.css';
import './tap-sounds-section.css';
import './alexa-lists-section.css';

export const READY: boolean = true;

export const ALEXA_PATH = '/api/m/alexa/settings';
const HUB = '/settings';
const POLL_MS = 5_000;

export type AlexaListRow = { entity_id: string; name: string; burrow: string | null; burrow_name: string | null; open: number };
export type AlexaListsPage = {
  connected: boolean; checked: boolean; enabled: boolean; grocery: string;
  lists: AlexaListRow[]; last_sync: string | null; error: string | null;
};

const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');

/** "In step 8 seconds ago." from the last sync's time; null before the first. */
export function inStep(at: string | null, now: number = Date.now(), lead = 'In step'): string | null {
  if (!at) return null;
  const seconds = Math.max(0, Math.round((now - Date.parse(at)) / 1000));
  if (seconds < 60) return `${lead} ${seconds === 1 ? '1 second' : `${seconds} seconds`} ago.`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${lead} ${minutes === 1 ? '1 minute' : `${minutes} minutes`} ago.`;
  const hours = Math.round(minutes / 60);
  return `${lead} ${hours === 1 ? '1 hour' : `${hours} hours`} ago.`;
}

/** Where one Alexa list lives on the wall, and how much is open on it. */
export function whereShown(row: AlexaListRow): { where: string; count: string } {
  if (row.burrow === 'groceries') return { where: 'Groceries', count: `${row.open} to get` };
  if (!row.burrow) return { where: 'not on the wall', count: 'the Burrow is full of lists' };
  return { where: 'a family list', count: row.open ? `${row.open} to go` : 'nothing on it' };
}

/** The Groceries picker's words: the automatic choice says what it found. */
export function groceryChoices(page: AlexaListsPage): { value: string; words: string }[] {
  const named = page.lists.find((row) => /^(grocery|groceries|grocery list)$/i.test(row.name.trim()));
  const choices = [{ value: 'auto', words: named ? `${named.name} (found by its name)` : 'The list called Grocery (none yet)' }];
  for (const row of page.lists) if (row !== named) choices.push({ value: row.entity_id, words: row.name });
  if (page.grocery.startsWith('todo.') && !page.lists.some((row) => row.entity_id === page.grocery)) {
    choices.push({ value: page.grocery, words: 'A list Alexa no longer has' });
  }
  choices.push({ value: 'none', words: 'None: keep Groceries apart' });
  return choices;
}

export function AlexaListsSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<AlexaListsPage | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const next = await call<AlexaListsPage>(ALEXA_PATH);
        if (live) { setPage(next); setTick((n) => n + 1); }
      } catch (error) {
        if (live) setProblem(problemOf(error));
      }
    };
    void read();
    const timer = setInterval(() => { void read(); }, POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, []);

  async function save(change: { enabled?: boolean; grocery?: string }) {
    setBusy(true);
    setProblem('');
    try {
      setPage(await call<AlexaListsPage>(ALEXA_PATH, { method: 'PUT', body: JSON.stringify(change) }));
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const head = (
    <div className="night-bar">
      <button type="button" className="night-back" onClick={() => go(HUB)}>Back</button>
      <div className="night-title"><h1>Alexa lists</h1><p>kept the same both ways</p></div>
    </div>
  );
  let body;
  if (!page) {
    body = problem ? null : <p className="night-loading">Asking Home Assistant…</p>;
  } else if (!page.connected) {
    body = (
      <div className="night-card house-set-card">
        <p className="house-set-note">The house is not connected, so Alexa’s lists can’t be kept on the wall.</p>
      </div>
    );
  } else if (!page.checked) {
    body = <p className="night-loading">Asking Home Assistant…</p>;
  } else if (!page.lists.length && !page.error) {
    body = (
      <div className="night-card house-set-card">
        <h2 className="house-set-h">No Alexa lists yet</h2>
        <p className="house-set-note">Home Assistant has no Alexa lists. Add Home Assistant’s Alexa Devices integration and sign in with the Amazon account the lists are on. They show up here on their own.</p>
      </div>
    );
  } else {
    const when = inStep(page.last_sync, Date.now(), page.error ? 'Last in step' : 'In step');
    body = (
      <>
        <div className="night-card house-set-card">
          <div className="alexa-on">
            <b>Keep Alexa’s lists on the wall</b>
            <button
              type="button"
              className="snd-toggle"
              role="switch"
              aria-checked={page.enabled}
              aria-label="Keep Alexa's lists on the wall"
              disabled={busy}
              onClick={() => void save({ enabled: !page.enabled })}
            />
          </div>
          {page.enabled ? (
            <>
              <p className="house-set-note">Ask Alexa to add something and it’s on the wall in seconds. Check it off here or in the Alexa app and it’s done in both.</p>
              {page.error ? <p className="alexa-trouble" role="status">Home Assistant didn’t take a change ({page.error}). Trying again every few seconds.</p> : null}
              {when ? <p className="alexa-when">{when}</p> : null}
            </>
          ) : (
            <p className="house-set-note">Off. The lists that came from Alexa stay on the wall as the family’s own, and nothing is sent to Alexa. Turn it back on and they’re matched up again by name.</p>
          )}
        </div>
        {page.enabled ? (
          <>
            <div className="night-card house-set-card">
              <h2 className="house-set-h">Groceries</h2>
              <p className="house-set-note">The Alexa list that is the wall’s Groceries:</p>
              <select className="house-set-pick" aria-label="Groceries" value={page.grocery} disabled={busy} onChange={(event) => void save({ grocery: event.currentTarget.value })}>
                {groceryChoices(page).map((choice) => <option key={choice.value} value={choice.value}>{choice.words}</option>)}
              </select>
            </div>
            <div className="night-card house-set-card">
              <h2 className="house-set-h">{page.lists.length === 1 ? 'Alexa’s list' : `Alexa’s ${page.lists.length} lists`}</h2>
              <ul className="alexa-list">
                {page.lists.map((row) => {
                  const shown = whereShown(row);
                  return (
                    <li key={row.entity_id} className="alexa-row" data-alexa-list={row.entity_id}>
                      <b>{row.name}</b>
                      <span><em>{shown.where}</em>{shown.count}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <p className="alexa-ground">A list made in the Alexa app shows up here and on the wall within a minute. Rename or delete Alexa’s lists in the Alexa app.</p>
          </>
        ) : null}
      </>
    );
  }
  return (
    <section className="wall-settings house-set" aria-label="Alexa lists">
      {head}
      {problem ? <p className="night-problem" role="alert">{problem}</p> : null}
      {body}
    </section>
  );
}
