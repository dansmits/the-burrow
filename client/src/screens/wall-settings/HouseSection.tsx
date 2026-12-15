/**
 * The parents' wall settings, THE HOUSE: what the wall's Home Assistant
 * dashboard shows (server/modules/map/house.ts; the wall's view is
 * client/src/wall/views/WallHouse.tsx). A parent signed in on a phone takes
 * Home Assistant's suggestions in one tap, adds any other device by name,
 * names each in the family's own words, moves it to another section, or takes
 * it off. Nothing here is reachable from the wall.
 */
import { useEffect, useMemo, useState } from 'react';
import { call } from '../../api.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.ts';
import type { HouseSection as Section } from '../../wall/house/house-api.ts';
import './night-hours.css';
import './house-section.css';

export const READY: boolean = true;

export const HOUSE_PATH = '/api/m/map/house';
const HUB = '/wall-settings';

/** Each section's words, in the order the wall draws them. */
export const HOUSE_SECTION_WORDS: readonly { id: Section; words: string }[] = [
  { id: 'camera', words: 'Cameras and their sirens' },
  { id: 'climate', words: 'Climate' },
  { id: 'lights', words: 'Lights inside' },
  { id: 'outside', words: 'Lights outside' },
  { id: 'doors', words: 'Doors and locks' },
  { id: 'safety', words: 'Smoke and CO alarms' },
  { id: 'car', words: 'The car' },
  { id: 'yard', words: 'The yard' },
  { id: 'scenes', words: 'Scenes' },
  { id: 'home', words: 'Who is home, Away mode' },
];

export type HouseRow = { entity_id: string; section: Section; label: string; sort: number; updated_at: string };
export type HouseCandidate = { entity_id: string; label: string; suggested: Section | null };
export type HouseItemsPage = { sections: Section[]; items: HouseRow[]; candidates: HouseCandidate[]; connected: boolean };

/** Where a device goes when Home Assistant has no suggestion: by its kind. */
export function firstSection(candidate: HouseCandidate): Section {
  if (candidate.suggested) return candidate.suggested;
  const domain = candidate.entity_id.slice(0, candidate.entity_id.indexOf('.'));
  return ({ camera: 'camera', siren: 'camera', climate: 'climate', cover: 'doors', lock: 'doors', binary_sensor: 'doors', person: 'home', input_boolean: 'home', scene: 'scenes', script: 'scenes', button: 'scenes', sensor: 'home' } as Record<string, Section>)[domain] ?? 'lights';
}

/** The candidates a search finds: not yet on the wall, the words in the name or the entity id. */
export function findCandidates(page: HouseItemsPage, words: string, most = 12): HouseCandidate[] {
  const have = new Set(page.items.map((row) => row.entity_id));
  const q = words.trim().toLowerCase();
  if (!q) return [];
  return page.candidates.filter((c) => !have.has(c.entity_id) && (c.label.toLowerCase().includes(q) || c.entity_id.includes(q.replace(/\s+/g, '_')))).slice(0, most);
}

const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');

function SectionPick({ value, onPick, label, disabled }: { value: Section; onPick: (next: Section) => void; label: string; disabled?: boolean }) {
  return (
    <select className="house-set-pick" aria-label={label} value={value} disabled={disabled} onChange={(event) => onPick(event.currentTarget.value as Section)}>
      {HOUSE_SECTION_WORDS.map((one) => <option key={one.id} value={one.id}>{one.words}</option>)}
    </select>
  );
}

function ChosenRow({ row, busy, onSave, onRemove }: { row: HouseRow; busy: boolean; onSave: (section: Section, label: string) => void; onRemove: () => void }) {
  const [label, setLabel] = useState(row.label);
  useEffect(() => setLabel(row.label), [row.label]);
  return (
    <li className="house-set-row" data-house-row={row.entity_id}>
      <input
        className="house-set-name"
        aria-label={`Name for ${row.entity_id}`}
        value={label}
        maxLength={60}
        disabled={busy}
        onChange={(event) => setLabel(event.currentTarget.value)}
        onBlur={() => { if (label.trim() && label !== row.label) onSave(row.section, label); }}
      />
      <span className="house-set-id">{row.entity_id}</span>
      <div className="house-set-acts">
        <SectionPick value={row.section} label={`Section for ${row.label}`} disabled={busy} onPick={(next) => onSave(next, label.trim() || row.label)} />
        <button type="button" className="house-set-btn" disabled={busy} onClick={onRemove}>Take off</button>
      </div>
    </li>
  );
}

function CandidateRow({ candidate, busy, onAdd }: { candidate: HouseCandidate; busy: boolean; onAdd: (section: Section) => void }) {
  const [section, setSection] = useState<Section>(firstSection(candidate));
  return (
    <li className="house-set-row" data-house-candidate={candidate.entity_id}>
      <b className="house-set-label">{candidate.label}</b>
      <span className="house-set-id">{candidate.entity_id}</span>
      <div className="house-set-acts">
        <SectionPick value={section} label={`Section for ${candidate.label}`} disabled={busy} onPick={setSection} />
        <button type="button" className="house-set-btn" disabled={busy} onClick={() => onAdd(section)}>Add</button>
      </div>
    </li>
  );
}

export function HouseSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<HouseItemsPage | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState('');

  async function load() {
    try {
      setPage(await call<HouseItemsPage>(`${HOUSE_PATH}/items`));
    } catch (error) {
      setProblem(problemOf(error));
    }
  }
  useEffect(() => { void load(); }, []);

  async function run(work: () => Promise<unknown>, after = '') {
    setBusy(true);
    setProblem('');
    setSaid('');
    try {
      await work();
      await load();
      if (after) setSaid(after);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const put = (entityId: string, section: Section, label: string) =>
    run(() => call(`${HOUSE_PATH}/items/${encodeURIComponent(entityId)}`, { method: 'PUT', body: JSON.stringify({ section, label }) }));
  const remove = (entityId: string) => run(() => call(`${HOUSE_PATH}/items/${encodeURIComponent(entityId)}`, { method: 'DELETE' }));
  const suggest = () => run(async () => {
    const answer = await call<{ added: number }>(`${HOUSE_PATH}/suggest`, { method: 'POST', body: '{}' });
    setSaid(answer.added ? `Added ${answer.added} from Home Assistant.` : 'Everything Home Assistant suggests is already on the wall.');
  });

  const found = useMemo(() => (page ? findCandidates(page, words) : []), [page, words]);
  const groups = HOUSE_SECTION_WORDS.map((one) => ({ ...one, rows: (page?.items ?? []).filter((row) => row.section === one.id) })).filter((one) => one.rows.length);

  return (
    <section className="wall-settings house-set" aria-label="The House">
      <div className="night-bar">
        <button type="button" className="night-back" onClick={() => go(HUB)}>Back</button>
        <div className="night-title"><h1>The House</h1><p>what the wall shows</p></div>
      </div>
      {problem ? <p className="night-problem" role="alert">{problem}</p> : null}
      {!page ? (problem ? null : <p className="night-loading">Asking Home Assistant…</p>) : (
        <>
          <div className="night-card house-set-card">
            {page.connected ? (
              <>
                <p className="house-set-note">Home Assistant can suggest the cameras, lights, thermostats, doors, alarms and more. Nothing already on the wall changes.</p>
                <button type="button" className="house-set-big" disabled={busy} onClick={() => void suggest()}>Add what Home Assistant suggests</button>
              </>
            ) : <p className="house-set-note">The house is not connected, so there is nothing to pick from yet.</p>}
            {said ? <p className="house-set-said" role="status">{said}</p> : null}
          </div>

          {groups.map((group) => (
            <div key={group.id} className="night-card house-set-card">
              <h2 className="house-set-h">{group.words}</h2>
              <ul className="house-set-list">
                {group.rows.map((row) => (
                  <ChosenRow key={row.entity_id} row={row} busy={busy} onSave={(section, label) => void put(row.entity_id, section, label)} onRemove={() => void remove(row.entity_id)} />
                ))}
              </ul>
            </div>
          ))}

          {page.connected ? (
            <div className="night-card house-set-card">
              <h2 className="house-set-h">Add another device</h2>
              <input className="house-set-search" type="search" placeholder="Find by name, like garage or porch" aria-label="Find a device by name" value={words} onChange={(event) => setWords(event.currentTarget.value)} />
              {found.length ? (
                <ul className="house-set-list">
                  {found.map((candidate) => (
                    <CandidateRow key={candidate.entity_id} candidate={candidate} busy={busy} onAdd={(section) => void put(candidate.entity_id, section, candidate.label)} />
                  ))}
                </ul>
              ) : words.trim() ? <p className="house-set-note">Nothing by that name that the wall can show.</p> : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
