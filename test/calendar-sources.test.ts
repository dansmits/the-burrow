import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { openDb, type DB } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { READONLY_SCOPE, TOKEN_URL, resetCalendarFetch, setCalendarFetch } from '../server/modules/calendar/google.ts';
import { seedFeeds } from '../server/modules/calendar/feeds.ts';
import { syncFeed } from '../server/modules/calendar/sync.ts';
import { eventsBetween } from '../server/modules/calendar/view.ts';
import { exportSources, listSources, restoreSources, setSourceVisible } from '../server/modules/calendar/sources.ts';

const NOW = Date.parse('2026-08-29T19:00:00Z');
const TODAY = '2026-08-29';
const MAIN = 'family@group.calendar.google.com';
const SECOND = 'alex@example.test';

const ENV = ['BURROW_CAL_CLIENT_ID', 'BURROW_CAL_CLIENT_SECRET', 'BURROW_CAL_FAMILY_REFRESH_TOKEN', 'BURROW_CAL_FAMILY_CALENDAR_ID'] as const;

const event = (id: string, summary: string, hour: number) => ({
  id, status: 'confirmed', summary, updated: '2026-08-01T00:00:00Z',
  start: { dateTime: `2026-08-29T${String(hour).padStart(2, '0')}:00:00-05:00` },
  end: { dateTime: `2026-08-29T${String(hour + 1).padStart(2, '0')}:00:00-05:00` },
});

let db: DB;
let calls: string[];
let wifeFails = false;

beforeEach(() => {
  process.env.BURROW_CAL_CLIENT_ID = 'id';
  process.env.BURROW_CAL_CLIENT_SECRET = 'secret';
  process.env.BURROW_CAL_FAMILY_REFRESH_TOKEN = 'refresh';
  process.env.BURROW_CAL_FAMILY_CALENDAR_ID = MAIN;
  db = openDb(':memory:', allMigrations());
  seedFeeds(db, NOW);
  calls = [];
  wifeFails = false;
  setCalendarFetch(async (input) => {
    const url = String(input);
    calls.push(url);
    if (url === TOKEN_URL) return Response.json({ access_token: 'at', scope: READONLY_SCOPE });
    if (url.endsWith('/calendars/primary')) return Response.json({ id: 'dan@example.test' });
    if (url.includes('/users/me/calendarList')) {
      return Response.json({ items: [
        { id: MAIN, summary: 'Family', backgroundColor: '#16A765' },
        { id: 'dan@example.test', summary: 'Dan', primary: true, backgroundColor: '#4986e7' },
        { id: SECOND, summary: 'Alex', backgroundColor: '#F691B2', accessRole: 'reader' },
      ] });
    }
    if (url.includes(`/calendars/${encodeURIComponent(MAIN)}/events`)) return Response.json({ items: [event('shared', 'Dinner at Grandma\'s', 18)] });
    if (url.includes(`/calendars/${encodeURIComponent(SECOND)}/events`)) {
      if (wifeFails) return new Response('{}', { status: 404 });
      return Response.json({ items: [event('book', 'Book club', 19), event('shared', 'Dinner at Grandma\'s', 18)] });
    }
    return Response.json({ items: [] });
  });
});

afterEach(() => {
  resetCalendarFetch();
  for (const name of ENV) delete process.env[name];
  db.close();
});

describe('the Keeper picks which of an account\'s calendars the house shows', () => {
  test('a sync lists the account\'s other calendars, unticked, and leaves the feed\'s own calendar out', async () => {
    await syncFeed(db, 'family', NOW);
    const sources = listSources(db);
    expect(sources.map(({ calendar_id, name, color, visible, listed }) => ({ calendar_id, name, color, visible, listed }))).toEqual([
      { calendar_id: SECOND, name: 'Alex', color: '#f691b2', visible: false, listed: true },
      { calendar_id: 'dan@example.test', name: 'Dan', color: '#4986e7', visible: false, listed: true },
    ]);
    expect(eventsBetween(db, TODAY, TODAY).map(({ id }) => id)).toEqual(['family:shared']);
    expect(calls.some((url) => url.includes(encodeURIComponent(SECOND)))).toBe(false);
  });

  test('ticking a calendar brings its events in, named and coloured, and an event both calendars hold shows once', async () => {
    await syncFeed(db, 'family', NOW);
    setSourceVisible(db, 'family', SECOND, true, NOW);
    await syncFeed(db, 'family', NOW + 1);
    const events = eventsBetween(db, TODAY, TODAY);
    expect(events.map(({ id, calendar }) => ({ id, calendar }))).toEqual([
      { id: 'family:shared', calendar: undefined },
      { id: 'family:book', calendar: { id: SECOND, name: 'Alex', color: '#f691b2' } },
    ]);
  });

  test('unticking takes its events off at once', async () => {
    await syncFeed(db, 'family', NOW);
    setSourceVisible(db, 'family', SECOND, true, NOW);
    await syncFeed(db, 'family', NOW + 1);
    setSourceVisible(db, 'family', SECOND, false, NOW + 2);
    expect(eventsBetween(db, TODAY, TODAY).map(({ id }) => id)).toEqual(['family:shared']);
  });

  test('a ticked calendar that fails is noted on its own row and never fails the feed', async () => {
    await syncFeed(db, 'family', NOW);
    setSourceVisible(db, 'family', SECOND, true, NOW);
    wifeFails = true;
    const outcome = await syncFeed(db, 'family', NOW + 1);
    expect(outcome.result).toBe('synced');
    expect(listSources(db).find((s) => s.calendar_id === SECOND)?.last_error).toContain('no such calendar');
    expect(eventsBetween(db, TODAY, TODAY).map(({ id }) => id)).toEqual(['family:shared']);
  });

  test('the ticks survive an export and a restore', async () => {
    await syncFeed(db, 'family', NOW);
    setSourceVisible(db, 'family', SECOND, true, NOW);
    const files = exportSources(db);
    expect(files.map(({ path }) => path)).toEqual(['calendar/sources.json']);
    const fresh = openDb(':memory:', allMigrations());
    seedFeeds(fresh, NOW);
    restoreSources(fresh, files);
    expect(listSources(fresh).filter((s) => s.visible).map((s) => s.calendar_id)).toEqual([SECOND]);
    expect(exportSources(fresh)).toEqual(files);
    fresh.close();
  });
});
