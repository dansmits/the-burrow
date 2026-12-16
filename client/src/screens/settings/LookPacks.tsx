/**
 * Look packs on Wall settings → Theme (docs/LOOK-PACKS.md; approved mockup
 * var/mockup-theme-fairytale.html, the console frame): install a pack from a
 * zip, wear one or none, take one away. The server checks everything in the
 * zip and says what is wrong in words; this page shows that line as it is.
 * A pack stays on this server; it is never part of the Burrow's code.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.ts';
import { HOUSE_THEME_OPTIONS } from '../../../../shared/themes.ts';
import { LOOKS } from '../../../../shared/christmas.ts';
import type { PackListing } from '../../../../shared/look-packs.ts';

/** A built-in look's name, for "on Briar Rose". */
export function baseName(base: string): string {
  return HOUSE_THEME_OPTIONS.find((option) => option.id === base)?.name
    ?? LOOKS.find((look) => look.theme === base)?.name
    ?? base;
}

/** What a pack brings, in words: "6 pictures · 2 colours · Merry with the fairy orb". */
export function packWords(pack: PackListing): string {
  const parts: string[] = [];
  parts.push(pack.slots.length === 1 ? '1 picture' : `${pack.slots.length} pictures`);
  if (pack.tokens) parts.push(pack.tokens === 1 ? '1 colour' : `${pack.tokens} colours`);
  const orb = pack.assistant.orb === 'fairies' ? 'the fairy orb' : pack.assistant.orb === 'hud' ? 'the HUD orb' : pack.assistant.orb === 'gold' ? 'the gold orb' : '';
  if (pack.assistant.name || orb) parts.push([pack.assistant.name, orb && (pack.assistant.name ? `with ${orb}` : orb)].filter(Boolean).join(' '));
  return parts.join(' · ');
}

export type LookPacksViewProps = {
  packs: PackListing[] | null;
  problem: string;
  busy: boolean;
  onInstall: (file: File) => void;
  onWear: (id: string | null) => void;
  onRemove: (id: string) => void;
};

export function LookPacksView({ packs, problem, busy, onInstall, onWear, onRemove }: LookPacksViewProps) {
  const input = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <div className="theme-card look-packs" aria-label="Look packs">
      <h2>Look packs</h2>
      <p>Your own pictures, colours and assistant on top of a look. A pack stays on this server and is never part of the Burrow's code, so art you may use at home stays at home.</p>
      {problem ? <p className="theme-problem" role="alert">{problem}</p> : null}
      {packs === null ? <p className="theme-loading">Reading the look packs…</p> : (
        <ul className="look-pack-list">
          {packs.map((pack) => (
            <li key={pack.id} className="look-pack" data-worn={pack.worn ? 'true' : undefined}>
              <div className="look-pack-words">
                <b>{pack.name}{pack.worn ? <em> · worn now</em> : null}</b>
                <span>on {baseName(pack.base)} · {packWords(pack)}</span>
              </div>
              {asking === pack.id ? (
                <div className="look-pack-actions">
                  <span className="look-pack-ask">Take {pack.name} away?</span>
                  <button type="button" className="look-pack-btn is-danger" disabled={busy} onClick={() => { setAsking(null); onRemove(pack.id); }}>Remove</button>
                  <button type="button" className="look-pack-btn" onClick={() => setAsking(null)}>Keep</button>
                </div>
              ) : (
                <div className="look-pack-actions">
                  {pack.worn
                    ? <button type="button" className="look-pack-btn" disabled={busy} onClick={() => onWear(null)}>Stop wearing</button>
                    : <button type="button" className="look-pack-btn is-main" disabled={busy} onClick={() => onWear(pack.id)}>Wear this look</button>}
                  <button type="button" className="look-pack-btn" disabled={busy} onClick={() => setAsking(pack.id)}>Remove…</button>
                </div>
              )}
            </li>
          ))}
          {packs.length === 0 ? <li className="look-pack-none">No look packs yet.</li> : null}
        </ul>
      )}
      <input ref={input} type="file" accept=".zip,application/zip" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) onInstall(file);
      }} />
      <button type="button" className="look-pack-btn is-main look-pack-install" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Working…' : 'Install a look pack (.zip)'}
      </button>
      <p className="look-pack-help">A zip with look.json at its top and its pictures beside it (PNG, JPEG, GIF or WebP, 8 MB each, 25 MB in all). Installing a pack with the same id replaces it.</p>
    </div>
  );
}

/** Reads the packs, and shows each change's own answer. `onWorn` tells the Theme page the house's look changed. */
export function LookPacks({ onWorn }: { onWorn: () => void }) {
  const [packs, setPacks] = useState<PackListing[] | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.lookPacks()
      .then((answer) => { if (live) setPacks(answer.packs); })
      .catch((error: unknown) => { if (live) setProblem(error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.'); });
    return () => { live = false; };
  }, []);

  async function run(work: () => Promise<{ packs: PackListing[] }>, wears: boolean) {
    setBusy(true);
    setProblem('');
    try {
      const answer = await work();
      setPacks(answer.packs);
      if (wears) onWorn();
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <LookPacksView
      packs={packs}
      problem={problem}
      busy={busy}
      onInstall={(file) => void run(() => api.installLookPack(file), false)}
      onWear={(id) => void run(() => api.wearLookPack(id), true)}
      onRemove={(id) => void run(() => api.removeLookPack(id), packs?.find((pack) => pack.id === id)?.worn ?? false)}
    />
  );
}
