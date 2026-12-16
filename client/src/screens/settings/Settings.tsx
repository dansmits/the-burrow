/**
 * SETTINGS — the one page for everything a parent sets (approved mockup
 * mockups/settings-redesign.html, 2026-12-16). The hub draws the kitchen wall
 * in miniature, each part a way into its settings, then the groups in the
 * wall's own order. A section's address draws that section alone; a section
 * with no head of its own is given one here (`framed`).
 * App.tsx routes here only while settingsPage says the address is a page.
 */
import { useEffect, useState } from 'react';
import type { Person } from '../../api.ts';
import { readKoinFamily } from './koin/koin-client.ts';
import { newEchos, readIntercom } from './IntercomSection.tsx';
import { SETTINGS_GROUPS, SETTINGS_PATH, SETTINGS_SECTIONS, hubLabel, type SettingsGroup, type SettingsSection } from './sections.tsx';
import './settings.css';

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

/** How many coin requests wait for a parent, or null until known (the badge is a hint, never a blocker). */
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

/** One part of the wall in miniature: where it sits on the 1920×1080 wall, in percent, and what it opens. */
export type WallZone = {
  id: string;
  label: string;
  hint: string;
  box: readonly [left: number, top: number, width: number, height: number];
  /** A section's id, or a group whose list it scrolls to. */
  opens: { section: string } | { group: SettingsGroup } | null;
  door?: true;
};

export const WALL_ZONES: readonly WallZone[] = [
  { id: 'header', label: 'Header', hint: 'weather · timers · clock', box: [2.3, 2.4, 95.4, 9.6], opens: { group: 'screen' } },
  { id: 'today', label: 'Today', hint: 'calendar · dinner line', box: [2.3, 14, 36.5, 37], opens: { section: 'calendars' } },
  { id: 'music', label: 'Music', hint: 'now playing · speakers', box: [2.3, 53.7, 36.5, 24], opens: { section: 'music' } },
  { id: 'upcoming', label: 'Upcoming', hint: 'next events · countdown', box: [40.2, 14, 28.1, 63.7], opens: { section: 'countdowns' } },
  { id: 'note', label: 'Note', hint: 'finger-drawn', box: [69.8, 14, 12, 35], opens: { section: 'note' } },
  { id: 'photo', label: 'Photo', hint: 'photo library', box: [82.5, 14, 15.2, 35], opens: { section: 'photos' } },
  { id: 'tasks', label: 'Tasks', hint: "kids' lists · coins", box: [69.8, 51.8, 27.9, 25.9], opens: { section: 'tasks' } },
  { id: 'day', label: 'The Day', hint: 'calendar · photos', box: [2.3, 80.4, 23, 15.9], opens: { group: 'day' }, door: true },
  { id: 'family', label: 'Family', hint: 'tasks · coins', box: [26.4, 80.4, 23, 15.9], opens: { group: 'family' }, door: true },
  { id: 'assistant', label: 'Assistant', hint: 'no settings', box: [50.5, 80.4, 23, 15.9], opens: null, door: true },
  { id: 'house', label: 'The House', hint: 'cameras · lights', box: [74.6, 80.4, 23.1, 15.9], opens: { section: 'house' }, door: true },
];

/** Where a zone goes: a section's page, a group's list on the hub, or nowhere. */
export function zoneHref(zone: WallZone, on: readonly Pick<SettingsSection, 'id'>[]): string | null {
  if (!zone.opens) return null;
  if ('group' in zone.opens) return `#settings-group-${zone.opens.group}`;
  const id = zone.opens.section;
  return on.some((section) => section.id === id) ? `${SETTINGS_PATH}/${id}` : null;
}

function WallMap({ on }: { on: readonly SettingsSection[] }) {
  return (
    <div className="settings-wallmap" role="group" aria-label="The wall, in miniature: each part opens its settings">
      {WALL_ZONES.map((zone) => {
        const href = zoneHref(zone, on);
        const [left, top, width, height] = zone.box;
        const style = { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` };
        const className = `settings-zone${zone.door ? ' settings-zone-door' : ''}`;
        const words = <><b>{zone.label}</b><span>{zone.hint}</span></>;
        if (!href) return <div key={zone.id} className={`${className} settings-zone-off`} style={style}>{words}</div>;
        return (
          <a key={zone.id} className={className} style={style} href={href} data-wall-zone={zone.id}
            onClick={href.startsWith('#') ? (event) => {
              event.preventDefault();
              document.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } : undefined}>
            {words}
          </a>
        );
      })}
    </div>
  );
}

/** A section's page; one without a head of its own is given its title and the way back. */
function SectionPage({ section, me, go }: { section: SettingsSection; me: Person; go: (href: string) => void }) {
  const group = SETTINGS_GROUPS.find((g) => g.id === section.group);
  if (!section.framed) return <section.Section me={me} go={go} />;
  return (
    <section className="settings-section" aria-label={section.label}>
      <header className="settings-section-head">
        <button type="button" className="btn btn-quiet settings-back" onClick={() => go(SETTINGS_PATH)}>Back</button>
        <div>
          <p className="settings-crumbs">Settings › {group?.heading}</p>
          <h1 className="page-title">{section.label}</h1>
        </div>
      </header>
      <section.Section me={me} go={go} />
    </section>
  );
}

export function Settings({ me, page, go, coinName }: { me: Person; page: string; go: (href: string) => void; coinName?: string }) {
  const on = SETTINGS_SECTIONS.filter((section) => section.ready);
  const open = page === 'hub' ? null : on.find((section) => section.id === page);
  const waiting = useWaitingAsks(!open && on.some((section) => section.id === 'coin-requests'));
  const echos = useNewEchos(!open && on.some((section) => section.id === 'intercom'));
  if (open) return <SectionPage section={open} me={me} go={go} />;
  const coin = coinName?.trim() || 'Coin';
  return (
    <section className="settings" aria-label="Settings">
      <header className="page-head">
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">Tap a part of the wall, or pick from the lists below</p>
        <div className="page-rule" aria-hidden="true" />
      </header>
      <div className="settings-hub">
        <WallMap on={on} />
        <div className="settings-groups">
          {SETTINGS_GROUPS.map((group) => {
            const rows = on.filter((section) => section.group === group.id);
            if (!rows.length) return null;
            return (
              <section key={group.id} id={`settings-group-${group.id}`} className={`settings-group settings-group-${group.id}`} aria-label={group.heading}>
                <h2>{group.heading} <small>{group.sub}</small></h2>
                <ul className="settings-list">
                  {rows.map((section) => {
                    const badge = section.id === 'coin-requests' && waiting ? waiting : section.id === 'intercom' ? echos : 0;
                    const said = section.id === 'intercom' ? 'new' : 'waiting';
                    return (
                      <li key={section.id}>
                        <a href={`${SETTINGS_PATH}/${section.id}`} data-setting={section.id}>
                          <span className="settings-words">
                            <b>{hubLabel(section, coin)}</b>
                            <span>{section.hint}</span>
                          </span>
                          {badge ? <span className="settings-badge" aria-label={`${badge} ${said}`}>{badge}</span> : null}
                          <span className="settings-go" aria-hidden="true">›</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </section>
  );
}
