/**
 * The parents' wall settings, Burrow Koin: which kids earn (run ISA wall-kit, ISC-139):
 * lane G's file, one section of /settings (Settings.tsx). A parent
 * signed in on a phone sets it here; nothing in it is reachable from the wall.
 *
 * Only the girls are listed: a parent and a guest never earn. Each switch says
 * On or Off in words. Switching a girl off keeps what she has; she earns
 * nothing new until she is switched on again.
 */
import { useRef, useState } from 'react';
import type { WallSettingsSectionProps } from '../sections.tsx';
import { KitPicture } from '../../../wall/kit/KitPicture.tsx';
import { KoinHead, KoinWaiting, useKoinSource } from './KoinParts.tsx';
import { koinWords, sendEarns, sendFailureWords, type KoinFamily } from './koin-client.ts';

export const READY: boolean = true;

/** Each kid's balance and earn switch. `picked`: inside Tasks & credits, the kid the section's picker chose (on a phone
 *  only hers is drawn; at desk width every kid's sits side by side, hers marked). */
export function EarnersView({ family, saving, message, onEarns, picked = null }: { family: KoinFamily; saving: string | null; message: string; onEarns: (girl: string, earns: boolean) => void; picked?: string | null }) {
  return (
    <>
      <div className="koin-balances" aria-label="Who earns credits">
        {family.people.map((girl) => (
          <section key={girl.id} className={`card koin-card koin-balance${girl.id === picked ? ' is-picked' : ''}`} aria-label={`${girl.name}: ${koinWords(girl.balance)}`}>
            <div className="koin-balance-top">
              <span className="koin-balance-coin" aria-hidden="true"><KitPicture place="root" name="koin" on="card" size={56} /></span>
              <div><b className="koin-balance-n">{girl.balance < 0 ? `−${-girl.balance}` : girl.balance}</b><span>{girl.name} · {girl.balance < 0 ? 'owes credits' : girl.balance === 1 ? 'credit' : 'credits'}</span></div>
            </div>
            <button type="button" className="btn btn-quiet koin-switch" aria-pressed={girl.earns} disabled={saving !== null} data-koin-girl={girl.id} onClick={() => onEarns(girl.id, !girl.earns)}>
              <span>{girl.name} earns credits{picked === null ? <small className="koin-switch-has">{koinWords(girl.balance)}</small> : null}</span><b className="koin-switch-word">{girl.earns ? 'On' : 'Off'}</b>
            </button>
          </section>
        ))}
      </div>
      <p className="koin-note koin-ground-note">Switched off, a kid keeps what they have and earns nothing new. Parents never earn.</p>
      {message ? <p className="koin-message" role="status">{message}</p> : null}
    </>
  );
}

export function EarnersSection({ go, kid }: WallSettingsSectionProps & { kid?: string }) {
  const { family, problem, reload } = useKoinSource();
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  // One switch at a time: every switch waits while a write is out (the same rule as what jobs pay).
  const sending = useRef(false);
  const onEarns = async (girl: string, earns: boolean) => {
    if (sending.current) return;
    sending.current = true;
    setSaving(girl); setMessage('');
    try { await sendEarns(girl, earns); await reload(); }
    catch (error) { setMessage(sendFailureWords(error, 'Tap again to set it: on or off is set, not added.')); }
    finally { sending.current = false; setSaving(null); }
  };
  return (
    <section className="koin-page" aria-label="Who earns credits">
      <KoinHead title="Who earns credits" sub="the kids a parent switches on" go={go} />
      {family ? <EarnersView family={family} picked={kid ?? null} saving={saving} message={message} onEarns={(girl, earns) => void onEarns(girl, earns)} /> : <KoinWaiting problem={problem} message={message} opening="Opening who earns…" />}
    </section>
  );
}
