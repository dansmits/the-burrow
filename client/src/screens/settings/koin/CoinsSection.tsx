/**
 * Settings › Family › Coins: the four coin pages a parent sets (what jobs
 * pay, the shop, who earns, give or take by hand) behind one row of tabs, so
 * the hub keeps one line for coins (approved mockup settings-redesign.html).
 * Coin requests stay their own row, since they are the ones that wait.
 */
import { useState } from 'react';
import type { WallSettingsSectionProps } from '../sections.tsx';
import { KoinTabsSlot } from './KoinParts.tsx';
import { PaySection } from './PaySection.tsx';
import { ShopSection } from './ShopSection.tsx';
import { EarnersSection } from './EarnersSection.tsx';
import { GiveSection } from './GiveSection.tsx';

export const COIN_TABS = [
  { id: 'pay', label: 'What jobs pay', Page: PaySection },
  { id: 'shop', label: 'Shop', Page: ShopSection },
  { id: 'earners', label: 'Who earns', Page: EarnersSection },
  { id: 'give', label: 'Give or take', Page: GiveSection },
] as const;

export type CoinTab = (typeof COIN_TABS)[number]['id'];

export function CoinsSection({ me, go }: WallSettingsSectionProps) {
  const [tab, setTab] = useState<CoinTab>('pay');
  const open = COIN_TABS.find((t) => t.id === tab) ?? COIN_TABS[0];
  const tabs = (
    <div className="koin-tabs" role="tablist" aria-label="Coin settings">
      {COIN_TABS.map((t) => (
        <button key={t.id} type="button" role="tab" className="btn btn-quiet" aria-selected={t.id === tab} aria-pressed={t.id === tab} onClick={() => setTab(t.id)}>{t.label}</button>
      ))}
    </div>
  );
  return (
    <KoinTabsSlot.Provider value={tabs}>
      <open.Page key={open.id} me={me} go={go} />
    </KoinTabsSlot.Provider>
  );
}
