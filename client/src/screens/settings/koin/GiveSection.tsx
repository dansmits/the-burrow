/**
 * The parents' wall settings, Burrow Koin given or taken by hand, with a reason (run ISA wall-kit, ISC-85):
 * lane G's file, one section of /settings (Settings.tsx). A parent
 * signed in on a phone sets it here; nothing in it is reachable from the wall.
 *
 * Approved mockup beats-9-parents.html, screen 3: pick a girl, Give or Take,
 * how many, why; the page shows her balance before and after, and one tap
 * sends it. A take never puts her below zero. The entry carries its own key,
 * kept until the server answers, so a retry never gives twice.
 */
import { useRef, useState } from 'react';
import type { WallSettingsSectionProps } from '../sections.tsx';
import { GirlPicker, KoinHead, KoinWaiting, useKoinSource } from './KoinParts.tsx';
import { entryWords, handCheck, koinWords, newRequestKey, sendFailureWords, sendHand, type KoinFamily } from './koin-client.ts';

export const READY: boolean = true;

export const HAND_CHOICES = [1, 2, 5, 10] as const;

export type GiveDraft = { girl: string | null; give: boolean; amount: number; reason: string };
export type GiveActions = { onDraft: (draft: GiveDraft) => void; onSend: () => void };

/** `picker`: false inside Settings › Tasks & credits, whose own picker chose her; there her history is shown open. */
export function GiveView({ family, draft, saving, message, actions, picker = true }: { family: KoinFamily; draft: GiveDraft; saving: boolean; message: string; actions: GiveActions; picker?: boolean }) {
  const girl = family.people.find((p) => p.id === draft.girl) ?? null;
  const check = girl ? handCheck(girl, draft.give, draft.amount, draft.reason) : null;
  const set = (change: Partial<GiveDraft>) => { if (!saving) actions.onDraft({ ...draft, ...change }); };
  return (
    <>
      {picker ? <GirlPicker girls={family.people} picked={draft.girl} onPick={(id) => set({ girl: id })} note="balance" /> : null}
      {girl ? (
        <>
        <section className="card koin-card" aria-label={`Give or take for ${girl.name}`}>
          {picker ? null : <h2 className="label">Give or take</h2>}
          <div className="koin-choice koin-seg" role="group" aria-label="Give or take">
            <button type="button" className="btn btn-quiet" aria-pressed={draft.give} disabled={saving} onClick={() => set({ give: true })}>Give</button>
            <button type="button" className="btn btn-quiet" aria-pressed={!draft.give} disabled={saving} onClick={() => set({ give: false })}>Take</button>
          </div>
          <div className="koin-choice" role="group" aria-label="How many">
            {HAND_CHOICES.map((n) => <button type="button" key={n} className="btn btn-quiet" aria-pressed={draft.amount === n} disabled={saving} onClick={() => set({ amount: n })}>{n}</button>)}
          </div>
          <label className="tasks-field">Or type how many
            <input type="number" inputMode="numeric" min={1} max={1000} step={1} value={draft.amount || ''} disabled={saving}
              onChange={(e) => { const amount = Number(e.currentTarget.value); set({ amount }); }} />
          </label>
          <label className="tasks-field">Why (they read this at the wall)
            <input type="text" maxLength={140} value={draft.reason} disabled={saving} onChange={(e) => { const reason = e.currentTarget.value; set({ reason }); }} />
          </label>
          {check?.ok ? <p className="koin-after">{girl.name}: {koinWords(girl.balance)}, then {koinWords(check.after)}</p> : null}
          {check && !check.ok ? <p className="koin-why">{check.why}</p> : null}
          <button type="button" className="btn koin-send" disabled={saving || !check?.ok} onClick={actions.onSend}>{check?.ok ? check.label : draft.give ? 'Give' : 'Take'}</button>
          {picker && girl.history.length ? (
            <details className="koin-history"><summary>{girl.name}'s newest credits</summary>
              <ul>{girl.history.slice(0, 10).map((entry) => <li key={entry.seq}>{entryWords(entry)}</li>)}</ul>
            </details>
          ) : null}
        </section>
        {picker ? null : (
          <section className="card koin-card" aria-label={`${girl.name}'s history`}>
            <h2 className="label">{girl.name}’s history <em>newest first</em></h2>
            {girl.history.length ? <ul className="koin-ledger">{girl.history.slice(0, 12).map((entry) => <li key={entry.seq} data-sign={entry.amount < 0 ? 'minus' : 'plus'}>{entryWords(entry)}</li>)}</ul> : <p className="koin-note">Nothing yet. Ticks, gifts and requests show here.</p>}
          </section>
        )}
        </>
      ) : <p className="koin-empty">{picker ? 'Pick a kid to give or take credits.' : 'Only the kids have credits. Pick a kid above.'}</p>}
      {message ? <p className="koin-message" role="status">{message}</p> : null}
    </>
  );
}

export function GiveSection({ go, kid }: WallSettingsSectionProps & { kid?: string }) {
  const { family, problem, reload } = useKoinSource();
  const [own, setDraft] = useState<GiveDraft>({ girl: null, give: true, amount: 5, reason: '' });
  // Inside Tasks & credits the section's picker names her; a new person is a new entry, so it gets a new key.
  const draft = kid === undefined ? own : { ...own, girl: kid };
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const savingRef = useRef(false);
  // One key per entry: a new draft gets a new key, a retry of the same draft keeps it.
  const key = useRef(newRequestKey());
  const lastKid = useRef(kid);
  if (lastKid.current !== kid) { lastKid.current = kid; key.current = newRequestKey(); }
  const onDraft = (next: GiveDraft) => {
    if (savingRef.current) return;
    // Tapping what is already picked changes nothing, so it keeps the key: a retry after a lost answer never gives twice.
    const same = next.girl === draft.girl && next.give === draft.give && next.amount === draft.amount && next.reason === draft.reason;
    if (!same) key.current = newRequestKey();
    setDraft(next); setMessage('');
  };
  const onSend = async () => {
    if (savingRef.current) return;
    const girl = family?.people.find((p) => p.id === draft.girl);
    if (!girl || !handCheck(girl, draft.give, draft.amount, draft.reason).ok) return;
    const sent = { ...draft }, requestKey = key.current;
    savingRef.current = true;
    setSaving(true); setMessage('');
    try {
      const answer = await sendHand({ user_id: girl.id, amount: sent.give ? sent.amount : -sent.amount, reason: sent.reason.trim(), request_key: requestKey });
      key.current = newRequestKey();
      if (answer.state === 'cannot_afford') setMessage(`${girl.name} has ${koinWords(answer.balance)}. Taking can't put them below zero.`);
      else { setMessage(`${sent.give ? 'Given' : 'Taken'}. ${girl.name} now has ${koinWords(answer.balance)}.`); setDraft({ ...sent, reason: '' }); }
      await reload();
    } catch (error) {
      // The key is kept, so tapping the same button again is answered with the first entry if it was saved.
      setMessage(sendFailureWords(error, `Tap ${sent.give ? 'Give' : 'Take'} again to check: it will not ${sent.give ? 'give' : 'take'} twice. Change anything first and it is a new entry.`));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  return (
    <section className="koin-page" aria-label="Give or take credits">
      <KoinHead title="Give or take" sub="credits by hand" go={go} />
      {family ? <GiveView family={family} draft={draft} saving={saving} message={message} picker={kid === undefined} actions={{ onDraft, onSend: () => void onSend() }} /> : <KoinWaiting problem={problem} message={message} opening="Opening the kids’ credits…" />}
    </section>
  );
}
