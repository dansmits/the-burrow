/**
 * FACES: lane C's file (run ISA wall-kit F1, ISC-10 to
 * ISC-19, ISC-103), and five ways to wear one (feat/faces-five-ways, approved
 * mockup var/mockup-faces.html).
 *
 * Each of the family has a face mark on the wall, chosen by a parent on a
 * signed-in phone, one way at a time:
 *
 * - the library face: the face the photo library already knows them by. It
 *   follows the library: the Burrow asks Immich for it again at most an hour
 *   after it last did (`bytes.ts`), so a new face chosen there shows here;
 * - a photo: any photo in the library, cropped square on the phone, kept by
 *   the Burrow as its own picture with the photo's id beside it;
 * - an upload: a picture from the phone, cropped the same way;
 * - a character: one of the pictures the Burrow ships (`client/public/faces/`),
 *   on one of four tints. Drawn as pictures, never as emoji, because the wall's
 *   browser cannot be relied on to hold an emoji font;
 * - their letter, when none of these is chosen.
 *
 * A parent also lists the names an event's title may call each person (their
 * first name always, and the nicknames a parent lists); the wall reads the
 * titles for those names (`client/src/wall/people/match.ts`).
 *
 * What is stored (`pensieve_faces`) is ids, the character's key and tint, and
 * the listed names, exported as `pensieve/faces.json`; a kept picture's bytes
 * are a media row, exported with the rest of the media. A library face stays
 * in the house Immich and is served from there, through the cache Pensieve
 * already keeps. Every picture goes out on two doors only: the wall's
 * login-free read from inside `BURROW_WALL_NETS` (refused when that setting is
 * unset), and the signed-in family's routes. Never in an audit row or a commit.
 */

import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import { demoFacePath, demoImageResponse, isPensieveDemo } from '../../demo/index.ts';
import type { DB, Migration } from '../../db.ts';
import { badRequest, HttpError, notFound } from '../../lib/http.ts';
import type { PanelAnswer } from '../../lib/lane-seams.ts';
import { inNets } from '../../lib/nets.ts';
import { nameFor } from '../../lib/guests.ts';
import { exactKeys, fileText, jsonRows } from '../../lib/restore.ts';
import { hasLineBreak, type TextNormalization } from '../../lib/text.ts';
import { discardUnreferencedMediaRow, getMedia, type MediaRow } from '../../media.ts';
import type { Ctx, ExportFile, PanelApiCtx, RestorePeople, Route, ViewCtx } from '../../module.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { faceResponse, FACE_FRESH_MS } from './bytes.ts';
import { imageType } from './cache.ts';
import { immichConfig } from './immich.ts';
import { uuid } from './items.ts';
import { familyPerson, requireParent } from './mapping.ts';
import { storedPeople } from './sync.ts';
import { knownPerson, peopleList } from './view.ts';

export const READY: boolean = true;

export const MIGRATIONS: Migration[] = [
  { name: 'pensieve/002_faces.sql', sql: readFileSync(join(import.meta.dir, '002_faces.sql'), 'utf8') },
  { name: 'pensieve/005_face_kinds.sql', sql: readFileSync(join(import.meta.dir, '005_face_kinds.sql'), 'utf8') },
];

const FILE = 'pensieve/faces.json';

/** The export paths `restoreFaces` reads. */
export const FILES: readonly string[] = [FILE];

/**
 * One family member as the wall draws them: shaped like `WallPerson` in
 * `client/src/api.ts`. `tint` is set only for a character, which is drawn whole
 * on that tint rather than cropped to the ring.
 */
export type WallPersonView = { id: string; name: string; names: string[]; face: string | null; tint?: Tint };

// ── the characters ──────────────────────────────────────────────────────────

/** The grounds a character may stand on: each a token the ring paints (people.css, faces.css). */
export const TINTS = ['sky', 'cream', 'gold', 'paper'] as const;
export type Tint = (typeof TINTS)[number];

export type CharacterGroup = 'Animals' | 'Fantasy' | 'Things';

/**
 * The characters a parent may choose, in the order the page shows them. Each
 * is `client/public/faces/<key>.svg`, Twemoji's art (CC-BY 4.0, credited in
 * that folder's README); test/wall-faces-server.test.ts holds the folder and
 * this list to each other.
 */
export const CHARACTERS: readonly { key: string; label: string; group: CharacterGroup }[] = [
  { key: 'fox', label: 'Fox', group: 'Animals' },
  { key: 'bear', label: 'Bear', group: 'Animals' },
  { key: 'panda', label: 'Panda', group: 'Animals' },
  { key: 'lion', label: 'Lion', group: 'Animals' },
  { key: 'tiger', label: 'Tiger', group: 'Animals' },
  { key: 'koala', label: 'Koala', group: 'Animals' },
  { key: 'frog', label: 'Frog', group: 'Animals' },
  { key: 'penguin', label: 'Penguin', group: 'Animals' },
  { key: 'owl', label: 'Owl', group: 'Animals' },
  { key: 'octopus', label: 'Octopus', group: 'Animals' },
  { key: 'unicorn', label: 'Unicorn', group: 'Animals' },
  { key: 'dog', label: 'Dog', group: 'Animals' },
  { key: 'cat', label: 'Cat', group: 'Animals' },
  { key: 'rabbit', label: 'Rabbit', group: 'Animals' },
  { key: 'hedgehog', label: 'Hedgehog', group: 'Animals' },
  { key: 'turtle', label: 'Turtle', group: 'Animals' },
  { key: 'dragon', label: 'Dragon', group: 'Fantasy' },
  { key: 'wizard', label: 'Wizard', group: 'Fantasy' },
  { key: 'fairy', label: 'Fairy', group: 'Fantasy' },
  { key: 'merperson', label: 'Merperson', group: 'Fantasy' },
  { key: 'robot', label: 'Robot', group: 'Fantasy' },
  { key: 'alien', label: 'Alien', group: 'Fantasy' },
  { key: 'ghost', label: 'Ghost', group: 'Fantasy' },
  { key: 'superhero', label: 'Superhero', group: 'Fantasy' },
  { key: 'rocket', label: 'Rocket', group: 'Things' },
  { key: 'soccer', label: 'Soccer ball', group: 'Things' },
  { key: 'guitar', label: 'Guitar', group: 'Things' },
  { key: 'rainbow', label: 'Rainbow', group: 'Things' },
  { key: 'star', label: 'Star', group: 'Things' },
  { key: 'sunflower', label: 'Sunflower', group: 'Things' },
  { key: 'pizza', label: 'Pizza', group: 'Things' },
  { key: 'palette', label: 'Palette', group: 'Things' },
];

/** A character's picture, the same address on the wall and on a phone. */
export function characterSrc(key: string): string {
  return `/faces/${key}.svg`;
}

const characterOf = (key: string | null) => (key ? CHARACTERS.find((entry) => entry.key === key) ?? null : null);
const isTint = (value: unknown): value is Tint => typeof value === 'string' && (TINTS as readonly string[]).includes(value);

// ── the names a title may call someone ──────────────────────────────────────

/** The most names one person may go by. */
export const MAX_NAMES = 8;
/** The longest one name may be. */
export const MAX_NAME = 24;

/**
 * Words that name a parent by their role. They are everyone's mom or dad, so a
 * title holding one says nothing about whose event it is, and no parent may
 * list one (ISC-103). The wall's reader refuses them too.
 */
export const NO_FACE_WORDS: readonly string[] = ['mom', 'dad', 'mommy', 'daddy'];

/** Letters, joined by a single space, apostrophe, full stop (with or without a space after) or hyphen; it may end in a full stop. */
const NAME = /^[\p{L}\p{M}]+(?:(?:\. |[ '’.-])[\p{L}\p{M}]+)*\.?$/u;

const fold = (name: string) => name.normalize('NFC').toLocaleLowerCase('en-US');
/** Mom, Dad, Mommy or Daddy, in any case, with or without the full stop a name may end in. */
const roleWord = (name: string) => NO_FACE_WORDS.includes(fold(name).replace(/\.$/, ''));

/** A person's first name, the name they go by when a parent has listed none. */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return NAME.test(first) ? first : '';
}

/**
 * The names a parent typed, cleaned: each trimmed, its spaces folded to one,
 * letters only (with a space, apostrophe, full stop or hyphen between them), at
 * most 24 long, never Mom, Dad, Mommy or Daddy; the same name twice is kept
 * once; at most eight. Throws a 400 that says which rule a name broke.
 */
export function cleanNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw badRequest('Send { names }: a list of the names this person goes by.');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== 'string') throw badRequest('Each name must be words.');
    if (hasLineBreak(value)) throw badRequest('Each name is one line.');
    const name = value.normalize('NFC').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    if (name.length > MAX_NAME) throw badRequest(`"${name.slice(0, MAX_NAME)}..." is longer than ${MAX_NAME} letters.`);
    if (!NAME.test(name)) throw badRequest(`"${name}" can hold only letters, with a space, apostrophe or hyphen between them.`);
    if (roleWord(name)) throw badRequest(`"${name}" is everyone's ${fold(name).startsWith('m') ? 'mom' : 'dad'}, so it never picks out one person.`);
    if (seen.has(fold(name))) continue;
    seen.add(fold(name));
    out.push(name);
  }
  if (out.length > MAX_NAMES) throw badRequest(`One person can go by at most ${MAX_NAMES} names.`);
  return out;
}

// ── the stored rows ──────────────────────────────────────────────────────────

type FaceRow = {
  user_id: string;
  person_id: string | null;
  media_id: string | null;
  asset_id: string | null;
  character: string | null;
  tint: string | null;
  names: string;
};
type Member = { id: string; name: string; username: string | null };

/** What a parent chose for one person: at most one way, and the names they listed. */
export type Stored = {
  personId: string | null;
  mediaId: string | null;
  assetId: string | null;
  character: string | null;
  tint: Tint | null;
  names: string[];
};

const NOTHING: Stored = { personId: null, mediaId: null, assetId: null, character: null, tint: null, names: [] };

/** The ways a face is worn, in the words the page and the audit use. */
export type FaceWay = 'library' | 'photo' | 'upload' | 'character' | 'letter';

function faceRows(db: DB): Map<string, Stored> {
  const rows = db.query<FaceRow, []>(
    'SELECT user_id, person_id, media_id, asset_id, character, tint, names FROM pensieve_faces ORDER BY user_id',
  ).all();
  return new Map(rows.map((row) => [row.user_id, {
    personId: row.person_id,
    mediaId: row.media_id,
    assetId: row.asset_id,
    character: row.character,
    tint: isTint(row.tint) ? row.tint : null,
    names: JSON.parse(row.names) as string[],
  }]));
}

const storedOf = (db: DB, userId: string): Stored => faceRows(db).get(userId) ?? NOTHING;

/** Everyone in the family, in family order: enabled, never a guest. */
function members(db: DB): Member[] {
  return db.query<Member, []>(
    // guests: filtered by helper: SQL role clause; every name handed out goes through nameFor for its viewer
    "SELECT id, name, username FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, name",
  ).all();
}

/**
 * The names a title may call this person: always their own first name, then
 * the nicknames a parent listed, each once. The list a parent types only adds
 * names, so no saved list can stop a title saying their first name from
 * wearing their face (the lead's call, 2026-11-22 14:01). Mom, Dad, Mommy and
 * Daddy are never among them.
 */
function namesOf(member: Member, listed: readonly string[] | undefined): string[] {
  const first = firstName(member.name);
  const out = first && !roleWord(first) ? [first] : [];
  for (const name of listed ?? []) if (!out.some((kept) => fold(kept) === fold(name))) out.push(name);
  return out;
}

/** True when a person goes by no name but their first: no nickname is listed beyond it. */
function firstNameOnly(member: Pick<Member, 'name'>, listed: readonly string[] | undefined): boolean {
  const first = fold(firstName(member.name));
  return (listed ?? []).every((name) => fold(name) === first);
}

/** Who already goes by `name`, other than `except`: the second person may not take it. */
function takenBy(db: DB, name: string, except: string): Member | null {
  const rows = faceRows(db);
  const wanted = fold(name);
  return members(db).find((member) => member.id !== except && namesOf(member, rows.get(member.id)?.names).some((n) => fold(n) === wanted)) ?? null;
}

/** Writes one person's row, or removes it when it would say nothing; a picture no longer worn is forgotten. */
function write(db: DB, userId: string, next: Stored): void {
  const before = storedOf(db, userId);
  if (!next.personId && !next.mediaId && !next.character && next.names.length === 0) {
    db.query('DELETE FROM pensieve_faces WHERE user_id = ?').run(userId);
  } else {
    db.query(
      `INSERT INTO pensieve_faces (user_id, person_id, media_id, asset_id, character, tint, names) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET person_id = excluded.person_id, media_id = excluded.media_id, asset_id = excluded.asset_id,
         character = excluded.character, tint = excluded.tint, names = excluded.names`,
    ).run(userId, next.personId, next.mediaId, next.assetId, next.character, next.tint, JSON.stringify(next.names));
  }
  if (before.mediaId && before.mediaId !== next.mediaId) discardUnreferencedMediaRow(db, before.mediaId);
}

/** A kept picture's media row, when it is still there and still a picture. */
function keptPicture(db: DB, mediaId: string | null): MediaRow | null {
  if (!mediaId) return null;
  const row = db.query<MediaRow, [string]>('SELECT * FROM media WHERE id = ?').get(mediaId);
  return row && row.kind === 'image' ? row : null;
}

/** A chosen face the library still knows; a face it has since hidden or forgotten is no face at all. */
function knownFace(db: DB, personId: string | null): string | null {
  return personId && knownPerson(db, personId, null) ? personId : null;
}

/**
 * Names the hour a library face was last asked for, so the wall's address for
 * it changes as often as the Burrow asks Immich again, and a face changed there
 * reaches a browser that has kept the old one.
 */
function freshness(at = Date.now()): string {
  return Math.floor(at / FACE_FRESH_MS).toString(36);
}

/** How one person's face is worn now, and where each door finds it. */
type Worn =
  | { way: 'library'; personId: string }
  | { way: 'photo' | 'upload'; mediaId: string; assetId: string | null }
  | { way: 'character'; character: string; tint: Tint }
  | { way: 'letter' };

function wornOf(db: DB, stored: Stored): Worn {
  const personId = knownFace(db, stored.personId);
  if (personId) return { way: 'library', personId };
  if (keptPicture(db, stored.mediaId)) return { way: stored.assetId ? 'photo' : 'upload', mediaId: stored.mediaId!, assetId: stored.assetId };
  if (characterOf(stored.character) && stored.tint) return { way: 'character', character: stored.character!, tint: stored.tint };
  return { way: 'letter' };
}

/** The wall's own address for a person's face. `v` names the chosen face, so a new pick is never an old cached picture. */
export function wallFaceSrc(userId: string, version: string): string {
  return `/api/panel/m/pensieve/face/${encodeURIComponent(userId)}?v=${version}`;
}

/** The wall's address for what a person wears, or null for the letter. */
function wallSrc(userId: string, worn: Worn): string | null {
  switch (worn.way) {
    case 'library': return wallFaceSrc(userId, `${worn.personId.slice(0, 8)}-${freshness()}`);
    case 'photo':
    case 'upload': return wallFaceSrc(userId, worn.mediaId.slice(0, 12));
    case 'character': return characterSrc(worn.character);
    case 'letter': return null;
  }
}

/** A signed-in phone's address for what a person wears, or null for the letter. */
function phoneSrc(userId: string, worn: Worn): string | null {
  switch (worn.way) {
    case 'library': return `/api/m/pensieve/person/${worn.personId}/face?v=${freshness()}`;
    case 'photo':
    case 'upload': return `/api/m/pensieve/faces/${encodeURIComponent(userId)}/picture?v=${worn.mediaId.slice(0, 12)}`;
    case 'character': return characterSrc(worn.character);
    case 'letter': return null;
  }
}

/** A kept picture, as either door serves it: its id never changes its bytes, so a day in a browser is safe. */
function pictureResponse(db: DB, mediaId: string): Response {
  const { bytes } = getMedia(db, mediaId);
  const view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = imageType(view);
  if (!type) throw notFound('no such face');
  return new Response(view as unknown as BodyInit, {
    headers: {
      'content-type': type,
      'content-length': String(view.byteLength),
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  });
}

// ── the wall ─────────────────────────────────────────────────────────────────

/** The wall panel's `people`, in family order (ISC-10, ISC-12). */
export function panelPeople(ctx: ViewCtx): WallPersonView[] | undefined {
  const rows = faceRows(ctx.db);
  const demo = isPensieveDemo(ctx.db);
  return members(ctx.db).map((member) => {
    const worn = wornOf(ctx.db, rows.get(member.id) ?? NOTHING);
    const face = wallSrc(member.id, worn) ?? (demo ? wallFaceSrc(member.id, '00000000') : null);
    return {
      id: member.id,
      name: nameFor(ctx.db, member.id, member.name, null),
      names: namesOf(member, rows.get(member.id)?.names),
      face,
      ...(worn.way === 'character' ? { tint: worn.tint } : {}),
    };
  });
}

const WALL_FACE = /^\/face\/([A-Za-z0-9_-]{1,64})$/;

export function facesPanelApi({ db, req, ip, method, subPath }: PanelApiCtx): PanelAnswer {
  const match = WALL_FACE.exec(subPath);
  if (method !== 'GET' || !match) return null;
  const wornBy = (id: string | undefined) => {
    const member = familyPerson(db, id);
    return member ? wornOf(db, storedOf(db, member.id)) : null;
  };
  if (isPensieveDemo(db)) {
    // The demo's faces stand in for anyone who has not kept a picture of their own.
    const p = demoFacePath(match[1]!);
    const kept = wornBy(match[1]);
    if (p && kept?.way !== 'photo' && kept?.way !== 'upload') return demoImageResponse(p);
  }
  // Inside the wall's networks, or nothing is looked up at all.
  if (!inNets(ip, process.env.BURROW_WALL_NETS)) return null;
  const worn = wornBy(match[1]);
  if (worn?.way === 'library') return faceResponse(db, worn.personId, req.signal);
  if (worn?.way === 'photo' || worn?.way === 'upload') return pictureResponse(db, worn.mediaId);
  throw notFound('no such face');
}

// ── the generic media door ───────────────────────────────────────────────────

/**
 * `/api/media/:id` for a kept face picture (server/app.ts, MEDIA_GATES): the
 * family signed in may see it, as they may on this module's own routes; a
 * guest may not. A media id no face wears is not this module's to answer.
 */
export function maySeeFaceMedia(db: DB, actor: Actor, mediaId: string): boolean | null {
  const worn = db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM pensieve_faces WHERE media_id = ?').get(mediaId)?.n ?? 0;
  if (!worn) return null;
  return actor.kind === 'user' && actor.user.role !== 'guest' && !actor.user.disabled_at;
}

// ── the parents' page ───────────────────────────────────────────────────────

/** What the parents' Faces page reads, and what every change answers with. */
export type FacesPage = {
  /** Whether the photo library can be asked for faces at all. */
  library_connected: boolean;
  people: {
    id: string;
    name: string;
    /** The names a title may call them. */
    names: string[];
    /** True when no nickname is listed and they go by their first name alone. */
    first_name_only: boolean;
    /** How their face is worn now. */
    way: FaceWay;
    /** The library face's id, when that is the way; else null. */
    photo: string | null;
    /** The library photo a kept picture was cut from, when that is the way; else null. */
    asset: string | null;
    /** The character's key and tint, when that is the way; else null. */
    character: string | null;
    tint: Tint | null;
    /** What they wear, for a signed-in phone, or null for the letter. */
    face: string | null;
  }[];
  /** The faces the photo library knows, by the name the family uses. */
  library: { id: string; name: string; face: string }[];
  /** The characters a parent may choose, and the tints they may stand on. */
  characters: { key: string; label: string; group: CharacterGroup; src: string }[];
  tints: Tint[];
};

function facesPage(db: DB, viewerId: string): FacesPage {
  const rows = faceRows(db);
  const library = peopleList(db, viewerId);
  return {
    library_connected: Boolean(immichConfig() && storedPeople(db)),
    people: members(db).map((member) => {
      const row = rows.get(member.id);
      const worn = wornOf(db, row ?? NOTHING);
      return {
        id: member.id,
        name: nameFor(db, member.id, member.name, viewerId),
        names: namesOf(member, row?.names),
        first_name_only: firstNameOnly(member, row?.names),
        way: worn.way,
        photo: worn.way === 'library' ? worn.personId : null,
        asset: worn.way === 'photo' ? worn.assetId : null,
        character: worn.way === 'character' ? worn.character : null,
        tint: worn.way === 'character' ? worn.tint : null,
        face: phoneSrc(member.id, worn),
      };
    }),
    library: library.map((person) => ({ id: person.id, name: person.name, face: person.face })),
    characters: CHARACTERS.map((entry) => ({ ...entry, src: characterSrc(entry.key) })),
    tints: [...TINTS],
  };
}

function target(ctx: Ctx): { id: string; name: string } {
  const member = familyPerson(ctx.db, ctx.params.id);
  if (!member) throw notFound('no such person in the family');
  return member;
}

function bodyOf(raw: unknown, key: string, message: string): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !exactKeys(raw as Record<string, unknown>, [key])) throw badRequest(message);
  return (raw as Record<string, unknown>)[key];
}

/** The most a kept picture may weigh: the page sends a 512 px square, far under this. */
export const MAX_PICTURE_BYTES = 2 * 1024 * 1024;

const FACE_MESSAGE =
  'Send { face }: null for the letter, { kind: "library", personId }, { kind: "picture", media, asset }, or { kind: "character", character, tint }.';

/** A parent's choice, checked: exactly one way, each naming something the Burrow has. Throws a 400 that says what is wrong. */
export function faceChoice(db: DB, raw: unknown): Omit<Stored, 'names'> {
  const none = { personId: null, mediaId: null, assetId: null, character: null, tint: null };
  if (raw === null) return none;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest(FACE_MESSAGE);
  const face = raw as Record<string, unknown>;
  if (face.kind === 'library' && exactKeys(face, ['kind', 'personId'])) {
    const personId = uuid(face.personId);
    if (!personId || !knownPerson(db, personId, null)) throw badRequest('Choose a face the photo library knows.');
    return { ...none, personId };
  }
  if (face.kind === 'picture' && exactKeys(face, ['kind', 'media', 'asset'])) {
    const mediaId = typeof face.media === 'string' && /^[0-9a-f]{64}$/.test(face.media) ? face.media : null;
    const row = keptPicture(db, mediaId);
    if (!row || !['image/jpeg', 'image/png', 'image/webp'].includes(row.mime)) throw badRequest('Send a picture uploaded to the Burrow: a JPEG, PNG or WebP.');
    if (row.bytes > MAX_PICTURE_BYTES) throw badRequest('That picture is too big for a face: 2 MB is the limit.');
    let assetId: string | null = null;
    if (face.asset !== null) {
      assetId = uuid(face.asset);
      if (!assetId) throw badRequest('The photo it was cut from must be a photo in the library, or null for an upload.');
    }
    return { ...none, mediaId: row.id, assetId };
  }
  if (face.kind === 'character' && exactKeys(face, ['kind', 'character', 'tint'])) {
    const character = typeof face.character === 'string' ? characterOf(face.character) : null;
    if (!character) throw badRequest('Choose one of the characters the Burrow has.');
    if (!isTint(face.tint)) throw badRequest(`Choose a tint: ${TINTS.join(', ')}.`);
    return { ...none, character: character.key, tint: face.tint };
  }
  throw badRequest(FACE_MESSAGE);
}

const wayOfChoice = (choice: Omit<Stored, 'names'>): FaceWay =>
  choice.personId ? 'library' : choice.mediaId ? (choice.assetId ? 'photo' : 'upload') : choice.character ? 'character' : 'letter';

/** Writes one person's choice, keeping their names: the handler audits it, in the same transaction. */
function wearChoice(db: DB, member: { id: string }, choice: Omit<Stored, 'names'>): { action: string; way: FaceWay } {
  write(db, member.id, { ...choice, names: storedOf(db, member.id).names });
  const way = wayOfChoice(choice);
  return { action: way === 'letter' ? 'pensieve.face.cleared' : 'pensieve.face.chosen', way };
}

/** A parent's face pick and clear, and the names each person goes by, on a phone (ISC-11, ISC-12). */
export const ROUTES: Route[] = [
  { method: 'GET', path: '/faces', scope: 'pensieve:read', admin: true, handler: ctx => {
    const viewer = requireParent(ctx);
    return facesPage(ctx.db, viewer);
  } },
  // Choose a face the photo library knows, or null to go back to the letter.
  { method: 'PUT', path: '/faces/:id/photo', scope: 'pensieve:write', admin: true, handler: async ctx => {
    const viewer = requireParent(ctx);
    const member = target(ctx);
    const wanted = bodyOf(await ctx.body<unknown>(), 'personId', 'Send { personId }: a face the photo library knows, or null for the letter.');
    const choice = faceChoice(ctx.db, wanted === null ? null : { kind: 'library', personId: wanted });
    ctx.db.transaction(() => {
      const { action, way } = wearChoice(ctx.db, member, choice);
      audit(ctx.db, ctx.actor, action, member.id, { way });
    }).immediate();
    return facesPage(ctx.db, viewer);
  } },
  // Choose any of the five ways: the library face, a kept picture (a photo's crop or an upload), a character, or null for the letter.
  { method: 'PUT', path: '/faces/:id/face', scope: 'pensieve:write', admin: true, handler: async ctx => {
    const viewer = requireParent(ctx);
    const member = target(ctx);
    const choice = faceChoice(ctx.db, bodyOf(await ctx.body<unknown>(), 'face', FACE_MESSAGE));
    ctx.db.transaction(() => {
      const { action, way } = wearChoice(ctx.db, member, choice);
      audit(ctx.db, ctx.actor, action, member.id, { way });
    }).immediate();
    return facesPage(ctx.db, viewer);
  } },
  // A kept picture, for the family signed in: the phone's own door to it.
  { method: 'GET', path: '/faces/:id/picture', scope: 'pensieve:read', handler: ctx => {
    const viewer = ctx.actor.kind === 'user' ? ctx.actor.user : null;
    if (!viewer || viewer.role === 'guest' || viewer.disabled_at) throw notFound('no such face');
    const member = familyPerson(ctx.db, ctx.params.id);
    const worn = member ? wornOf(ctx.db, storedOf(ctx.db, member.id)) : null;
    if (worn?.way !== 'photo' && worn?.way !== 'upload') throw notFound('no such face');
    return pictureResponse(ctx.db, worn.mediaId);
  } },
  // The nicknames an event's title may call this person, beside their first name, which always counts; an empty list leaves the first name alone.
  { method: 'PUT', path: '/faces/:id/names', scope: 'pensieve:write', admin: true, handler: async ctx => {
    const viewer = requireParent(ctx);
    const member = target(ctx);
    const names = cleanNames(bodyOf(await ctx.body<unknown>(), 'names', 'Send { names }: a list of the names this person goes by.'));
    ctx.db.transaction(() => {
      const effective = namesOf({ ...member, username: null }, names);
      for (const name of effective) {
        const other = takenBy(ctx.db, name, member.id);
        if (other) throw new HttpError(409, `${nameFor(ctx.db, other.id, other.name, viewer)} already goes by "${name}", so a title saying it would not know whose it is.`, 'name_taken');
      }
      write(ctx.db, member.id, { ...storedOf(ctx.db, member.id), names: firstNameOnly(member, names) ? [] : names });
      audit(ctx.db, ctx.actor, 'pensieve.face.names', member.id, { count: names.length });
    }).immediate();
    return facesPage(ctx.db, viewer);
  } },
];

// ── the export ───────────────────────────────────────────────────────────────

type FaceExportRow = {
  person: string;
  photo: string | null;
  names: string[];
  /** A kept picture: its media id (the bytes are `media/<id>.<ext>` in the export) and the library photo it was cut from, or null. */
  picture?: { media: string; asset: string | null };
  character?: { name: string; tint: Tint };
};

/**
 * `pensieve/faces.json`: one row per person a parent set something for, named
 * by username, with the chosen library face's id, the listed names, and a kept
 * picture or a character when that is the way. A row with neither carries no
 * such key, so a house that only ever chose library faces exports exactly as
 * before. No file when no one has a row.
 */
export function exportFaces(db: DB, text?: TextNormalization): ExportFile[] {
  const rows = db.query<FaceRow & { who: string }, []>(
    // guests: export/restore/migration: a row names its person by username
    `SELECT f.user_id, f.person_id, f.media_id, f.asset_id, f.character, f.tint, f.names, COALESCE(u.username, u.name) AS who
       FROM pensieve_faces f JOIN users u ON u.id = f.user_id ORDER BY who, f.user_id`,
  ).all();
  if (!rows.length) return [];
  const out: FaceExportRow[] = rows.map((row) => ({
    person: row.who,
    photo: row.person_id,
    names: (JSON.parse(row.names) as string[]).map((name, index) => (text ? text.line(name, `${FILE}:${row.who}:${index}`) : name)),
    ...(row.media_id ? { picture: { media: row.media_id, asset: row.asset_id } } : {}),
    ...(row.character && isTint(row.tint) ? { character: { name: row.character, tint: row.tint } } : {}),
  }));
  return [{ path: FILE, content: `${JSON.stringify(out, null, 2)}\n` }];
}

const ROW_KEYS = ['person', 'photo', 'names'];

/** Reads exactly the files named in `FILES`; called inside Pensieve's one restore transaction. */
export function restoreFaces(db: DB, files: readonly ExportFile[], people: RestorePeople, _text: TextNormalization): void {
  const content = fileText(files, FILE);
  if (content === undefined) return;
  const seen = new Set<string>();
  const rows = jsonRows(content, FILE).map((row, index) => {
    const where = `${FILE} row ${index}`;
    const extra = Object.keys(row).filter((key) => !ROW_KEYS.includes(key));
    if (!ROW_KEYS.every((key) => key in row) || extra.some((key) => key !== 'picture' && key !== 'character') || extra.length > 1) {
      throw new Error(`${where} is malformed`);
    }
    const userId = people.byUsername(row.person) ?? people.byName(row.person) ?? undefined;
    // A member a parent later made a guest keeps her row (the live table does), so it restores whatever her role is now.
    if (!userId) throw new Error(`${where} names no one in the family`);
    if (seen.has(userId)) throw new Error(`${where} repeats a person`);
    seen.add(userId);
    const photo = row.photo === null ? null : uuid(row.photo);
    if (row.photo !== null && photo !== row.photo) throw new Error(`${where} names no face in the photo library`);
    let names: string[];
    try {
      names = cleanNames(row.names);
    } catch {
      throw new Error(`${where} has a name a parent could not have listed`);
    }
    if (JSON.stringify(names) !== JSON.stringify(row.names)) throw new Error(`${where} has a name a parent could not have listed`);
    let mediaId: string | null = null;
    let assetId: string | null = null;
    let character: string | null = null;
    let tint: Tint | null = null;
    if ('picture' in row) {
      const picture = row.picture as Record<string, unknown> | null;
      if (!picture || typeof picture !== 'object' || !exactKeys(picture, ['media', 'asset'])
        || typeof picture.media !== 'string' || !/^[0-9a-f]{64}$/.test(picture.media)) throw new Error(`${where} names no kept picture`);
      mediaId = picture.media;
      if (picture.asset !== null) {
        assetId = uuid(picture.asset);
        if (!assetId || assetId !== picture.asset) throw new Error(`${where} names no photo in the photo library`);
      }
    }
    if ('character' in row) {
      const worn = row.character as Record<string, unknown> | null;
      if (!worn || typeof worn !== 'object' || !exactKeys(worn, ['name', 'tint'])
        || typeof worn.name !== 'string' || !characterOf(worn.name) || !isTint(worn.tint)) throw new Error(`${where} names no character the Burrow has`);
      character = worn.name;
      tint = worn.tint;
    }
    if (photo !== null && (mediaId || character)) throw new Error(`${where} wears two faces`);
    if (photo === null && !mediaId && !character && names.length === 0) throw new Error(`${where} says nothing`);
    return { userId, photo, mediaId, assetId, character, tint, names };
  });
  for (const row of rows) {
    db.query('INSERT INTO pensieve_faces (user_id, person_id, media_id, asset_id, character, tint, names) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.userId, row.photo, row.mediaId, row.assetId, row.character, row.tint, JSON.stringify(row.names));
  }
}
