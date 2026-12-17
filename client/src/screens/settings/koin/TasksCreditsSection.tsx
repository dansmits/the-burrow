/**
 * Settings › Family › Tasks & credits (approved mockup var/mockup-tasks-credits.html,
 * 2026-12-16): everything a parent sets about the kids' jobs and the credits
 * they earn, in one place. One person picker on top, then five tabs:
 *
 *   Tasks     — create and change tasks (TasksKeeperArea), each row with what it pays
 *   Values    — what each job pays (PaySection)
 *   Requests  — what the kids asked for in the shop (AsksSection)
 *   Balances  — balances, who earns, give or take by hand, history (EarnersSection + GiveSection)
 *   Shop      — the price list (ShopSection)
 *
 * The pages keep their own sending rules (one write at a time, a give never sent
 * twice); this section only draws the head, the picker and the tabs, and hands
 * every page its one read of the family (KoinInsideSlot). The open tab is the
 * address's hash (`/settings/tasks#requests`), so an older link can open one.
 */
import { useEffect, useMemo, useState } from 'react';
import { api, type TasksKeeperPayload } from '../../../api.ts';
import { replaceAddress } from '../../../navigation.ts';
import type { TaskPerson } from '../../../tasks-client.ts';
import { KitPicture } from '../../../wall/kit/KitPicture.tsx';
import { TasksKeeperArea } from '../../TasksKeeper.tsx';
import type { WallSettingsSectionProps } from '../sections.tsx';
import { AsksSection } from './AsksSection.tsx';
import { EarnersSection } from './EarnersSection.tsx';
import { GiveSection } from './GiveSection.tsx';
import { KoinInsideSlot, KoinWaiting, useKoinFamily } from './KoinParts.tsx';
import { PaySection } from './PaySection.tsx';
import { ShopSection } from './ShopSection.tsx';
import { koinWords } from './koin-client.ts';

// The hub's address, written here rather than imported: sections.tsx imports this page.
const SETTINGS_PATH = '/settings';

export const CREDIT_TABS = [
  { id: 'tasks', label: 'Tasks', picker: true },
  { id: 'values', label: 'Values', picker: true },
  { id: 'requests', label: 'Requests', picker: false },
  { id: 'balances', label: 'Balances', picker: true },
  { id: 'shop', label: 'Shop', picker: false },
] as const;
export type CreditTab = (typeof CREDIT_TABS)[number]['id'];

/** The tab an address's hash names, or Tasks. */
export function tabFromHash(hash: string): CreditTab {
  const id = hash.replace(/^#/, '');
  return CREDIT_TABS.find((t) => t.id === id)?.id ?? 'tasks';
}

/** The line under the title: who is picked and what she has, or what waits. */
export function creditsSub(tab: CreditTab, person: TaskPerson | null, balance: number | null, waiting: number, shop: number): string {
  if (tab === 'requests') return waiting ? `${waiting} ${waiting === 1 ? 'request' : 'requests'} waiting` : 'nothing waiting';
  if (tab === 'shop') return `${shop} ${shop === 1 ? 'thing' : 'things'} in the shop`;
  if (!person) return 'jobs, what they pay, requests, balances, shop';
  return balance === null ? person.name : `${person.name} · ${koinWords(balance)}`;
}

export function TasksCreditsSection({ me, go }: WallSettingsSectionProps) {
  const koin = useKoinFamily();
  const [tab, setTab] = useState<CreditTab>(() => tabFromHash(typeof window === 'undefined' ? '' : window.location.hash));
  const [people, setPeople] = useState<TaskPerson[] | null>(null);
  const [kid, setKid] = useState<string | null>(null);

  // Everyone the tasks page sets up (parents can have tasks too); the kids' credits come from the family read.
  useEffect(() => {
    let live = true;
    api.tasksRequest<TasksKeeperPayload>('/keeper').then((page) => { if (live) setPeople(page.people ?? []); }, () => { if (live) setPeople([]); });
    return () => { live = false; };
  }, []);

  const family = koin.family;
  const kids = family?.people ?? [];
  // The kids who have credits first, in family order; then everyone else the tasks page sets up.
  const listed: TaskPerson[] = people && people.length ? people : kids.map(({ id, name, glyph }) => ({ id, name, glyph }));
  const everyone = [...listed.filter((p) => kids.some((k) => k.id === p.id)), ...listed.filter((p) => !kids.some((k) => k.id === p.id))];
  const shown = kid ?? kids[0]?.id ?? everyone[0]?.id ?? null;
  const person = everyone.find((p) => p.id === shown) ?? null;
  const girl = kids.find((k) => k.id === shown) ?? null;
  const pays = useMemo(() => new Map((family?.tasks ?? []).map((t) => [t.id, t.pays] as const)), [family]);
  const waiting = family?.asks.waiting.length ?? 0;
  const open = CREDIT_TABS.find((t) => t.id === tab) ?? CREDIT_TABS[0];

  const toTab = (next: string) => {
    const id = tabFromHash(next);
    setTab(id);
    replaceAddress(`${window.location.pathname}#${id}`);
    void koin.reload();      // every tab opens on the newest numbers
  };
  const inside = useMemo(() => ({ koin, toTab }), [koin.family, koin.problem]);

  let body;
  if (tab === 'tasks') {
    body = shown ? <TasksKeeperArea key={shown} initialUser={shown} embedded pays={family ? pays : undefined} /> : <p role="status" className="koin-ground-note">Opening the family lists…</p>;
  } else if (!family) {
    body = <KoinWaiting problem={koin.problem} message="" opening="Opening the credits…" />;
  } else if (tab === 'values') {
    body = <PaySection me={me} go={go} kid={shown ?? undefined} />;
  } else if (tab === 'requests') {
    body = <AsksSection me={me} go={go} />;
  } else if (tab === 'balances') {
    body = <><EarnersSection me={me} go={go} kid={shown ?? undefined} /><GiveSection me={me} go={go} kid={shown ?? undefined} /></>;
  } else {
    body = <ShopSection me={me} go={go} />;
  }

  return (
    <section className="koin-page credits-page" aria-label="Tasks and credits">
      <header className="koin-head">
        <button type="button" className="btn btn-quiet koin-back" onClick={() => go(SETTINGS_PATH)}>Back</button>
        <div>
          <p className="settings-crumbs">Settings › Family</p>
          <h1 className="page-title">Tasks &amp; credits</h1>
          <p className="koin-sub">{creditsSub(tab, person, girl ? girl.balance : null, waiting, family?.shop.length ?? 0)}</p>
        </div>
      </header>

      {open.picker && everyone.length ? (
        <div className="credits-people" role="group" aria-label="Pick a person">
          {everyone.map((p) => {
            const k = kids.find((g) => g.id === p.id);
            return (
              <button type="button" key={p.id} className="btn btn-quiet credits-person" aria-pressed={p.id === shown} data-credits-person={p.id} onClick={() => setKid(p.id)}>
                <span className="koin-ring" aria-hidden="true">{p.name.slice(0, 1)}</span>
                <b>{p.name}</b>
                <span className="credits-person-note">
                  {k ? (k.earns ? <><span className="credits-person-coin" aria-hidden="true"><KitPicture place="root" name="koin" on="card" size={18} /></span>{k.balance < 0 ? `owes ${-k.balance}` : k.balance}</> : 'not earning') : 'parent'}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="credits-tabs" role="tablist" aria-label="Tasks and credits">
        {CREDIT_TABS.map((t) => (
          <button key={t.id} type="button" role="tab" className="btn btn-quiet credits-tab" aria-selected={t.id === tab} aria-pressed={t.id === tab} data-credits-tab={t.id} onClick={() => toTab(t.id)}>
            {t.label}
            {t.id === 'requests' && waiting ? <span className="settings-badge" aria-label={`${waiting} waiting`}>{waiting}</span> : null}
          </button>
        ))}
      </div>

      <KoinInsideSlot.Provider value={inside}>
        <div className="credits-body" role="tabpanel" aria-label={open.label}>{body}</div>
      </KoinInsideSlot.Provider>
    </section>
  );
}
