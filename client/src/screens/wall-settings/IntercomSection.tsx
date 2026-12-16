/**
 * The parents' wall settings, INTERCOM (approved mockup
 * var/mockup-intercom-settings.html, Dan 2026-12-15): which of the Echos Home
 * Assistant has the wall's CALL button can reach, and what each room is called
 * on the wall's CALL sheet (server/modules/map/intercom.ts).
 *
 * The first visit finds every Echo ticked. An Echo Home Assistant gains later
 * comes in off and marked New; one it no longer has stays, struck through,
 * until a parent takes it off. A tick saves as it is tapped, a name when the
 * box is left. Test says one short line on that Echo, to tell which is which.
 * Nothing here is reachable from the wall.
 */
import { useEffect, useState } from 'react';
import { call } from '../../api.ts';
import { Icon } from '../../icons.tsx';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.ts';
import './night-hours.css';
import './house-section.css';
import './intercom-section.css';

export const READY: boolean = true;

export const INTERCOM_PATH = '/api/m/map/intercom';
const HUB = '/wall-settings';

export type IntercomEcho = { entity_id: string; name: string; ha_name: string; on: boolean; new: boolean; gone: boolean };
export type IntercomPage = { connected: boolean; set_up: boolean; echos: IntercomEcho[]; max_on: number };

/** The page as a parent reads it; the hub's badge counts its new Echos. */
export function readIntercom(): Promise<IntercomPage> {
  return call<IntercomPage>(INTERCOM_PATH);
}

/** How many Echos are new since a parent last looked: the hub's badge. */
export function newEchos(page: IntercomPage | null): number {
  return page ? page.echos.filter((echo) => echo.new).length : 0;
}

/** The note under the title: how many Echos Home Assistant has. */
export function echoCount(page: IntercomPage): string {
  const have = page.echos.filter((echo) => !echo.gone).length;
  return `The wall's CALL button says a line on the Echos ticked here. Home Assistant has ${have === 1 ? '1 Echo' : `${have}`}.`;
}

const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');

function EchoRow({ echo, isNew, busy, onTick, onName, onTest, onRemove }: {
  echo: IntercomEcho; isNew: boolean; busy: boolean;
  onTick: () => void; onName: (name: string) => void; onTest: () => void; onRemove: () => void;
}) {
  const [name, setName] = useState(echo.name);
  useEffect(() => setName(echo.name), [echo.name]);
  if (echo.gone) {
    return (
      <li className="house-set-row icom-row icom-gone" data-intercom-echo={echo.entity_id}>
        <div className="icom-top"><b className="house-set-label">{echo.name}</b></div>
        <p className="house-set-note">Home Assistant no longer has this Echo, so the wall can't call it.</p>
        <div className="icom-foot">
          <span className="icom-ha">{echo.entity_id}</span>
          <button type="button" className="house-set-btn" disabled={busy} onClick={onRemove}>Take off</button>
        </div>
      </li>
    );
  }
  return (
    <li className={isNew ? 'house-set-row icom-row icom-new' : 'house-set-row icom-row'} data-intercom-echo={echo.entity_id}>
      <div className="icom-top">
        <button
          type="button"
          className="icom-tick"
          role="checkbox"
          aria-checked={echo.on}
          aria-label={`Call ${echo.name}`}
          disabled={busy}
          onClick={onTick}
        >
          <Icon name="check" className="icom-check" />
        </button>
        <input
          className="house-set-name"
          aria-label={`Room name for ${echo.ha_name}`}
          value={name}
          maxLength={40}
          disabled={busy}
          onChange={(event) => setName(event.currentTarget.value)}
          onBlur={() => { if (name.trim() !== echo.name) onName(name); }}
        />
        {isNew ? <span className="icom-badge">New</span> : null}
      </div>
      <div className="icom-foot">
        <span className="icom-ha">In Home Assistant: {echo.ha_name}</span>
        <button type="button" className="house-set-btn" onClick={onTest}>Test</button>
      </div>
    </li>
  );
}

export function IntercomSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<IntercomPage | null>(null);
  // The Echos that were new when the page opened: they keep their New mark for this visit.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');

  async function load() {
    try {
      setPage(await readIntercom());
    } catch (error) {
      setProblem(problemOf(error));
    }
  }

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const first = await readIntercom();
        if (!live) return;
        setPage(first);
        setFresh(new Set(first.echos.filter((echo) => echo.new).map((echo) => echo.entity_id)));
        // Keep what this visit showed: the first visit's ticks, and every new Echo off.
        if (first.connected) await call(`${INTERCOM_PATH}/seen`, { method: 'POST', body: '{}' });
        if (live) await load();
      } catch (error) {
        if (live) setProblem(problemOf(error));
      }
    })();
    return () => { live = false; };
  }, []);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setProblem('');
    setSaid('');
    try {
      await work();
      await load();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const put = (echo: IntercomEcho, change: { on?: boolean; name?: string }) =>
    run(() => call(`${INTERCOM_PATH}/${encodeURIComponent(echo.entity_id)}`, { method: 'PUT', body: JSON.stringify(change) }));
  const remove = (echo: IntercomEcho) => run(() => call(`${INTERCOM_PATH}/${encodeURIComponent(echo.entity_id)}`, { method: 'DELETE' }));
  // Test changes nothing, so it does not wait for a save in flight: a name typed and then Test still says the line.
  const test = async (echo: IntercomEcho) => {
    setProblem('');
    setSaid('');
    try {
      const answer = await call<{ ok: boolean; line?: string; name?: string }>(`${INTERCOM_PATH}/test`, { method: 'POST', body: JSON.stringify({ entity_id: echo.entity_id }) });
      setSaid(`Said "${answer.line ?? ''}" in the ${answer.name ?? echo.name}.`);
    } catch (error) {
      setProblem(problemOf(error));
    }
  };

  // New Echos first, as the server lists them; those marked new when the page opened stay first for this visit.
  const echos = page ? [...page.echos].sort((a, b) => Number(fresh.has(b.entity_id)) - Number(fresh.has(a.entity_id))) : [];

  return (
    <section className="wall-settings house-set" aria-label="Intercom">
      <div className="night-bar">
        <button type="button" className="night-back" onClick={() => go(HUB)}>Back</button>
        <div className="night-title"><h1>Intercom</h1><p>which Echos the wall calls</p></div>
      </div>
      {problem ? <p className="night-problem" role="alert">{problem}</p> : null}
      {!page ? (problem ? null : <p className="night-loading">Asking Home Assistant…</p>) : !page.connected ? (
        <div className="night-card house-set-card">
          <p className="house-set-note">The house is not connected, so there are no Echos to pick from yet.</p>
        </div>
      ) : !echos.length ? (
        <>
          <div className="night-card house-set-card">
            <h2 className="house-set-h">No Echos yet</h2>
            <p className="house-set-note">Home Assistant has no Echo that can announce. Add Home Assistant's Alexa Devices integration, sign in with the Amazon account the Echos are on, then come back here.</p>
            <button type="button" className="house-set-big" disabled={busy} onClick={() => void run(async () => {})}>Look again</button>
          </div>
          <p className="icom-ground">Until an Echo is ticked, the wall has no CALL button.</p>
        </>
      ) : (
        <>
          <div className="night-card house-set-card">
            <p className="house-set-note">{echoCount(page)}</p>
            {said ? <p className="house-set-said" role="status">{said}</p> : null}
          </div>
          <div className="night-card house-set-card">
            <h2 className="house-set-h">Echos</h2>
            <ul className="house-set-list">
              {echos.map((echo) => (
                <EchoRow
                  key={echo.entity_id}
                  echo={echo}
                  isNew={fresh.has(echo.entity_id) && !echo.gone}
                  busy={busy}
                  onTick={() => void put(echo, { on: !echo.on })}
                  onName={(name) => void put(echo, { name })}
                  onTest={() => void test(echo)}
                  onRemove={() => void remove(echo)}
                />
              ))}
            </ul>
          </div>
          <p className="icom-ground">Names are what the wall's CALL sheet shows. Clear a name to go back to Home Assistant's.</p>
        </>
      )}
    </section>
  );
}
