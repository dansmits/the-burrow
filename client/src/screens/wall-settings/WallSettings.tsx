/**
 * The parents' wall settings page (run ISA wall-kit, build
 * plan A-R2; hub restyled from approved mockup var/mockup-wall-settings.html):
 * the hub lists the sections that are on, grouped into cream cards, and a
 * section's address draws that section alone.
 * App.tsx routes here only while wallSettingsPage says the address is a page.
 */
import { useEffect, useState } from 'react';
import type { Person } from '../../api.ts';
import { readKoinFamily } from './koin/koin-client.ts';
import { newEchos, readIntercom } from './IntercomSection.tsx';
import { WALL_SETTINGS_GROUPS, WALL_SETTINGS_PATH, WALL_SETTINGS_SECTIONS, hubLabel } from './sections.ts';
import './wall-settings.css';

/** How many asks wait for a parent, or null until known (or when it cannot be read: the badge is a hint, never a blocker). */
function useWaitingAsks(enabled: boolean): number | null {
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    readKoinFamily()
      .then((family) => { if (live) setWaiting(family.asks.waiting.length); })
      .catch(() => { if (live) setWaiting(null); });
    return () => { live = false; };
  }, [enabled]);
  return waiting;
}

/** How many Echos Home Assistant gained since a parent last looked, or 0 when it cannot be read (a hint, never a blocker). */
function useNewEchos(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    readIntercom()
      .then((page) => { if (live) setCount(newEchos(page)); })
      .catch(() => { if (live) setCount(0); });
    return () => { live = false; };
  }, [enabled]);
  return count;
}

export function WallSettings({ me, page, go, coinName }: { me: Person; page: string; go: (href: string) => void; coinName?: string }) {
  const on = WALL_SETTINGS_SECTIONS.filter((section) => section.ready);
  const open = page === 'hub' ? null : on.find((section) => section.id === page);
  const waiting = useWaitingAsks(!open && on.some((section) => section.id === 'asks'));
  const echos = useNewEchos(!open && on.some((section) => section.id === 'intercom'));
  if (open) return <open.Section me={me} go={go} />;
  const coin = coinName?.trim() || 'Koin';
  return (
    <section className="wall-settings" aria-label="The kitchen wall">
      <header className="page-head">
        <h1 className="page-title">The kitchen wall</h1>
        <p className="page-subtitle">What the wall shows and who can change it</p>
        <div className="page-rule" aria-hidden="true" />
      </header>
      <div className="wall-settings-hub">
        {WALL_SETTINGS_GROUPS.map((group) => {
          const rows = on.filter((section) => section.group === group.id);
          if (!rows.length) return null;
          const heading = group.heading ?? coin;
          return (
            <section key={group.id} className="wall-settings-group" aria-label={heading}>
              <h2>{heading}</h2>
              <ul className="wall-settings-list">
                {rows.map((section) => {
                  const badge = section.id === 'asks' && waiting ? waiting : section.id === 'intercom' ? echos : 0;
                  const said = section.id === 'intercom' ? 'new' : 'waiting';
                  return (
                    <li key={section.id}>
                      <a href={`${WALL_SETTINGS_PATH}/${section.id}`} data-wall-setting={section.id}>
                        <span className="wall-settings-words">
                          <b>{hubLabel(section, coin)}</b>
                          <span>{section.hint}</span>
                        </span>
                        {badge ? <span className="wall-settings-badge" aria-label={`${badge} ${said}`}>{badge}</span> : null}
                        <span className="wall-settings-go" aria-hidden="true">›</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
