import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { FAMILY, seedUsers, userId } from '../server/seed.ts';
import { formatBirthday } from '../client/src/screens/Family.tsx';
import { formatJoined } from '../client/src/screens/Profile.tsx';

type App = ReturnType<typeof createApp>;
let tmp: string;

function freshApp(): App {
  return createApp(join(tmp, `${rid('profile-app')}.sqlite`));
}

function req(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string } = {},
): Request {
  const headers: Record<string, string> = {
    origin: 'http://burrow.local',
    host: 'burrow.local',
  };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  return new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function cookieFor(app: App, name: string): string {
  const raw = rid('testsid') + crypto.randomUUID().replaceAll('-', '');
  const at = new Date();
  app.db
    .query(
      'INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)',
    )
    .run(
      sha256(raw),
      userId(name),
      at.toISOString(),
      new Date(at.getTime() + 60_000).toISOString(),
      'profile-test',
    );
  return `${COOKIE}=${raw}`;
}

function household() {
  const app = freshApp();
  seedUsers(app.db);
  return {
    app,
    cookies: Object.fromEntries(
      FAMILY.map((person) => [person.name, cookieFor(app, person.name)]),
    ) as Record<string, string>,
  };
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-profile-test-'));
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('family profile privacy contracts', () => {
  test('/api/people supplies all six routable profiles with joined evidence', async () => {
    const { app, cookies } = household();
    const response = await app.fetch(req('/api/people', { cookie: cookies.Nora }));
    expect(response.status).toBe(200);
    const people = (await response.json()) as { slug: string; created_at: string }[];
    expect(people).toHaveLength(6);
    expect(new Set(people.map((person) => person.slug)).size).toBe(6);
    expect(people.every((person) => person.slug.length > 0)).toBe(true);
    expect(people.every((person) => !Number.isNaN(Date.parse(person.created_at)))).toBe(true);
  });

  test('/api/panel contains no profile fixture content', async () => {
    const { app } = household();
    const profileBlurb = 'PROFILE-BLURB-MUST-STAY-OFF-PANEL';
    app.db.query('UPDATE users SET blurb = ? WHERE id = ?').run(profileBlurb, userId('Nora'));

    const response = await app.fetch(req('/api/panel'));
    expect(response.status).toBe(200);
    const serialized = JSON.stringify(await response.json());
    expect(serialized).not.toContain(profileBlurb);
  });

  test('unknown dates stay honest and recorded dates use the family-facing format', () => {
    expect(formatBirthday(null)).toBe('—');
    expect(formatBirthday('2018-01-19')).toBe('19 January');
    expect(formatJoined(null)).toBe('—');
    expect(formatJoined('2024-06-12T10:00:00.000Z')).toBe('June 2024');
  });

  test("both family surfaces omit the redundant 'Signs in with' row and functional PIN branch", () => {
    const surfaces = [
      ['family cards', readFileSync(new URL('../client/src/screens/Family.tsx', import.meta.url), 'utf8')],
      ['family profile', readFileSync(new URL('../client/src/screens/Profile.tsx', import.meta.url), 'utf8')],
    ] as const;
    expect(surfaces).toHaveLength(2);
    for (const [, source] of surfaces) expect(source.length).toBeGreaterThan(0);

    const violations = surfaces.flatMap(([surface, source]) => [
      ...(source.includes('<dt>Signs in with</dt>') ? [`${surface}: definition row`] : []),
      ...(source.match(/auth_kind\s*===\s*['"]pin['"]/) ? [`${surface}: functional PIN branch`] : []),
    ]);
    expect(violations).toEqual([]);
  });
});

