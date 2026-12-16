/**
 * The parents' wall settings, the faces: each person's photo and the names a title may call them (run ISA wall-kit, ISC-11, ISC-12):
 * lane C's file, one section of /settings (Settings.tsx). A parent
 * signed in on a phone sets it here; nothing in it is reachable from the wall.
 *
 * The approved mockup (beats-9-parents.html, screens 7 and 8): the family in a
 * card, each in a gold ring with "Photo" or "Letter" in words and a Choose or
 * Change button; Choose opens the faces the photo library already knows, one
 * tap picks one, and "Use the letter" goes back. One line under each person,
 * added on 2026-11-22, holds the names a title may call them
 * (their first name, which always counts, and nicknames), typed and saved on
 * that line.
 *
 * Five ways (feat/faces-five-ways, approved mockup var/mockup-faces.html):
 * each row says in words which way the person wears their face, and the
 * person's page offers all five as tiles: the library face (screen 8, which
 * now follows Immich), any photo in the library, an upload, a character on a
 * tint, or the letter. A photo or an upload is fitted in the ring
 * (FaceCrop.tsx) and kept by the Burrow as a 512 px JPEG.
 *
 * This is a phone page, outside the wall's files, so it draws the faces
 * themselves, from the family's own signed-in routes.
 */
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type PensieveItem } from '../../api.ts';
import { createAnswerOrder } from '../../answer-order.ts';
import type { WallSettingsSectionProps } from './sections.tsx';
import { FaceCrop } from './FaceCrop.tsx';
import { facesApi, lineFromNames, namesFromLine, type FaceChoice, type FacesPage, type FaceWay, type Tint } from './faces-api.ts';
import './faces.css';

export const READY: boolean = true;

type Person = FacesPage['people'][number];

function letterOf(name: string): string {
  return (Array.from(name.trim())[0] ?? '').toLocaleUpperCase('en-US');
}

/** A person in a gold ring: their face, a character on its tint, or their letter. */
function Ring({ face, name, tint = null, big = false }: { face: string | null; name: string; tint?: Tint | null; big?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [face]);
  return (
    <span className="wsf-ring" data-big={big ? 'true' : undefined}>
      {face && !broken
        ? <img src={face} alt="" data-tint={tint ?? undefined} onError={() => setBroken(true)} />
        : <b aria-hidden="true">{letterOf(name)}</b>}
    </span>
  );
}

function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button type="button" className="wsf-back" aria-label={label} onClick={onBack}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
  );
}

function message(error: unknown): string {
  return error instanceof ApiError || error instanceof Error ? error.message : 'That did not save. Try again.';
}

/** One person's line of names: typed, then saved on its own button. */
export function NamesLine({ person, busy, onSave }: { person: Person; busy: boolean; onSave: (line: string) => Promise<string | null> }) {
  const saved = lineFromNames(person.names);
  const [draft, setDraft] = useState(saved);
  const [problem, setProblem] = useState<string | null>(null);
  const prevSaved = useRef(saved);
  const editedWhileSaving = useRef(false);
  const savingRef = useRef(false);
  useEffect(() => {
    const prev = prevSaved.current;
    prevSaved.current = saved;
    setDraft((current) => {
      if (editedWhileSaving.current) return current;
      const trimmed = current.trim();
      return trimmed !== prev ? current : saved;
    });
  }, [saved]);
  const changed = draft.trim() !== saved;
  const inputId = `wsf-names-${person.id}`;
  return (
    <form
      className="wsf-names"
      onSubmit={(event) => {
        event.preventDefault();
        const line = draft;
        savingRef.current = true;
        editedWhileSaving.current = false;
        void onSave(line).then((refused) => {
          savingRef.current = false;
          setProblem(refused);
        });
      }}
    >
      <label htmlFor={inputId}>Goes by</label>
      <input
        id={inputId}
        type="text"
        value={draft}
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        aria-describedby={`${inputId}-help`}
        onChange={(event) => {
          if (savingRef.current) editedWhileSaving.current = true;
          const value = event.currentTarget.value;
          setDraft(value);
          setProblem(null);
        }}
      />
      <button type="submit" className="wsf-btn" disabled={busy || !changed}>Save</button>
      <p id={`${inputId}-help`} className={problem ? 'wsf-names-problem' : 'wsf-names-help'} role={problem ? 'alert' : undefined}>
        {problem ?? (person.first_name_only ? 'Their first name. Add nicknames with commas.' : 'Their first name always counts. Add nicknames after it, with commas.')}
      </p>
    </form>
  );
}

/** The words a row says for each way, beside the person's name. */
export function wayWords(person: Pick<Person, 'way' | 'character'>, page: Pick<FacesPage, 'characters'>): string {
  switch (person.way) {
    case 'library': return 'Library face · follows Immich';
    case 'photo': return 'Photo from Immich';
    case 'upload': return 'Uploaded picture';
    case 'character': {
      const label = page.characters.find((entry) => entry.key === person.character)?.label;
      return label ? `Character · ${label.toLocaleLowerCase('en-US')}` : 'Character';
    }
    case 'letter': return 'Letter';
  }
}

/** The five tiles, in the mockup's order: the library face, a photo, an upload, a character, the letter. */
const WAYS: { way: Exclude<FaceWay, 'letter'> | 'letter'; label: string; icon: string }[] = [
  { way: 'library', label: 'Library face', icon: 'M8 9a4 4 0 108 0 4 4 0 10-8 0M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6' },
  { way: 'photo', label: 'Photo', icon: 'M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM7 10a2 2 0 104 0 2 2 0 10-4 0M21 16l-5-5-8 8' },
  { way: 'upload', label: 'Upload', icon: 'M12 16V4M7 9l5-5 5 5M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3' },
  { way: 'character', label: 'Character', icon: 'M3 12a9 9 0 1018 0 9 9 0 10-18 0M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2M9 10h.01M15 10h.01' },
  { way: 'letter', label: 'Letter', icon: 'M6 20L12 4l6 16M8.5 14h7' },
];

/** What the tiles open: one panel at a time. The letter has none: its tile chooses it. */
type Panel = 'library' | 'photo' | 'upload' | 'character';

const PHOTO_PAGE = 24;

/** The photos of one person the library knows, newest first, a page at a time. */
function PhotoPanel({ person, page, busy, onFit }: {
  person: Person;
  page: FacesPage;
  busy: boolean;
  onFit: (src: string, asset: string) => void;
}) {
  const mine = page.library.find((face) => face.name === person.name) ?? page.library[0] ?? null;
  const [whose, setWhose] = useState<string | null>(mine?.id ?? null);
  const [items, setItems] = useState<PensieveItem[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [shown, setShown] = useState(PHOTO_PAGE);
  useEffect(() => {
    if (!whose) return;
    const ask = new AbortController();
    setItems(null);
    setOffline(false);
    setShown(PHOTO_PAGE);
    api.pensievePerson(whose, ask.signal).then(
      (answer) => { setItems(answer.items.filter((item) => item.kind === 'image')); setOffline(answer.status !== 'ok'); },
      () => { if (!ask.signal.aborted) { setItems([]); setOffline(true); } },
    );
    return () => ask.abort();
  }, [whose]);

  if (page.library.length === 0) {
    return (
      <div className="wsf-card">
        <p className="wsf-note">{page.library_connected ? 'The photo library knows no faces by name yet, so there is no one to look through.' : 'The photo library is not connected, so it has no photos to choose from.'}</p>
      </div>
    );
  }
  return (
    <div className="wsf-card">
      <p className="wsf-label">Photos of</p>
      <div className="wsf-chips">
        {[...(mine ? [mine] : []), ...page.library.filter((face) => face.id !== mine?.id)].map((face) => (
          <button key={face.id} type="button" aria-pressed={face.id === whose} onClick={() => setWhose(face.id)}>
            <Ring face={face.face} name={face.name} />{face.name}
          </button>
        ))}
      </div>
      {items === null ? (
        <p className="wsf-note" role="status">Opening their photos…</p>
      ) : items.length === 0 ? (
        <p className="wsf-note">{offline ? 'The photo library did not answer. Try again in a moment.' : 'No photos of them yet.'}</p>
      ) : (
        <>
          <div className="wsf-photos">
            {items.slice(0, shown).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={`A photo from ${item.year}`}
                aria-pressed={item.id === person.asset}
                disabled={busy}
                data-face-photo={item.id}
                onClick={() => onFit(item.preview, item.id)}
              >
                <img src={item.thumb} alt="" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
          {items.length > shown ? <button type="button" className="wsf-btn wsf-wide" onClick={() => setShown((count) => count + PHOTO_PAGE)}>Show more</button> : null}
        </>
      )}
    </div>
  );
}

/** A picture from this phone: one big target, then the fit. */
function UploadPanel({ person, busy, onFit }: { person: Person; busy: boolean; onFit: (src: string) => void }) {
  const inputId = `wsf-upload-${person.id}`;
  return (
    <div className="wsf-card">
      {person.way === 'upload' ? (
        <>
          <p className="wsf-label">Now</p>
          <div className="wsf-preview"><Ring face={person.face} name={person.name} big /><div><b>{person.name}</b><span>an uploaded picture</span></div></div>
        </>
      ) : null}
      <label htmlFor={inputId} className="wsf-drop" aria-disabled={busy || undefined}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" /></svg>
        {person.way === 'upload' ? 'Choose a new picture' : 'Choose a picture'}
        <small>Take one, or pick from this device</small>
        <input
          id={inputId}
          className="wsf-file"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          disabled={busy}
          onChange={(event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            input.value = '';
            if (file) onFit(URL.createObjectURL(file));
          }}
        />
      </label>
    </div>
  );
}

/** The characters, in their kinds, and the tint they stand on. */
function CharacterPanel({ person, page, busy, onWear }: {
  person: Person;
  page: FacesPage;
  busy: boolean;
  onWear: (choice: FaceChoice) => void;
}) {
  const [tint, setTint] = useState<Tint>(person.tint ?? page.tints[0] ?? 'sky');
  useEffect(() => { if (person.tint) setTint(person.tint); }, [person.tint]);
  const groups = [...new Set(page.characters.map((entry) => entry.group))];
  return (
    <div className="wsf-card">
      <p className="wsf-label">Characters</p>
      {groups.map((group) => (
        <div key={group}>
          <p className="wsf-cat">{group}</p>
          <div className="wsf-chars">
            {page.characters.filter((entry) => entry.group === group).map((entry) => {
              const on = person.way === 'character' && person.character === entry.key;
              return (
                <button
                  key={entry.key}
                  type="button"
                  aria-label={entry.label}
                  aria-pressed={on}
                  disabled={busy}
                  data-tint={tint}
                  data-face-character={entry.key}
                  onClick={() => { if (!on) onWear({ kind: 'character', character: entry.key, tint }); }}
                >
                  <img src={entry.src} alt="" draggable={false} />
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <p className="wsf-cat">Tint</p>
      <div className="wsf-tints">
        {page.tints.map((each) => (
          <button
            key={each}
            type="button"
            aria-label={`${each} tint`}
            aria-pressed={each === tint}
            disabled={busy}
            data-tint={each}
            onClick={() => {
              setTint(each);
              if (person.way === 'character' && person.character && each !== person.tint) onWear({ kind: 'character', character: person.character, tint: each });
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** One person's face: the preview, the five ways, and the open way's panel. */
export function Chooser({ person, page, busy, problem, onWear, onPicture, onBack }: {
  person: Person;
  page: FacesPage;
  busy: boolean;
  problem: string | null;
  onWear: (choice: FaceChoice) => void;
  /** A fitted picture to keep: `asset` is the library photo it was cut from, or null for an upload. */
  onPicture: (jpeg: Blob, asset: string | null) => Promise<boolean>;
  onBack: () => void;
}) {
  const [panel, setPanel] = useState<Panel>(person.way === 'letter' ? (page.library_connected ? 'library' : 'character') : person.way);
  const [fitting, setFitting] = useState<{ src: string; asset: string | null } | null>(null);
  useEffect(() => () => { if (fitting?.src.startsWith('blob:')) URL.revokeObjectURL(fitting.src); }, [fitting]);

  if (fitting) {
    return (
      <FaceCrop
        src={fitting.src}
        name={person.name}
        busy={busy}
        problem={problem}
        onBack={() => setFitting(null)}
        onUse={(jpeg) => { void onPicture(jpeg, fitting.asset).then((kept) => { if (kept) setFitting(null); }); }}
      />
    );
  }

  return (
    <section className="wsf" aria-label={`${person.name}'s face`}>
      <div className="wsf-bar">
        <BackButton label="Back to Faces" onBack={onBack} />
        <div className="wsf-title"><h1>{person.name}'s face</h1><p>on the wall and phones</p></div>
      </div>
      <div className="wsf-card">
        <p className="wsf-label">On the wall</p>
        <div className="wsf-preview">
          <Ring face={person.face} name={person.name} tint={person.tint} big />
          <div><span>like this:</span><time>4:30 PM</time><b>{person.name}'s practice</b></div>
        </div>
      </div>
      <div className="wsf-card">
        <p className="wsf-label">Show</p>
        <div className="wsf-ways">
          {WAYS.map(({ way, label, icon }) => {
            const worn = way === person.way;
            const open = way !== 'letter' && way === panel;
            return (
              <button
                key={way}
                type="button"
                aria-pressed={way === 'letter' ? person.way === 'letter' : open}
                disabled={busy || (way === 'letter' && person.way === 'letter')}
                data-face-way={way}
                onClick={() => { if (way === 'letter') onWear(null); else setPanel(way); }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={icon} /></svg>
                <span>{label}{worn ? <small>chosen</small> : null}</span>
              </button>
            );
          })}
        </div>
        {problem ? <p className="wsf-names-problem" role="alert">{problem}</p> : null}
      </div>
      {panel === 'library' ? (
        <div className="wsf-card">
          <p className="wsf-label">Faces Immich knows <em>{page.library.length === 1 ? '1 person' : `${page.library.length} people`}</em></p>
          {page.library.length === 0 ? (
            <p className="wsf-note">{page.library_connected ? 'The photo library knows no faces by name yet.' : 'The photo library is not connected, so it has no faces to choose from.'}</p>
          ) : (
            <div className="wsf-library">
              {page.library.map((face) => {
                const on = face.id === person.photo;
                return (
                  <button key={face.id} type="button" aria-pressed={on} disabled={busy} data-face-choice={face.id} onClick={() => { if (!on) onWear({ kind: 'library', personId: face.id }); }}>
                    <Ring face={face.face} name={face.name} />
                    <b>{face.name}</b>
                    {on ? <span className="wsf-chosen">chosen</span> : null}
                  </button>
                );
              })}
            </div>
          )}
          <p className="wsf-follow">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 00-14.6-4.5M4 4v3h3M4 13a8 8 0 0014.6 4.5M20 20v-3h-3" /></svg>
            Follows Immich: change {person.name}'s face there and the wall shows the new one within the hour.
          </p>
        </div>
      ) : panel === 'photo' ? (
        <PhotoPanel person={person} page={page} busy={busy} onFit={(src, asset) => setFitting({ src, asset })} />
      ) : panel === 'upload' ? (
        <UploadPanel person={person} busy={busy} onFit={(src) => setFitting({ src, asset: null })} />
      ) : (
        <CharacterPanel person={person} page={page} busy={busy} onWear={onWear} />
      )}
      <p className="wsf-foot">Faces show only on the wall at home and to the family signed in. Pictures you keep here go into the Burrow's backup.</p>
    </section>
  );
}

export function FacesSection({ go }: WallSettingsSectionProps) {
  const [page, setPage] = useState<FacesPage | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickProblem, setPickProblem] = useState<string | null>(null);
  const order = useRef(createAnswerOrder()).current;
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  /** Every answer, read or write, lands through one order: an older answer never replaces a newer one. */
  const land = async (send: () => Promise<FacesPage>): Promise<string | null> => {
    const asked = order.ask();
    setBusy(true);
    try {
      const answer = await send();
      if (mounted.current && order.show(asked)) { setPage(answer); setFailed(null); }
      return null;
    } catch (error) {
      return message(error);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  useEffect(() => {
    void land(() => facesApi.page()).then((problem) => { if (problem && mounted.current) setFailed(problem); });
    // Read once, when the page opens; every change answers with the page itself.
  }, []);

  const person = page && choosing ? page.people.find((entry) => entry.id === choosing) ?? null : null;
  if (page && person) {
    return (
      <Chooser
        person={person}
        page={page}
        busy={busy}
        problem={pickProblem}
        onBack={() => { setChoosing(null); setPickProblem(null); }}
        onWear={(choice) => {
          const userId = person.id;
          setPickProblem(null);
          void land(() => facesApi.wear(userId, choice)).then((problem) => { if (mounted.current) setPickProblem(problem); });
        }}
        onPicture={async (jpeg, asset) => {
          const userId = person.id;
          setPickProblem(null);
          const problem = await land(async () => {
            const kept = await api.uploadMedia(new File([jpeg], 'face.jpg', { type: 'image/jpeg' }));
            return facesApi.wear(userId, { kind: 'picture', media: kept.id, asset });
          });
          if (mounted.current) setPickProblem(problem);
          return problem === null;
        }}
      />
    );
  }

  return (
    <section className="wsf" aria-label="Faces">
      <div className="wsf-bar">
        <BackButton label="Back to Settings" onBack={() => go('/settings')} />
        <div className="wsf-title"><h1>Faces</h1><p>on every event and list</p></div>
      </div>
      {!page ? (
        <p className="wsf-status" role="status">{failed ?? 'Opening the faces…'}</p>
      ) : (
        <div className="wsf-card">
          {page.people.map((entry) => (
            <div key={entry.id} className="wsf-person" data-face-person={entry.id}>
              <button type="button" className="wsf-row" disabled={busy} onClick={() => { setChoosing(entry.id); setPickProblem(null); }}>
                <Ring face={entry.face} name={entry.name} tint={entry.tint} />
                <span className="wsf-who"><b>{entry.name}</b><span>{wayWords(entry, page)}</span></span>
                <span className="wsf-btn">{entry.way === 'letter' ? 'Choose' : 'Change'}</span>
              </button>
              <NamesLine person={entry} busy={busy} onSave={(line) => land(() => facesApi.names(entry.id, namesFromLine(line)))} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
