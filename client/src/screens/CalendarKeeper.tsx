import { useEffect, useRef, useState } from 'react';
import {
  api,
  isRefusal,
  type CalendarFeed,
  type CalendarFeedId,
  type CalendarSource,
  type CalendarState,
  type Person,
} from '../api.ts';
import { kept } from '../kept.ts';
import { Masthead } from '../ui.tsx';
import { agoLabel, clockLabel } from './Calendar.tsx';

/**
 * THE CALENDAR — the Keeper's desk.
 *
 * Two feeds, their state, and the three things a Keeper can do about it.
 * The page never prints a credential: the only fields it renders are the
 * feed's label, the person it is bound to, the account address, the sync
 * times and the last error the server reported. The credentials themselves
 * live in an env drop-in on the VM and are never sent to the browser.
 */

/** The env drop-in that holds the Google credentials. Named, never read. */
export const CALENDAR_DROP_IN = 'burrow.service.d/calendar.conf';

const ROWS: CalendarFeedId[] = ['family', 'work'];

export function canOpenCalendarKeeper(role: Person['role']): boolean {
  return role === 'admin';
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The calendar desk did not answer.';
}

export function feedStateWord(feed: CalendarFeed): string {
  if (feed.state === 'connected') return feed.stale ? 'connected · may be out of date' : 'connected';
  if (feed.state === 'paused') return 'paused';
  if (feed.state === 'disconnected') return 'disconnected';
  return 'not connected';
}

export function lastSyncedWord(feed: CalendarFeed, now: Date, tz?: string | null): string {
  if (!feed.last_synced_at) return 'never synced';
  return `${clockLabel(feed.last_synced_at, tz)} · ${agoLabel(feed.last_synced_at, now)}`;
}

export function applyFeed(state: CalendarState, feed: CalendarFeed): CalendarState {
  return {
    ...state,
    feeds: state.feeds.map((row) => (row.id === feed.id ? feed : row)),
  };
}

export function nothingConfigured(state: CalendarState): boolean {
  return state.feeds.every((feed) => feed.state === 'not_connected');
}

export type CalendarFeedAction = 'sync' | 'pause' | 'resume';

export function actionsFor(feed: CalendarFeed): CalendarFeedAction[] {
  if (feed.state === 'not_connected') return [];
  if (feed.state === 'paused') return ['resume'];
  return ['sync', 'pause'];
}

const ACTION_LABEL: Record<CalendarFeedAction, string> = {
  sync: 'Sync now',
  pause: 'Pause',
  resume: 'Resume',
};

/** Ticked first, then by name: the order the Keeper reads them in. */
export function sourcesFor(sources: readonly CalendarSource[], feed: CalendarFeedId): CalendarSource[] {
  return sources.filter((source) => source.feed === feed);
}

/**
 * The account's other calendars, each with a check box, like Google
 * Calendar's own "My calendars" list: a spouse's shared calendar, a school's.
 * The feed's own calendar is always shown and is not in the list.
 */
export function FeedSources({
  sources,
  pending,
  onToggle,
}: {
  sources: readonly CalendarSource[];
  pending: string | null;
  onToggle: (source: CalendarSource, visible: boolean) => void;
}) {
  if (sources.length === 0) {
    return (
      <p className="cal-keeper-sources-none">
        No other calendars on this account yet. Share a calendar with this account in Google Calendar
        (Settings → Share with specific people), then press Sync now.
      </p>
    );
  }
  return (
    <fieldset className="cal-keeper-sources">
      <legend>Also show these calendars</legend>
      <ul>
        {sources.map((source) => {
          const key = `${source.feed}:${source.calendar_id}`;
          return (
            <li key={key} data-cal-source={source.calendar_id}>
              <label>
                <input
                  type="checkbox"
                  checked={source.visible}
                  disabled={pending !== null || (!source.listed && !source.visible)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    onToggle(source, checked);
                  }}
                />
                <span className="cal-keeper-swatch" aria-hidden="true" style={source.color ? { background: source.color } : undefined} />
                <span className="cal-keeper-source-name">{source.name}</span>
                {pending === `source:${key}` ? <span className="cal-keeper-source-note">Working…</span> : null}
                {!source.listed ? <span className="cal-keeper-source-note">no longer shared with this account</span> : null}
                {source.access === 'freeBusyReader' ? <span className="cal-keeper-source-note">free/busy only: titles hidden by Google</span> : null}
              </label>
              {source.last_error ? <p className="cal-keeper-error" role="status">Could not read it: {source.last_error}</p> : null}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

export function FeedRow({
  id,
  feed,
  now,
  tz,
  pending,
  onAction,
  sources = [],
  onToggleSource,
}: {
  id: CalendarFeedId;
  feed: CalendarFeed | null;
  now: Date;
  tz: string | null;
  pending: string | null;
  onAction: (feed: CalendarFeed, action: CalendarFeedAction) => void;
  sources?: readonly CalendarSource[];
  onToggleSource?: (source: CalendarSource, visible: boolean) => void;
}) {
  const fallback = id === 'family' ? 'Family' : 'Work';
  return (
    <li className="card cal-keeper-feed" data-feed={id}>
      <div className="cal-keeper-feed-head">
        <h3>{feed?.label ?? fallback}</h3>
        <span className="cal-keeper-state" data-state={feed?.state ?? 'not_connected'}>
          {feed ? feedStateWord(feed) : 'not connected'}
        </span>
      </div>
      <dl className="cal-keeper-facts">
        <div>
          <dt>Bound to</dt>
          <dd>{feed?.person?.name ?? 'the house'}</dd>
        </div>
        <div>
          <dt>Account</dt>
          <dd>{feed?.account_email ?? 'none on file'}</dd>
        </div>
        <div>
          <dt>Last sync</dt>
          <dd>{feed ? lastSyncedWord(feed, now, tz) : 'never synced'}</dd>
        </div>
      </dl>
      {feed?.last_error ? (
        <p className="cal-keeper-error" role="status">Last error: {feed.last_error}</p>
      ) : null}
      {feed && actionsFor(feed).length > 0 ? (
        <div className="cal-keeper-actions">
          {actionsFor(feed).map((action) => (
            <button
              className="cal-keeper-action"
              type="button"
              key={action}
              data-cal-action={`${feed.id}:${action}`}
              disabled={pending !== null}
              onClick={() => onAction(feed, action)}
            >
              {pending === `${feed.id}:${action}` ? 'Working…' : ACTION_LABEL[action]}
            </button>
          ))}
        </div>
      ) : null}
      {feed && feed.state !== 'not_connected' && onToggleSource ? (
        <FeedSources sources={sources} pending={pending} onToggle={onToggleSource} />
      ) : null}
    </li>
  );
}

export function CalendarKeeperView({
  state,
  now,
  pending,
  notice,
  onAction,
  sources = [],
  onToggleSource,
}: {
  state: CalendarState;
  now: Date;
  pending: string | null;
  notice: string | null;
  onAction: (feed: CalendarFeed, action: CalendarFeedAction) => void;
  sources?: readonly CalendarSource[];
  onToggleSource?: (source: CalendarSource, visible: boolean) => void;
}) {
  const empty = nothingConfigured(state);
  return (
    <main className="cal-keeper">
      <Masthead title="Calendars" sub="which Google calendars the wall shows, read only" />
      <div className="cal-keeper-stack">
        {notice ? <p className="cal-keeper-notice" role="status">{notice}</p> : null}
        {empty ? (
          <p className="cal-keeper-empty" data-cal-state="unconfigured">
            Neither feed is connected yet. The Google credentials live in the env
            drop-in <code>{CALENDAR_DROP_IN}</code> on the Burrow&apos;s own box;
            until they are in place there is nothing here to sync, and nothing is
            wrong.
          </p>
        ) : null}
        <ul className="cal-keeper-feeds">
          {ROWS.map((id) => (
            <FeedRow
              id={id}
              feed={state.feeds.find((feed) => feed.id === id) ?? null}
              now={now}
              tz={state.tz}
              pending={pending}
              onAction={onAction}
              sources={sourcesFor(sources, id)}
              onToggleSource={onToggleSource}
              key={id}
            />
          ))}
        </ul>
        <p className="cal-keeper-foot">
          The Burrow only ever reads these calendars. Nothing here writes back to Google.
        </p>
      </div>
    </main>
  );
}

export function CalendarKeeperUnavailable({
  loaded,
  notice,
  onRetry,
}: {
  loaded: boolean;
  notice: string | null;
  onRetry: () => void;
}) {
  return (
    <main className="cal-keeper">
      <Masthead title="Calendars" sub="which Google calendars the wall shows, read only" />
      <div className="cal-keeper-stack">
        {loaded ? (
          <>
            <p className="cal-keeper-empty" data-cal-state="unconfigured">
              The Calendar isn&apos;t connected yet. Its Google credentials live in the
              env drop-in <code>{CALENDAR_DROP_IN}</code> on the Burrow&apos;s own box;
              until they are in place there is nothing here to sync.
            </p>
            {notice ? <p className="cal-keeper-notice" role="status">{notice}</p> : null}
            <button className="cal-keeper-action" type="button" onClick={onRetry}>
              Try again
            </button>
          </>
        ) : (
          <p className="cal-keeper-notice" role="status">Opening the calendar desk…</p>
        )}
      </div>
    </main>
  );
}

export function CalendarKeeper() {
  const [state, setState] = useState<CalendarState | null>(() => kept(() => api.calendarKeeper()) ?? null);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sources, setSources] = useState<CalendarSource[]>([]);

  function loadSources(): void {
    // An older server has no such route: the list simply stays empty.
    api.calendarSources().then((next) => setSources(next.sources)).catch(() => undefined);
  }

  function load(): void {
    loadSources();
    api.calendarKeeper()
      .then((next) => {
        setState(next);
        setNotice(null);
      })
      .catch((error: unknown) => {
        // The routes may not exist yet, or the desk may be refusing. Either
        // way the Keeper sees an honest "not connected", never a crash. A desk
        // already showing from an earlier copy stays up on any failure but a
        // refusal (smooth pass ruling iv, ISC-94, ISC-36); with none showing
        // it is null already.
        setState((current) => (isRefusal(error) ? null : current));
        setNotice(message(error));
      })
      .finally(() => setLoaded(true));
  }

  useEffect(load, []);

  function run(feed: CalendarFeed, action: CalendarFeedAction): void {
    const key = `${feed.id}:${action}`;
    if (pendingRef.current !== null) return;
    pendingRef.current = key;
    setPending(key);
    setNotice(null);
    api.calendarFeedAction(feed.id, action)
      .then((updated) => {
        setState((current) => (current ? applyFeed(current, updated) : current));
        setNotice(`${updated.label} is ${feedStateWord(updated)}.`);
        loadSources();
      })
      .catch((error: unknown) => setNotice(message(error)))
      .finally(() => {
        pendingRef.current = null;
        setPending(null);
      });
  }

  function toggle(source: CalendarSource, visible: boolean): void {
    const key = `source:${source.feed}:${source.calendar_id}`;
    if (pendingRef.current !== null) return;
    pendingRef.current = key;
    setPending(key);
    setNotice(null);
    api.calendarSourceVisible(source.feed, source.calendar_id, visible)
      .then((updated) => {
        setSources((current) => current.map((row) => (row.feed === updated.feed && row.calendar_id === updated.calendar_id ? updated : row)));
        setNotice(visible ? `${updated.name} now shows on the wall and in the calendar.` : `${updated.name} is hidden.`);
        api.calendarKeeper().then(setState).catch(() => undefined);
      })
      .catch((error: unknown) => setNotice(message(error)))
      .finally(() => {
        pendingRef.current = null;
        setPending(null);
      });
  }

  if (!state) {
    return (
      <CalendarKeeperUnavailable
        loaded={loaded}
        notice={notice}
        onRetry={() => { setLoaded(false); load(); }}
      />
    );
  }

  return (
    <CalendarKeeperView
      state={state}
      now={new Date()}
      pending={pending}
      notice={notice}
      onAction={run}
      sources={sources}
      onToggleSource={toggle}
    />
  );
}
