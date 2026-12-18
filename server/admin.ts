import type { DB } from './db.ts';
import { audit, type AuditRow } from './audit.ts';
import {
  FAMILY_ONLY_MODULES,
  assertPassword,
  clearLockout,
  createUser,
  endSession,
  getUser,
  hashSecret,
  isLocked,
  listGrants,
  listSessions,
  listTokens,
  listUsers,
  mintableScopes,
  mintToken,
  revokeToken,
  sessionIdFor,
  setDisabled,
  setGrants,
  setSecret,
  updateUser,
  type Actor,
  type CreateUserInput,
  type User,
  type UserPatch,
} from './auth.ts';
import { badRequest, forbidden, matchPath, notFound } from './lib/http.ts';
import { now } from './lib/ids.ts';
import { MODULES } from './modules/index.ts';
import { dayKey } from './lib/day.ts';

type BodyReader = <T>() => Promise<T>;

export type ActivityWeek = {
  start: string;
  tasks: number;
  calendar: number;
  groceries: number;
  house: number;
  other: number;
};

export type ActivityPerson = {
  user_id: string;
  name: string;
  glyph: string;
  weeks: ActivityWeek[];
  totals: Omit<ActivityWeek, 'start'>;
};

export type ActivityOverview = {
  week_starts: string[];
  people: ActivityPerson[];
};

/** Which part of the house a change belongs to, by the first word of its audit action. */
export type ActivityArea = 'tasks' | 'calendar' | 'groceries' | 'house' | 'other';

export type ActivityLogItem = {
  id: string;
  when: string;
  user_id: string;
  name: string;
  glyph: string;
  feature: ActivityArea;
  what: string;
};

export type ActivityLogPage = {
  page: number;
  limit: number;
  has_more: boolean;
  items: ActivityLogItem[];
};

const EMPTY_COUNTS: Omit<ActivityWeek, 'start'> = {
  tasks: 0,
  calendar: 0,
  groceries: 0,
  house: 0,
  other: 0,
};

function weekStartForDay(familyDay: string): string {
  const noon = new Date(`${familyDay}T12:00:00.000Z`);
  noon.setUTCDate(noon.getUTCDate() - noon.getUTCDay());
  return noon.toISOString().slice(0, 10);
}

function familyWeekStart(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return weekStartForDay(dayKey(date));
}

function eightWeekStarts(at: Date): string[] {
  const current = new Date(`${familyWeekStart(at)}T12:00:00.000Z`);
  return Array.from({ length: 8 }, (_, index) => {
    const start = new Date(current);
    start.setUTCDate(start.getUTCDate() - (7 - index) * 7);
    return start.toISOString().slice(0, 10);
  });
}

function ignoredAuditAction(action: string): boolean {
  return action.startsWith('zones.');
}

export function activityArea(action: string): ActivityArea {
  if (action.startsWith('tasks.')) return 'tasks';
  if (action.startsWith('calendar.')) return 'calendar';
  if (action.startsWith('grocery.')) return 'groceries';
  if (action.startsWith('lists.')) return 'groceries';
  if (action.startsWith('map.')) return 'house';
  return 'other';
}

/**
 * Eight weeks of attributable household activity: every change a signed-in
 * person made, counted by the part of the house it touched.
 */
export function activityOverview(
  db: DB,
  at = new Date(),
  _viewerId?: string,
): ActivityOverview {
  const week_starts = eightWeekStarts(at);
  const includedWeeks = new Set(week_starts);
  const people = listUsers(db).map<ActivityPerson>((user) => ({
    user_id: user.id,
    name: user.name,
    glyph: user.glyph,
    weeks: week_starts.map((start) => ({ start, ...EMPTY_COUNTS })),
    totals: { ...EMPTY_COUNTS },
  }));
  const byUser = new Map(people.map((person) => [person.user_id, person]));

  const weekFor = (userId: string, timestamp: string): ActivityWeek | null => {
    const person = byUser.get(userId);
    if (!person) return null;
    const start = familyWeekStart(timestamp);
    if (!includedWeeks.has(start)) return null;
    return person.weeks.find((week) => week.start === start) ?? null;
  };

  const audits = db
    .query<{ user_id: string; at: string; action: string }, []>(
      `SELECT substr(actor, 6) AS user_id, at, action
         FROM audit_log
        WHERE actor LIKE 'user:%'`,
    )
    .all();
  for (const row of audits) {
    if (ignoredAuditAction(row.action)) continue;
    const week = weekFor(row.user_id, row.at);
    if (!week) continue;
    week[activityArea(row.action)]++;
  }

  for (const person of people) {
    for (const week of person.weeks) {
      for (const key of Object.keys(EMPTY_COUNTS) as (keyof typeof EMPTY_COUNTS)[]) person.totals[key] += week[key];
    }
  }

  return { week_starts, people };
}

export function activityForUser(db: DB, userId: string, at = new Date()): ActivityPerson {
  const person = activityOverview(db, at, userId).people.find(
    (candidate) => candidate.user_id === userId,
  );
  if (!person) throw notFound('no such person');
  return person;
}

function entityWords(target: string | null): string {
  if (!target) return 'house device';
  const [kind, ...parts] = target.split('.');
  const name = parts.join(' ').replaceAll('_', ' ').trim();
  return `${name || 'house'} ${kind === 'light' ? 'light' : 'device'}`;
}

function auditWords(action: string, target: string | null): string {
  if (action === 'map.toggle') return `toggled the ${entityWords(target)}`;
  if (action === 'map.media') return `used the ${entityWords(target)}`;
  if (action === 'session.login') return 'signed in';
  if (action === 'session.logout') return 'signed out';
  if (action.startsWith('tasks.')) return 'changed something in Tasks';
  if (action.startsWith('calendar.')) return 'changed the calendar';
  if (action.startsWith('grocery.')) return 'changed the groceries';
  if (action.startsWith('lists.')) return 'changed the lists';
  if (action.startsWith('owlery.')) return 'changed the note board';
  if (action.startsWith('admin.')) return 'changed a setting';
  return 'changed something';
}

/** A merged feed with no raw audit metadata. */
export function activityLog(
  db: DB,
  options: { page?: number; limit?: number } = {},
): ActivityLogPage {
  const page = options.page ?? 1;
  const limit = options.limit ?? 50;
  if (!Number.isSafeInteger(page) || page < 1) throw badRequest('page must be a positive number');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw badRequest('limit must be between 1 and 100');
  }

  const audits = db
    // guests: Keeper-only route: administrative records and identity management
    .query<
      {
        id: number;
        when: string;
        user_id: string;
        name: string;
        glyph: string;
        action: string;
        target: string | null;
      },
      []
    >(
      `SELECT a.id, a.at AS 'when', substr(a.actor, 6) AS user_id,
              u.name, u.glyph, a.action, a.target
         FROM audit_log a
         JOIN users u ON u.id = substr(a.actor, 6)
        WHERE a.actor LIKE 'user:%'`,
    )
    .all();
  const items: ActivityLogItem[] = audits
    .filter((row) => !ignoredAuditAction(row.action))
    .map((row) => ({
      id: `audit:${row.id}`,
      when: row.when,
      user_id: row.user_id,
      name: row.name,
      glyph: row.glyph,
      feature: activityArea(row.action),
      what: auditWords(row.action, row.target),
    }));

  items.sort((a, b) => b.when.localeCompare(a.when) || b.id.localeCompare(a.id));
  const offset = (page - 1) * limit;
  return {
    page,
    limit,
    has_more: offset + limit < items.length,
    items: items.slice(offset, offset + limit),
  };
}

function adminPerson(db: DB, user: User) {
  const { secret_hash, ...safe } = user;
  return {
    ...safe,
    grants: listGrants(db, user.id),
    has_secret: secret_hash !== null,
    locked: isLocked(db, user),
  };
}

function personOrThrow(db: DB, id: string): User {
  const user = getUser(db, id);
  if (!user) throw notFound('no such person');
  return user;
}

function keepOneActiveAdmin(db: DB, user: User): void {
  if (user.role !== 'admin' || user.disabled_at !== null) return;
  const admins =
    // guests: Keeper-only route: administrative records and identity management
    db.query<{ n: number }, []>(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL",
    ).get()?.n ?? 0;
  if (admins <= 1) {
    throw badRequest(
      'that would leave nobody holding the keys — make someone else a keeper first',
    );
  }
}

function auditMeta(changed: UserPatch): Record<string, unknown> {
  const meta: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changed)) {
    meta[key] = key === 'birthday' || key === 'blurb' ? true : value;
  }
  return meta;
}

function filteredAudit(db: DB, url: URL): AuditRow[] {
  const rawLimit = url.searchParams.get('limit');
  const requested = rawLimit === null ? 100 : Number(rawLimit);
  if (!Number.isFinite(requested) || requested < 1) {
    throw badRequest('limit must be a positive number');
  }
  const limit = Math.min(500, Math.floor(requested));
  const action = url.searchParams.get('action')?.trim();
  const actor = url.searchParams.get('actor')?.trim();
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (action) {
    where.push('action LIKE ?');
    params.push(`${action}%`);
  }
  if (actor) {
    where.push('actor = ?');
    params.push(actor);
  }
  params.push(limit);
  return db
    .query<AuditRow, (string | number)[]>(
      `SELECT id, at, actor, action, target, meta, via
         FROM audit_log
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY id DESC
        LIMIT ?`,
    )
    .all(...params);
}

function scopeOptions() {
  const labels = new Map<string, string>([
    ['core:read', 'The Burrow (core) — read'],
    ['core:write', 'The Burrow (core) — write'],
  ]);
  for (const module of MODULES) {
    labels.set(`${module.id}:read`, `${module.title} — read`);
    labels.set(`${module.id}:write`, `${module.title} — write`);
  }
  // The keeper-by-proxy scopes are enumerated by hand in `auth.ts`, so their
  // labels are written by hand here — one line each, beside the scope that
  // earned it. A scope with no label would render as an unnamed checkbox on a
  // page that hands out access; there is no derivation to fall back on.
  labels.set('owlery:keeper', "Note board · bring back a cleared note (acts for a Keeper)");
  labels.set('grocery:keeper', "Groceries · parent controls (acts for a Keeper)");
  labels.set('lists:keeper', "Lists · parent controls (acts for a Keeper)");
  labels.set('alexa:keeper', "Alexa lists · parent controls (acts for a Keeper)");
  labels.set('calendar:keeper', "Calendar · parent controls (acts for a Keeper)");
  labels.set('music:keeper', "Music · home speakers (acts for a Keeper)");
  labels.set('pensieve:keeper', "Photos · who is who in the photos (acts for a Keeper)");
  labels.set('tasks:keeper', "Tasks · parent controls (acts for a Keeper); never credits' gifts, takes, prices or approvals, what a task pays, who earns, the shape of a paying task or a PIN: those are a parent's on a phone");
  labels.set('map:keeper', "The House · parent controls (acts for a Keeper)");
  return mintableScopes().map((scope) => ({
    scope, label: labels.get(scope)!, family_only: FAMILY_ONLY_MODULES.has(scope.split(':')[0]),
  }));
}

/**
 * The Keeper's Desk core surface. The app performs the one admin gate before
 * dispatch; each mutation still owns its audit row here.
 */
export async function handleAdmin(
  db: DB,
  actor: Actor,
  req: Request,
  url: URL,
  body: BodyReader,
): Promise<unknown> {
  const sub = url.pathname.slice('/api/admin'.length) || '/';

  if (sub === '/stats/overview' && req.method === 'GET') {
    return activityOverview(
      db,
      new Date(),
      actor.kind === 'user' ? actor.user.id : undefined,
    );
  }

  if (sub === '/stats/log' && req.method === 'GET') {
    const rawPage = url.searchParams.get('page');
    const rawLimit = url.searchParams.get('limit');
    return activityLog(db, {
      page: rawPage === null ? undefined : Number(rawPage),
      limit: rawLimit === null ? undefined : Number(rawLimit),
    });
  }

  if (sub === '/people' && req.method === 'GET') {
    return listUsers(db).map((user) => adminPerson(db, user));
  }

  if (sub === '/people' && req.method === 'POST') {
    const input = await body<Record<string, unknown>>();
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw badRequest('say who should live here');
    }
    const secret = input.secret;
    assertPassword(secret);
    const { secret: _drop, ...profile } = input;
    // Hash before the row exists; the initial transactional insert includes it.
    const secretHash = await hashSecret(secret);
    const user = createUser(db, profile as unknown as CreateUserInput, secretHash);
    audit(db, actor, 'admin.person.create', user.id, {
      name: user.name,
      role: user.role,
      auth_kind: user.auth_kind,
      glyph: user.glyph,
    });
    return adminPerson(db, personOrThrow(db, user.id));
  }

  const secretRoute = matchPath('/people/:id/secret', sub);
  if (secretRoute && req.method === 'POST') {
    personOrThrow(db, secretRoute.id!);
    const input = await body<Record<string, unknown>>();
    const secret = input?.secret;
    assertPassword(secret);
    await setSecret(db, secretRoute.id!, secret);
    audit(db, actor, 'admin.secret.reset', secretRoute.id!, {});
    return { ok: true };
  }

  const unlockRoute = matchPath('/people/:id/unlock', sub);
  if (unlockRoute && req.method === 'POST') {
    clearLockout(db, unlockRoute.id!);
    audit(db, actor, 'admin.unlock', unlockRoute.id!, {});
    return { ok: true };
  }

  const grantsRoute = matchPath('/people/:id/grants', sub);
  if (grantsRoute && req.method === 'PUT') {
    const input = await body<Record<string, unknown>>();
    const grants = setGrants(db, grantsRoute.id!, input?.grants);
    audit(db, actor, 'admin.grants.set', grantsRoute.id!, { grants });
    return adminPerson(db, personOrThrow(db, grantsRoute.id!));
  }

  const disableRoute = matchPath('/people/:id/disable', sub);
  if (disableRoute && req.method === 'POST') {
    const user = db.transaction(() => {
      const current = personOrThrow(db, disableRoute.id!);
      keepOneActiveAdmin(db, current);
      return setDisabled(db, current.id, true);
    })();
    audit(db, actor, 'admin.person.disable', user.id, {});
    return adminPerson(db, user);
  }

  const enableRoute = matchPath('/people/:id/enable', sub);
  if (enableRoute && req.method === 'POST') {
    const user = setDisabled(db, enableRoute.id!, false);
    audit(db, actor, 'admin.person.enable', user.id, {});
    return adminPerson(db, user);
  }

  const personRoute = matchPath('/people/:id', sub);
  if (personRoute && req.method === 'PATCH') {
    const patch = await body<UserPatch>();
    const current = personOrThrow(db, personRoute.id!);
    const update = db.transaction(() => {
      if (
        current.role === 'admin'
        && (patch?.role === 'member' || patch?.role === 'guest')
      ) {
        keepOneActiveAdmin(db, current);
      }
      return updateUser(db, current.id, patch);
    })();
    audit(db, actor, 'admin.person.edit', current.id, auditMeta(update.changed));
    return adminPerson(db, update.user);
  }

  if (sub === '/sessions' && req.method === 'GET') {
    return listSessions(db);
  }

  const impersonateRoute = matchPath('/impersonate/:userId', sub);
  if (impersonateRoute && req.method === 'POST') {
    // Impersonation belongs to a person's cookie session. Legacy `admin`/`*`
    // agent scopes still pass the shared Keeper gate by design, but may never
    // use an accompanying cookie to mutate that person's session.
    if (actor.kind !== 'user' || actor.via) {
      throw forbidden("the keeper's desk is for grown-ups");
    }
    const sessionId = sessionIdFor(req);
    if (!sessionId) throw notFound('no such session');

    const target = db.transaction(() => {
      const at = now();
      const session = db
        .query<
          { user_id: string; expires_at: string; acting_as: string | null },
          [string]
        >('SELECT user_id, expires_at, acting_as FROM sessions WHERE id = ?')
        .get(sessionId);
      if (
        !session
        || session.user_id !== actor.user.id
        || session.expires_at <= at
      ) {
        throw notFound('no such session');
      }

      const real = getUser(db, session.user_id);
      if (!real || real.disabled_at || real.role !== 'admin') {
        throw forbidden("the keeper's desk is for grown-ups");
      }
      if (session.acting_as !== null) {
        throw forbidden("the keeper's desk is for grown-ups");
      }

      const currentTarget = personOrThrow(db, impersonateRoute.userId!);
      if (currentTarget.role === 'admin') {
        throw forbidden('you can only see the Burrow as a member or a guest');
      }
      if (currentTarget.disabled_at) {
        throw badRequest('that person cannot use the Burrow right now');
      }

      const changed = db
        .query(
          `UPDATE sessions SET acting_as = ?
             WHERE id = ? AND user_id = ? AND acting_as IS NULL AND expires_at > ?`,
        )
        .run(currentTarget.id, sessionId, real.id, at).changes;
      if (!changed) throw notFound('no such session');
      audit(
        db,
        { kind: 'user', user: real, scopes: actor.scopes },
        'admin.impersonate.start',
        currentTarget.id,
        {},
      );
      return currentTarget;
    }).immediate();
    return { ok: true, as: { id: target.id, name: target.name } };
  }

  if (sub === '/impersonate' && req.method === 'DELETE') {
    throw forbidden("the keeper's desk is for grown-ups");
  }

  const sessionRoute = matchPath('/sessions/:id', sub);
  if (sessionRoute && req.method === 'DELETE') {
    if (!endSession(db, sessionRoute.id!)) throw notFound('no such session');
    audit(db, actor, 'admin.session.end', sessionRoute.id!, {});
    return { ok: true };
  }

  if (sub === '/audit' && req.method === 'GET') {
    return filteredAudit(db, url);
  }

  if (sub === '/tokens' && req.method === 'GET') {
    return listTokens(db);
  }

  if (sub === '/tokens' && req.method === 'POST') {
    const input = await body<Record<string, unknown>>();
    const minted = mintToken(
      db,
      input?.name as string,
      input?.scopes as string[],
      input?.user_id,
    );
    audit(db, actor, 'admin.token.mint', minted.id, {
      name: minted.name,
      scopes: minted.scopes,
      user: minted.user_id,
    });
    return { token: minted.token };
  }

  const revokeRoute = matchPath('/tokens/:id/revoke', sub);
  if (revokeRoute && req.method === 'POST') {
    if (!revokeToken(db, revokeRoute.id!)) throw notFound('no such token');
    audit(db, actor, 'admin.token.revoke', revokeRoute.id!, {});
    return { ok: true };
  }

  if (sub === '/scopes' && req.method === 'GET') {
    return scopeOptions();
  }

  throw notFound('no such admin route');
}
