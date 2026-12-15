/**
 * THE HOUSE: the wall's Home Assistant dashboard (approved mockup
 * var/mockup-house.html, 2026-12-14), in place of the Map's floor plan.
 *
 * The cameras fill the left; the right holds one page at a time (Climate,
 * Lights, Doors, Car, Yard, Scenes), each only while a parent has put
 * something in it (Wall settings → The House). The strip across the top says
 * what the house wants known at a glance: a door left open, the alarms, who is
 * home, and Away mode.
 *
 * Every state is Home Assistant's, read every few seconds while the door is
 * open; a control shows the house's answer to it and nothing the house has not
 * said. The garage door and a siren need a hold, so a brushing hand moves
 * nothing.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { WallPanel } from '../contract.ts';
import { WallViewBar } from './WallViewBar.tsx';
import {
  cameraKin,
  HOUSE_PAGES,
  houseApi,
  houseChips,
  houseLive,
  housePages,
  houseStill,
  stateWords,
  type HouseAction,
  type HouseChip,
  type HouseItem,
  type HousePage,
  type HouseView,
} from '../house/house-api.ts';
import '../house/wall-house.css';

/** The line a failed read leaves. */
export const WALL_HOUSE_LOST = 'The wall lost the house. Trying again…';
/** How often the dashboard reads the house, and a camera tile's still. */
export const HOUSE_READ_MS = 4_000;
export const HOUSE_STILL_MS = 10_000;
/** How long the garage door and a siren are held before they act. */
export const HOUSE_HOLD_MS = 1_200;
/** How long a refused command's words stay. */
export const HOUSE_PROBLEM_MS = 6_000;
/** A thermostat's taps are sent once they stop. */
export const HOUSE_STEP_SETTLE_MS = 900;

type Act = (item: HouseItem, action: HouseAction, value?: number | string) => void;

// ---------------------------------------------------------------- icons

const ICONS: Record<string, ReactNode> = {
  camera: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3" /></>,
  climate: <path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z" />,
  lights: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z" />,
  doors: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  car: <path d="M4 16v-3l2-5h12l2 5v3zM4 16v2h3v-2M17 16v2h3v-2" />,
  yard: <path d="M12 21v-8M12 13c-4 0-6-3-6-7 4 0 6 3 6 7zM12 13c4 0 6-3 6-7-4 0-6 3-6 7z" />,
  scenes: <path d="M12 3l2 5 5 .5-4 3.5 1.2 5L12 14.5 7.8 17 9 12 5 8.5 10 8z" />,
  door: <path d="M4 21V4h11v17M12 12h0M4 21h16" />,
  house: <><path d="M5 11l7-6 7 6v9H5z" /><path d="M10 20v-5h4v5" /></>,
  drop: <path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z" />,
  people: <><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-4 3-6 6-6s6 2 6 6M15 15c3 0 6 1.5 6 5" /></>,
  flood: <path d="M4 10h7v4H4zM11 12h2M15 7l5-2M15 12h6M15 17l5 2" />,
  siren: <path d="M12 3v3M5 8l2 2M19 8l-2 2M6 20h12M8 20v-5a4 4 0 0 1 8 0v5" />,
  garage: <path d="M3 21V9l9-5 9 5v12M7 21v-9h10v9M7 15h10M7 18h10" />,
  back: <path d="M15 6l-6 6 6 6" />,
};

function Icon({ name }: { name: string }) {
  return <svg className="hs-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{ICONS[name] ?? ICONS.scenes}</svg>;
}

// ---------------------------------------------------------------- the reads

/** The dashboard's state: the house's last answer, a lost-house line, and the words of a refused command. */
function useHouse() {
  const [view, setView] = useState<HouseView | null>(null);
  const [lost, setLost] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const asked = useRef(0);
  const live = useRef(true);
  const problemTimer = useRef<number | undefined>(undefined);

  const read = useCallback(async () => {
    const turn = ++asked.current;
    try {
      const next = await houseApi.read();
      if (!live.current || turn !== asked.current) return;
      setView(next);
      setLost(false);
    } catch {
      if (live.current && turn === asked.current) setLost(true);
    }
  }, []);

  useEffect(() => {
    live.current = true;
    void read();
    const timer = window.setInterval(() => void read(), HOUSE_READ_MS);
    return () => {
      live.current = false;
      window.clearInterval(timer);
      window.clearTimeout(problemTimer.current);
    };
  }, [read]);

  const say = useCallback((words: string) => {
    setProblem(words);
    window.clearTimeout(problemTimer.current);
    problemTimer.current = window.setTimeout(() => setProblem(''), HOUSE_PROBLEM_MS);
  }, []);

  const act: Act = useCallback((item, action, value) => {
    const id = item.id;
    setBusy((prev) => new Set(prev).add(id));
    // A read already on its way was asked before this command: it may not replace the answer.
    asked.current++;
    houseApi.act(id, action, value)
      .then((answer) => {
        if (!live.current) return;
        if (!answer.ok) say(answer.message ?? 'The house said no.');
        const after = answer.item;
        if (after) setView((prev) => (prev ? { ...prev, items: prev.items.map((one) => (one.id === after.id ? after : one)) } : prev));
      })
      .catch((error: unknown) => {
        if (live.current) say(error instanceof Error && error.message ? error.message : 'The house did not answer.');
      })
      .finally(() => {
        if (!live.current) return;
        setBusy((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      });
  }, [say]);

  return { view, lost, problem, busy, act };
}

// ---------------------------------------------------------------- a hold

/** A button that acts only once it has been held: the garage door, a siren. */
function HoldButton({ className, disabled, label, holding, onHeld, children }: {
  className: string;
  disabled?: boolean;
  label: string;
  holding: string;
  onHeld: () => void;
  children: ReactNode;
}) {
  const [held, setHeld] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => {
    window.clearTimeout(timer.current);
    setHeld(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      aria-label={label}
      data-holding={held ? 'true' : undefined}
      onPointerDown={() => {
        window.clearTimeout(timer.current);
        setHeld(true);
        timer.current = window.setTimeout(() => {
          setHeld(false);
          onHeld();
        }, HOUSE_HOLD_MS);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
      {held ? <span className="hs-holding">{holding}</span> : null}
    </button>
  );
}

// ---------------------------------------------------------------- cameras

/** One camera's still, swapped for a newer one only once it has loaded, so the tile never blinks empty. */
function useStill(id: string, everyMs: number): { src: string | null; failed: boolean } {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let turn = Date.now();
    const load = () => {
      const next = houseStill(id, turn++);
      const picture = new Image();
      picture.onload = () => {
        if (!live) return;
        setSrc(next);
        setFailed(false);
      };
      picture.onerror = () => {
        if (live) setFailed(true);
      };
      picture.src = next;
    };
    load();
    const timer = window.setInterval(load, everyMs);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [id, everyMs]);
  return { src, failed };
}

function CameraTile({ item, onOpen }: { item: HouseItem; onOpen: (item: HouseItem) => void }) {
  const { src, failed } = useStill(item.id, HOUSE_STILL_MS);
  return (
    <button type="button" className="hs-cam" data-house-camera={item.id} onClick={() => onOpen(item)} aria-label={`${item.label}: watch it live`}>
      {src ? <img src={src} alt="" draggable={false} /> : (
        <span className="hs-cam-none">
          <b>{failed ? 'No picture right now' : 'Asking the camera…'}</b>
          {failed ? <span>Tap to try it live</span> : null}
        </span>
      )}
      <span className="hs-cam-label">{item.label}</span>
    </button>
  );
}

/** One camera opened: its live picture, falling back to a fresh still each second if the stream will not play. */
function CameraFull({ item, items, busy, act, onBack }: { item: HouseItem; items: readonly HouseItem[]; busy: ReadonlySet<string>; act: Act; onBack: () => void }) {
  const [streaming, setStreaming] = useState(true);
  const still = useStill(item.id, 1_000);
  const lights = cameraKin(item.id, items, 'toggle');
  const sirens = cameraKin(item.id, items, 'siren');
  const src = streaming ? houseLive(item.id) : still.src;
  return (
    <div className="hs-full" data-house-full={item.id}>
      {src ? <img src={src} alt={`${item.label}, live`} onError={() => setStreaming(false)} draggable={false} /> : null}
      {!src && still.failed ? <p className="hs-full-none">The camera is not answering.</p> : null}
      <div className="hs-full-bar">
        {streaming ? <span className="hs-live">LIVE</span> : null}
        <b>{item.label}</b>
        <button type="button" className="hs-back" onClick={onBack}><Icon name="back" />Back</button>
      </div>
      {lights.length || sirens.length ? (
        <div className="hs-full-acts">
          {lights.map((light) => (
            <button key={light.id} type="button" aria-pressed={light.on === true} disabled={busy.has(light.id)} onClick={() => act(light, light.on ? 'off' : 'on')}>
              <Icon name="flood" />{light.label} · {light.on ? 'On' : 'Off'}
            </button>
          ))}
          {sirens.map((siren) => siren.on ? (
            <button key={siren.id} type="button" className="hs-danger" disabled={busy.has(siren.id)} onClick={() => act(siren, 'off')}>
              <Icon name="siren" />Stop the siren
            </button>
          ) : (
            <HoldButton key={siren.id} className="hs-danger" disabled={busy.has(siren.id)} label={`Hold to sound ${siren.label}`} holding="Keep holding…" onHeld={() => act(siren, 'on')}>
              <Icon name="siren" />Hold for siren
            </HoldButton>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- the pages

function Tile({ item, busy, act, icon }: { item: HouseItem; busy: boolean; act: Act; icon: string }) {
  const off = item.state === 'unavailable';
  return (
    <button type="button" className="hs-tile" aria-pressed={item.on === true} disabled={busy || off} data-house-item={item.id} onClick={() => act(item, item.on ? 'off' : 'on')}>
      <Icon name={icon} />
      <span><b>{item.label}</b><span>{stateWords(item)}</span></span>
    </button>
  );
}

function RunTile({ item, busy, act }: { item: HouseItem; busy: boolean; act: Act }) {
  return (
    <button type="button" className="hs-tile" disabled={busy} data-house-item={item.id} onClick={() => act(item, item.role === 'press' ? 'press' : 'run')}>
      <Icon name="scenes" />
      <span><b>{item.label}</b><span>{busy ? 'Running…' : 'Tap to run'}</span></span>
    </button>
  );
}

function Thermostat({ item, busy, act }: { item: HouseItem; busy: boolean; act: Act }) {
  const t = item.thermostat;
  const [wanted, setWanted] = useState<number | null>(null);
  const settle = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(settle.current), []);
  // The house's own target wins as soon as it says the one asked for.
  useEffect(() => {
    if (wanted !== null && t?.target === wanted) setWanted(null);
  }, [t?.target, wanted]);
  if (!t) return <div className="hs-therm"><h3>{item.label}</h3><p className="hs-quiet">Not answering</p></div>;
  const target = wanted ?? t.target;
  const step = (way: 1 | -1) => {
    const from = wanted ?? t.target ?? t.current ?? t.min;
    const next = Math.min(t.max, Math.max(t.min, Math.round((from + way * t.step) * 10) / 10));
    setWanted(next);
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => act(item, 'temperature', next), HOUSE_STEP_SETTLE_MS);
  };
  const share = t.current === null ? 0 : Math.round(((t.current - t.min) / Math.max(1, t.max - t.min)) * 100);
  const modes = t.modes.filter((mode) => ['off', 'heat', 'cool', 'heat_cool', 'auto'].includes(mode));
  const modeWord = (mode: string) => ({ off: 'Off', heat: 'Heat', cool: 'Cool', heat_cool: 'Auto', auto: 'Auto' }[mode] ?? mode);
  const doing = t.action && t.action !== 'off' ? t.action : t.mode === 'off' ? 'off' : 'idle';
  const canSet = t.mode !== 'off' && target !== null;
  return (
    <div className="hs-therm" data-house-item={item.id}>
      <h3>{item.label}</h3>
      <div className="hs-dial" style={{ ['--p' as string]: share }}>
        <b>{t.current === null ? '–' : `${Math.round(t.current)}°`}</b>
        <span>now · {doing}</span>
      </div>
      <div className="hs-step">
        <button type="button" aria-label={`${item.label}: cooler`} disabled={!canSet} onClick={() => step(-1)}>−</button>
        <em>{canSet ? <>{modeWord(t.mode)} to <b>{target}°</b></> : 'Off'}</em>
        <button type="button" aria-label={`${item.label}: warmer`} disabled={!canSet} onClick={() => step(1)}>+</button>
      </div>
      <div className="hs-modes">
        {modes.map((mode) => (
          <button key={mode} type="button" aria-pressed={t.mode === mode} disabled={busy} onClick={() => act(item, 'mode', mode)}>{modeWord(mode)}</button>
        ))}
      </div>
    </div>
  );
}

function Row({ item, icon, children, warn = false, ok = false }: { item: HouseItem; icon?: string; children?: ReactNode; warn?: boolean; ok?: boolean }) {
  return (
    <div className="hs-row" data-warn={warn ? 'true' : undefined} data-house-item={item.id}>
      {icon ? <Icon name={icon} /> : null}
      <span className="hs-row-name">{item.label}</span>
      <span className={`hs-st${warn ? ' warn' : ok ? ' ok' : ''}`}>{stateWords(item)}</span>
      {children}
    </div>
  );
}

function LockRow({ item, busy, act }: { item: HouseItem; busy: boolean; act: Act }) {
  return (
    <Row item={item} icon="doors" ok={item.on === true}>
      <button type="button" className="hs-btn" disabled={busy || item.state === 'unavailable'} onClick={() => act(item, item.on ? 'unlock' : 'lock')}>{item.on ? 'Unlock' : 'Lock'}</button>
    </Row>
  );
}

/** Three tiles a row while they fit, then four, then five: a page never runs past the panel. */
export function houseGrid(count: number): string {
  return count > 16 ? 'hs-grid five' : count > 9 ? 'hs-grid four' : 'hs-grid';
}

function PageBody({ page, items, busy, act }: { page: HousePage; items: readonly HouseItem[]; busy: ReadonlySet<string>; act: Act }) {
  const of = (...sections: string[]) => items.filter((item) => sections.includes(item.section) && item.role !== 'camera' && item.role !== 'siren');
  if (page === 'climate') {
    const here = of('climate');
    return (
      <div className="hs-therms">
        {here.filter((item) => item.role === 'thermostat').map((item) => <Thermostat key={item.id} item={item} busy={busy.has(item.id)} act={act} />)}
        {here.filter((item) => item.role === 'toggle').map((item) => <Tile key={item.id} item={item} busy={busy.has(item.id)} act={act} icon="climate" />)}
        {here.filter((item) => item.role === 'reading').map((item) => <Row key={item.id} item={item} icon="climate" />)}
      </div>
    );
  }
  if (page === 'lights') {
    const inside = of('lights');
    const outside = of('outside');
    const tiles = (list: HouseItem[], icon: string) => (
      <div className={houseGrid(inside.length + outside.length)}>
        {list.map((item) => (item.role === 'run' || item.role === 'press'
          ? <RunTile key={item.id} item={item} busy={busy.has(item.id)} act={act} />
          : item.role === 'toggle' ? <Tile key={item.id} item={item} busy={busy.has(item.id)} act={act} icon={icon} />
          : <Row key={item.id} item={item} />))}
      </div>
    );
    return (
      <>
        {inside.length ? <><h3 className="hs-sub">Inside</h3>{tiles(inside, 'lights')}</> : null}
        {outside.length ? <><h3 className="hs-sub">Outside</h3>{tiles(outside, 'flood')}</> : null}
      </>
    );
  }
  if (page === 'doors') {
    const here = of('doors');
    const alarms = of('safety');
    const ringing = alarms.filter((item) => item.on === true);
    const smoke = alarms.filter((item) => /smoke/i.test(item.id)).length;
    const co = alarms.filter((item) => /carbon|_co_/i.test(item.id)).length;
    const counted = [smoke ? `${smoke} smoke` : '', co ? `${co} CO` : ''].filter(Boolean).join(' · ');
    return (
      <>
        {here.filter((item) => item.role === 'garage').map((item) => (
          <HoldButton
            key={item.id}
            className="hs-big"
            disabled={busy.has(item.id) || item.state === 'unavailable'}
            label={`${item.label}: hold to ${item.on ? 'close' : 'open'}`}
            holding="Keep holding…"
            onHeld={() => act(item, item.on ? 'close' : 'open')}
          >
            <Icon name="garage" />{item.label} is {stateWords(item).toLowerCase()} · Hold to {item.on ? 'close' : 'open'}
          </HoldButton>
        ))}
        <div className="hs-rows">
          {here.filter((item) => item.role === 'contact').map((item) => <Row key={item.id} item={item} icon="door" warn={item.on === true} ok={item.on === false} />)}
          {here.filter((item) => item.role === 'lock').map((item) => <LockRow key={item.id} item={item} busy={busy.has(item.id)} act={act} />)}
          {here.filter((item) => item.role === 'reading').map((item) => <Row key={item.id} item={item} />)}
          {ringing.map((item) => <Row key={item.id} item={item} icon="drop" warn />)}
          {alarms.length && !ringing.length ? (
            <div className="hs-row" data-house-alarms="">
              <Icon name="drop" />
              <span className="hs-row-name">{counted ? `${counted} alarms` : `${alarms.length} alarms`}</span>
              <span className="hs-st ok">All clear</span>
            </div>
          ) : null}
        </div>
      </>
    );
  }
  if (page === 'car') {
    const here = of('car');
    const readings = here.filter((item) => item.role === 'reading');
    return (
      <>
        {readings.length ? (
          <div className="hs-stats">
            {readings.map((item) => (
              <div key={item.id} className="hs-stat" data-house-item={item.id}><b>{stateWords(item)}</b><span>{item.label}</span></div>
            ))}
          </div>
        ) : null}
        <div className="hs-rows">
          {here.filter((item) => item.role === 'lock').map((item) => <LockRow key={item.id} item={item} busy={busy.has(item.id)} act={act} />)}
        </div>
        <div className="hs-grid">
          {here.filter((item) => item.role === 'toggle').map((item) => <Tile key={item.id} item={item} busy={busy.has(item.id)} act={act} icon={item.id.startsWith('climate.') ? 'climate' : 'car'} />)}
        </div>
      </>
    );
  }
  if (page === 'yard') {
    const here = of('yard');
    return (
      <div className="hs-rows">
        {here.filter((item) => item.role === 'reading').map((item) => <Row key={item.id} item={item} icon="drop" />)}
        {here.filter((item) => item.role === 'sprinkler').map((item) => (
          <Row key={item.id} item={item} icon="yard" ok={item.on === true}>
            <button type="button" className="hs-btn" disabled={busy.has(item.id)} onClick={() => act(item, item.on ? 'stop' : 'run')}>{item.on ? 'Stop' : 'Run 10 min'}</button>
          </Row>
        ))}
        {here.filter((item) => item.role === 'toggle').map((item) => (
          <Row key={item.id} item={item} icon="yard" ok={item.on === true}>
            <button type="button" className="hs-btn" disabled={busy.has(item.id)} onClick={() => act(item, item.on ? 'off' : 'on')}>{item.on ? 'Turn off' : 'Turn on'}</button>
          </Row>
        ))}
      </div>
    );
  }
  const here = of('scenes');
  return (
    <div className={houseGrid(here.length)}>
      {here.map((item) => (item.role === 'toggle'
        ? <Tile key={item.id} item={item} busy={busy.has(item.id)} act={act} icon="scenes" />
        : <RunTile key={item.id} item={item} busy={busy.has(item.id)} act={act} />))}
    </div>
  );
}

function Chip({ chip }: { chip: HouseChip }) {
  return (
    <div className="hs-chip" data-warn={chip.warn ? 'true' : undefined} data-house-chip={chip.id}>
      <Icon name={chip.icon} />
      <span>{chip.words} <b>{chip.strong}</b></span>
    </div>
  );
}

// ---------------------------------------------------------------- the door

export function WallHouse({ onHome }: { panel?: WallPanel; onHome: () => void }) {
  const { view, lost, problem, busy, act } = useHouse();
  const [page, setPage] = useState<HousePage | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const items = view?.items ?? [];
  const cameras = items.filter((item) => item.role === 'camera');
  const pages = housePages(items);
  const shown = page && pages.includes(page) ? page : pages[0] ?? null;
  const away = items.find((item) => item.section === 'home' && item.role === 'toggle');
  const chips = houseChips(items);
  const full = opened ? cameras.find((item) => item.id === opened) : undefined;

  return (
    <section className="wall-house hs" aria-label="The house">
      <WallViewBar door="house" onHome={onHome} />
      <div className="hs-strip">
        {chips.map((chip) => <Chip key={chip.id} chip={chip} />)}
        {problem || lost ? <p className="hs-problem" role="status">{problem || WALL_HOUSE_LOST}</p> : null}
        {away ? (
          <button type="button" className="hs-chip hs-away" aria-pressed={away.on === true} disabled={busy.has(away.id)} data-house-item={away.id} onClick={() => act(away, away.on ? 'off' : 'on')}>
            <span>{away.label}</span><span className="hs-sw" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {!view ? (
        <div className="hs-empty" data-house-waiting="">
          <b>{lost ? WALL_HOUSE_LOST : 'Asking the house…'}</b>
        </div>
      ) : !items.length ? (
        <div className="hs-empty">
          <b>{view.connected ? 'Nothing from the house is on the wall yet.' : 'The house is not connected.'}</b>
          <span>{view.connected ? 'A parent picks what shows here in Wall settings → The House.' : 'Home Assistant’s address and key go in the Burrow’s settings.'}</span>
        </div>
      ) : (
        <div className={`hs-body${cameras.length ? '' : ' no-cams'}`}>
          {cameras.length ? (
            <section className="hs-panel" aria-label="Cameras">
              <h2 className="hs-h"><Icon name="camera" />Cameras<em>Tap one to watch it live</em></h2>
              <div className={`hs-cams${cameras.length > 6 ? ' many' : ''}`} style={{ ['--rows' as string]: Math.max(1, Math.ceil(cameras.length / (cameras.length > 6 ? 3 : 2))) }}>
                {cameras.slice(0, 9).map((item) => <CameraTile key={item.id} item={item} onOpen={(one) => setOpened(one.id)} />)}
              </div>
            </section>
          ) : null}
          {pages.length ? (
            <section className="hs-panel" aria-label="Controls">
              {pages.length > 1 ? (
                <div className="hs-tabs" role="tablist" style={{ ['--tabs' as string]: pages.length }}>
                  {HOUSE_PAGES.filter((one) => pages.includes(one.id)).map((one) => (
                    <button key={one.id} type="button" role="tab" className="hs-tab" aria-selected={one.id === shown} data-house-page={one.id} onClick={() => setPage(one.id)}>
                      <Icon name={one.id} />{one.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {shown ? <div className="hs-page" data-house-showing={shown}><PageBody page={shown} items={items} busy={busy} act={act} /></div> : null}
            </section>
          ) : null}
        </div>
      )}

      {full ? <CameraFull item={full} items={items} busy={busy} act={act} onBack={() => setOpened(null)} /> : null}
    </section>
  );
}
