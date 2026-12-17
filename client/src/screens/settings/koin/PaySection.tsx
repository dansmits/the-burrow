/**
 * The parents' wall settings, Burrow Koin: what each task and zone pays (run ISA wall-kit, ISC-76, ISC-121):
 * lane G's file, one section of /settings (Settings.tsx). A parent
 * signed in on a phone sets it here; nothing in it is reachable from the wall.
 *
 * Approved mockup beats-9-parents.html, screen 4: pick a girl, her switch, and
 * each of her tasks and zones with Less and More in whole Koin. A task pays the
 * same for every girl who does it; a change pays from the next tick on. One tap
 * sends it: there is no Save step.
 */
import { useContext, useRef, useState } from 'react';
import type { WallSettingsSectionProps } from '../sections.tsx';
import { GirlPicker, KoinHead, KoinInsideSlot, KoinWaiting, useKoinSource } from './KoinParts.tsx';
import { payWords, sendEarns, sendFailureWords, sendPay, stepPay, tasksOf, type KoinFamily, type KoinTask } from './koin-client.ts';
import { creditWords } from '../../../../../shared/credits.ts';

export const READY: boolean = true;

export type PayActions = { onPick: (girl: string) => void; onEarns: (girl: string, earns: boolean) => void; onPay: (task: KoinTask, koin: number) => void };

/** `picker`: false inside Settings › Tasks & credits, whose own picker chose her; her earn switch lives on Balances there (`onBalances`). */
export function PayView({ family, picked, saving, message, actions, picker = true, onBalances }: { family: KoinFamily; picked: string | null; saving: string | null; message: string; actions: PayActions; picker?: boolean; onBalances?: () => void }) {
  const girl = family.people.find((p) => p.id === picked) ?? null;
  const tasks = girl ? tasksOf(family, girl.id) : [];
  return (
    <>
      {picker ? <GirlPicker girls={family.people} picked={picked} onPick={actions.onPick} note="none" /> : null}
      {girl && !picker && !girl.earns ? (
        <section className="card koin-card koin-off" aria-label={`${girl.name} is not earning credits`}>
          <b>{girl.name} isn’t earning credits</b>
          <p className="koin-note">Her jobs still show on the wall; they just don’t pay. What they pay is kept for when she earns again.</p>
          {onBalances ? <button type="button" className="btn btn-quiet koin-send" onClick={onBalances}>Turn it on in Balances</button> : null}
        </section>
      ) : null}
      {girl && (picker || girl.earns) ? (
        <section className="card koin-card" aria-label={`What ${girl.name}'s jobs pay`}>
          {picker ? <button type="button" className="btn btn-quiet koin-switch" aria-pressed={girl.earns} disabled={saving !== null} onClick={() => actions.onEarns(girl.id, !girl.earns)}>
            <span>{girl.name} earns credits</span><b className="koin-switch-word">{girl.earns ? 'On' : 'Off'}</b>
          </button> : <h2 className="label">{girl.name}’s jobs <em>whole credits per tick</em></h2>}
          {tasks.length ? null : <p className="koin-empty">{girl.name} has no tasks or zones yet.</p>}
          {tasks.map((task) => (
            <div className="koin-pay" key={task.id} data-koin-task={task.id}>
              <div className="koin-pay-text">
                <b>{/ zone$/i.test(task.name) ? <span className="koin-zone">Zone</span> : null}{task.name}</b>
                <span>{payWords(task)}{task.who.length > 1 ? ' · the same for everyone who does it' : ''}</span>
              </div>
              <div className="koin-step" role="group" aria-label={`What ${task.name} pays`}>
                <button type="button" className="btn btn-quiet" aria-label={`Pay less for ${task.name}`} disabled={saving !== null || (task.pays ?? 0) <= 0} onClick={() => actions.onPay(task, stepPay(task.pays, -1))}>−</button>
                <span className="koin-value">{task.pays ?? 0}</span>
                <button type="button" className="btn btn-quiet" aria-label={`Pay more for ${task.name}`} disabled={saving !== null} onClick={() => actions.onPay(task, stepPay(task.pays, 1))}>+</button>
              </div>
            </div>
          ))}
          <p className="koin-note">A change pays from their next tick on. What they have already earned stays as it was.</p>
        </section>
      ) : girl ? null : <p className="koin-empty">{picker ? 'Pick a kid to see what their jobs pay.' : 'Only the kids earn credits. Pick a kid above to set what their jobs pay.'}</p>}
      {message ? <p className="koin-message" role="status">{message}</p> : null}
    </>
  );
}

export function PaySection({ go, kid }: WallSettingsSectionProps & { kid?: string }) {
  const inside = useContext(KoinInsideSlot);
  const { family, problem, reload } = useKoinSource();
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  // One change at a time: every control waits while a write is out, so none is sent from numbers that write may change.
  const sending = useRef(false);
  const send = async (id: string, work: () => Promise<unknown>, done: string) => {
    if (sending.current) return;
    sending.current = true;
    setSaving(id); setMessage('');
    try { await work(); await reload(); setMessage(done); }
    // A pay is set, not added, so tapping again sends the same number and never pays twice.
    catch (error) { setMessage(sendFailureWords(error, 'Tap again to set it: it sends the same number, never more.')); }
    finally { sending.current = false; setSaving(null); }
  };
  const shown = kid ?? picked ?? family?.people[0]?.id ?? null;
  return (
    <section className="koin-page" aria-label="What jobs pay">
      <KoinHead title="What jobs pay" sub="in whole credits" go={go} />
      {family ? (
        <PayView family={family} picked={shown} saving={saving} message={message} picker={kid === undefined} onBalances={inside ? () => inside.toTab('balances') : undefined} actions={{
          onPick: setPicked,
          onEarns: (girl, earns) => void send(girl, () => sendEarns(girl, earns), earns ? 'Earns credits now.' : 'They have stopped earning credits.'),
          onPay: (task, koin) => void send(task.id, () => sendPay(task.id, koin), koin ? `${task.name} pays ${creditWords(koin)} from the next tick.` : `${task.name} pays nothing now.`),
        }} />
      ) : <KoinWaiting problem={problem} message={message} opening="Opening what jobs pay…" />}
    </section>
  );
}
