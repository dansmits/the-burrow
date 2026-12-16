/**
 * The family's surname: the name at the top of every page (2026-12-16, Dan).
 * BURROW_FAMILY_NAME on the server fixes it; otherwise a parent is asked for
 * it on first sign-in (FamilyNamePrompt) and can change it here, in
 * Settings › Household › Family name. Saved by the House module
 * (server/modules/map/family-name.ts).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { call, type HouseBranding } from '../../api.ts';
// Types only from sections.tsx: it imports this file.
import type { WallSettingsSectionProps } from './sections.tsx';
import './family-name.css';

export const FAMILY_NAME_PATH = '/api/m/map/family-name';
export const FAMILY_NAME_MAX = 30;

export type FamilyNamePage = { surname: string | null; from_env: boolean };

/**
 * The words at the top of every page: "The Rivera" once the family's surname is
 * set (a name already starting "The" is kept as typed), the house name until then.
 */
export function wordmarkName(branding: Pick<HouseBranding, 'houseName' | 'familyName'> | undefined): string {
  const surname = branding?.familyName?.trim();
  if (surname) return /^the\s/i.test(surname) ? surname : `The ${surname}`;
  return branding?.houseName?.trim() || 'The Burrow';
}

/** What is wrong with a typed surname, or null when it can be saved. Mirrors the server's cleanFamilyName. */
export function familyNameProblem(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return 'Type your family name.';
  if (Array.from(name).length > FAMILY_NAME_MAX) return `Keep it to ${FAMILY_NAME_MAX} letters.`;
  if (!/^\p{L}[\p{L}\p{M} '’.-]*$/u.test(name)) return 'Use letters only (spaces, hyphens and apostrophes are fine).';
  return null;
}

function saveFamilyName(surname: string): Promise<FamilyNamePage> {
  return call<FamilyNamePage>(FAMILY_NAME_PATH, { method: 'PUT', body: JSON.stringify({ surname: surname.replace(/\s+/g, ' ').trim() }) });
}

function FamilyNameForm({ initial, onSaved, submitLabel }: { initial: string; onSaved: (page: FamilyNamePage) => void; submitLabel: string }) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = familyNameProblem(value);
    if (problem) { setMessage(problem); return; }
    setSaving(true);
    setMessage('');
    try {
      const page = await saveFamilyName(value);
      setMessage('Saved.');
      onSaved(page);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The name could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  }
  const preview = familyNameProblem(value) ? null : wordmarkName({ houseName: '', familyName: value });
  return (
    <form className="family-name-form" onSubmit={(event) => void submit(event)}>
      <label className="family-name-label" htmlFor="family-name-input">Family surname</label>
      <input id="family-name-input" className="field" value={value} maxLength={FAMILY_NAME_MAX + 10} autoComplete="family-name"
        placeholder="Rivera" disabled={saving} onChange={(event) => { const next = event.target.value; setValue(next); setMessage(''); }} />
      <p className="family-name-preview">{preview ? <>The top of every page will read <b>{preview}</b>.</> : 'This is the name at the top of every page.'}</p>
      <div className="family-name-actions">
        <button type="submit" className="btn" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
        {message ? <span role="status">{message}</span> : null}
      </div>
    </form>
  );
}

/** The app reads the session again on window focus (App.tsx), which carries the new name to the sidebar. */
function refreshWordmark(): void {
  window.dispatchEvent(new Event('focus'));
}

export function FamilyNameSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<FamilyNamePage | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    call<FamilyNamePage>(FAMILY_NAME_PATH)
      .then((answer) => { if (live) setPage(answer); })
      .catch(() => { if (live) setProblem('The family name could not be read. Try again in a moment.'); });
    return () => { live = false; };
  }, []);
  return (
    <section className="family-name" aria-label="Family name">
      <header className="family-name-head">
        <button type="button" className="btn btn-quiet family-name-back" onClick={() => go('/settings')}>Back</button>
        <div><h1 className="page-title">Family name</h1><p className="family-name-sub">the name at the top of every page</p></div>
      </header>
      <div className="card family-name-card">
        {problem ? <p role="alert">{problem}</p> : !page ? <p>Reading…</p> : page.from_env ? (
          <p>The top of every page reads <b>{wordmarkName({ houseName: '', familyName: page.surname })}</b>. It is set on the server by <code>BURROW_FAMILY_NAME</code>, so change it there.</p>
        ) : (
          <FamilyNameForm initial={page.surname ?? ''} submitLabel="Save" onSaved={(next) => { setPage(next); refreshWordmark(); }} />
        )}
      </div>
    </section>
  );
}

/** The first-sign-in ask: shown to a parent while no family name is set, until one is saved. */
export function FamilyNamePrompt({ onSaved }: { onSaved: () => void }) {
  return (
    <div className="family-name-overlay" role="dialog" aria-modal="true" aria-labelledby="family-name-ask">
      <div className="card family-name-card">
        <h2 id="family-name-ask">What is your family's surname?</h2>
        <p>It goes at the top of every page. You can change it later in Settings, under Household.</p>
        <FamilyNameForm initial="" submitLabel="Save and continue" onSaved={() => onSaved()} />
      </div>
    </div>
  );
}
