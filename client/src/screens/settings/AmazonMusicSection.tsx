/**
 * The parents' settings, AMAZON MUSIC (approved mockup var/mockup-music-amazon.html, P1–P2): turn
 * Amazon Music on in Browse, and keep the family's Amazon playlists, stations and genres by the
 * name the Amazon Music app shows (server/modules/music/amazon.ts). Try asks the wall's Echo for
 * one, so a parent hears whether Alexa found the right one before the family sees it.
 */
import { useEffect, useState } from 'react';
import { api, type AmazonKeeper, type AmazonKind } from '../../api.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.tsx';
import './night-hours.css';
import './house-section.css';
import './tap-sounds-section.css';
import './alexa-lists-section.css';
import './amazon-music-section.css';

export const READY: boolean = true;
const HUB = '/settings';
const KINDS: readonly { id: AmazonKind; label: string }[] = [{ id: 'playlist', label: 'Playlist' }, { id: 'station', label: 'Station' }, { id: 'genre', label: 'Genre' }];
const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');

export function AmazonMusicSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<AmazonKeeper | null>(null);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<AmazonKind>('playlist');

  const load = async () => { try { setPage(await api.amazonKeeper()); } catch (error) { setProblem(problemOf(error)); } };
  useEffect(() => { void load(); }, []);

  async function run(work: () => Promise<unknown>) {
    setBusy(true); setProblem(''); setSaid('');
    try { await work(); await load(); } catch (error) { setProblem(problemOf(error)); } finally { setBusy(false); }
  }
  const home = page?.echos.find((e) => e.id === page.home)?.name ?? '';
  const tryPick = async (pick: AmazonKeeper['picks'][number]) => {
    setProblem(''); setSaid('');
    try {
      const answer = await api.amazonTry(pick);
      if (answer.ok) setSaid(`Asked ${answer.echo_name}: “${answer.sentence}”.`); else setProblem(answer.message);
    } catch (error) { setProblem(problemOf(error)); }
  };
  const add = () => void run(async () => { await api.amazonAddPick(name, kind); setName(''); });

  return (
    <section className="wall-settings house-set" aria-label="Amazon Music">
      <div className="night-bar">
        <button type="button" className="night-back" onClick={() => go(HUB)}>Back</button>
        <div className="night-title"><h1>Amazon Music</h1><p>played by Alexa</p></div>
      </div>
      {problem ? <p className="night-problem" role="alert">{problem}</p> : null}
      {!page ? (problem ? null : <p className="night-loading">Loading…</p>) : (
        <>
          <div className="night-card house-set-card">
            <div className="alexa-on">
              <b>Amazon Music in Browse</b>
              <button type="button" className="snd-toggle" role="switch" aria-checked={page.on} aria-label="Amazon Music in Browse" disabled={busy}
                onClick={() => void run(() => api.amazonSetOn(!page.on))} />
            </div>
            <p className="house-set-note">The wall and phones find music, then ask an Echo to play it from Amazon Music, as if someone said it. Alexa plays in one Echo at a time.</p>
            {!page.connected ? <p className="house-set-note">The house is not connected, so no Echo can be asked yet.</p>
              : !page.echos.length ? <p className="house-set-note">Home Assistant has no Echos. Add its Alexa Devices integration, signed in with the Amazon account the Echos are on.</p> : null}
            {said ? <p className="house-set-said" role="status">{said}</p> : null}
          </div>
          <div className="night-card house-set-card">
            <h2 className="house-set-h">Our playlists &amp; stations · {page.picks.length}</h2>
            {page.picks.length ? (
              <ul className="house-set-list">
                {page.picks.map((pick) => (
                  <li key={pick.id} className="house-set-row amz-row" data-amazon-pick={pick.id}>
                    <div className="amz-words"><b className="house-set-label">{pick.name}</b><span className="amz-kind">{KINDS.find((k) => k.id === pick.kind)?.label}</span></div>
                    <div className="house-set-acts">
                      <button type="button" className="house-set-btn" disabled={busy || !page.home} onClick={() => void tryPick(pick)}>Try</button>
                      <button type="button" className="house-set-btn" aria-label={`Take off ${pick.name}`} disabled={busy} onClick={() => void run(() => api.amazonRemovePick(pick.id))}>Take off</button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="house-set-note">None yet. Add the playlists and stations the family plays.</p>}
            <label className="amz-add">
              <span className="house-set-note">Name, as the Amazon Music app shows it</span>
              <input className="house-set-name" value={name} maxLength={80} disabled={busy} onChange={(e) => { const value = e.currentTarget.value; setName(value); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) add(); }} />
            </label>
            <div className="amz-kinds" role="radiogroup" aria-label="What it is">
              {KINDS.map((k) => <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className="house-set-btn" disabled={busy} onClick={() => setKind(k.id)}>{k.label}</button>)}
            </div>
            <button type="button" className="house-set-big" disabled={busy || !name.trim()} onClick={add}>Add</button>
            {home ? <p className="house-set-note">Try plays it on {home} so you can hear whether Alexa found the right one.</p> : null}
          </div>
          <div className="night-card house-set-card">
            <h2 className="house-set-h">Worth doing once</h2>
            <p className="house-set-note">Turn off voice purchasing in the Alexa app. The Burrow only ever says “play …”, but it’s a sensible backstop.</p>
          </div>
        </>
      )}
    </section>
  );
}
