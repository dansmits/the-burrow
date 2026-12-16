/**
 * The Faces page's calls (run ISA wall-kit F1, ISC-11,
 * ISC-12): lane C's file. Each change answers with the whole page, so a change
 * is never followed by a second read that could land out of order. The shape
 * restates `FacesPage` in server/modules/pensieve/faces.ts; test/wall-faces.test.ts
 * holds the two the same.
 */
import { call } from '../../api.ts';

export type FaceWay = 'library' | 'photo' | 'upload' | 'character' | 'letter';
export type Tint = 'sky' | 'cream' | 'gold' | 'paper';
export type CharacterGroup = 'Animals' | 'Fantasy' | 'Things';

export type FacesPage = {
  library_connected: boolean;
  people: {
    id: string;
    name: string;
    names: string[];
    first_name_only: boolean;
    way: FaceWay;
    photo: string | null;
    asset: string | null;
    character: string | null;
    tint: Tint | null;
    face: string | null;
  }[];
  library: { id: string; name: string; face: string }[];
  characters: { key: string; label: string; group: CharacterGroup; src: string }[];
  tints: Tint[];
};

/** One of the five ways, as `PUT /faces/:id/face` takes it; null is the letter. */
export type FaceChoice =
  | null
  | { kind: 'library'; personId: string }
  | { kind: 'picture'; media: string; asset: string | null }
  | { kind: 'character'; character: string; tint: Tint };

const BASE = '/api/m/pensieve/faces';

export const facesApi = {
  page: () => call<FacesPage>(BASE),
  /** A face the photo library knows, or null for the letter. */
  choose: (userId: string, personId: string | null) =>
    call<FacesPage>(`${BASE}/${encodeURIComponent(userId)}/photo`, { method: 'PUT', body: JSON.stringify({ personId }) }),
  /** Any of the five ways: the library face, a kept picture, a character, or null for the letter. */
  wear: (userId: string, face: FaceChoice) =>
    call<FacesPage>(`${BASE}/${encodeURIComponent(userId)}/face`, { method: 'PUT', body: JSON.stringify({ face }) }),
  /** The names a title may call this person; none goes back to their first name. */
  names: (userId: string, names: string[]) =>
    call<FacesPage>(`${BASE}/${encodeURIComponent(userId)}/names`, { method: 'PUT', body: JSON.stringify({ names }) }),
};

/** A typed line of names, as the page sends it: split on commas, each trimmed, blanks dropped. */
export function namesFromLine(line: string): string[] {
  return line.split(',').map((name) => name.trim().replace(/\s+/g, ' ')).filter(Boolean);
}

/** A person's names as the page's one line shows them. */
export function lineFromNames(names: readonly string[]): string {
  return names.join(', ');
}
