/**
 * The parents' Faces page (run ISA wall-kit F1, ISC-11,
 * ISC-12; approved mockup beats-9-parents.html, screens 7 and 8, plus one line
 * of names under each person on Alex's call of 2026-11-22): the family with a
 * face or a letter each, the library chooser, and the names line. Mounted in
 * the hook harness against a stubbed `facesApi`. Every name and id is made up.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Chooser, FacesSection, NamesLine, READY as SECTION, wayWords } from '../client/src/screens/settings/FacesSection.tsx';
import { placement } from '../client/src/screens/settings/FaceCrop.tsx';
import { facesApi, lineFromNames, namesFromLine, type FaceChoice, type FacesPage } from '../client/src/screens/settings/faces-api.ts';
import { SETTINGS_SECTIONS, settingsPage } from '../client/src/screens/settings/sections.tsx';
import type { FacesPage as ServerFacesPage } from '../server/modules/pensieve/faces.ts';
import { element, mounted } from './fixtures/prayer-session-harness.ts';
import { installTinyDom } from './fixtures/tiny-dom.ts';

const ROOT = join(import.meta.dir, '..');
const source = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('the section is on, for a parent only', () => {
  test('the hub lists Faces and its address is a page for a parent alone', () => {
    expect(SECTION).toBe(true);
    expect(SETTINGS_SECTIONS.find((section) => section.id === 'photos')?.ready).toBe(true);
    expect(settingsPage('/settings', 'admin')).toBe('hub');
    expect(settingsPage('/settings/photos', 'admin')).toBe('photos');
    for (const role of ['member', 'guest'] as const) expect(settingsPage('/settings/photos', role)).toBeNull();
  });
});


type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const SAME: true = true satisfies Exact<FacesPage, ServerFacesPage>;

const PAGE: FacesPage = {
  library_connected: true,
  people: [
    { id: 'u-hal', name: 'Hal', names: ['Hal'], first_name_only: true, way: 'library', photo: '11111111-1111-4111-8111-111111111111', asset: null, character: null, tint: null, face: '/api/m/pensieve/person/11111111-1111-4111-8111-111111111111/face' },
    { id: 'u-cora', name: 'Cora', names: ['Cora', 'Corky'], first_name_only: false, way: 'letter', photo: null, asset: null, character: null, tint: null, face: null },
  ],
  library: [
    { id: '11111111-1111-4111-8111-111111111111', name: 'Hal', face: '/api/m/pensieve/person/11111111-1111-4111-8111-111111111111/face' },
    { id: '22222222-2222-4222-8222-222222222222', name: 'Cora', face: '/api/m/pensieve/person/22222222-2222-4222-8222-222222222222/face' },
  ],
  characters: [
    { key: 'fox', label: 'Fox', group: 'Animals', src: '/faces/fox.svg' },
    { key: 'robot', label: 'Robot', group: 'Fantasy', src: '/faces/robot.svg' },
  ],
  tints: ['sky', 'cream', 'gold', 'paper'],
};

/** What the page shows after a choice: the server's answer, as the harness plays it. */
function worn(page: FacesPage, userId: string, face: FaceChoice): FacesPage {
  return {
    ...page,
    people: page.people.map((p) => p.id !== userId ? p : face === null
      ? { ...p, way: 'letter', photo: null, asset: null, character: null, tint: null, face: null }
      : face.kind === 'library'
        ? { ...p, way: 'library', photo: face.personId, asset: null, character: null, tint: null, face: `/f/${face.personId}` }
        : face.kind === 'character'
          ? { ...p, way: 'character', photo: null, asset: null, character: face.character, tint: face.tint, face: `/faces/${face.character}.svg` }
          : { ...p, way: face.asset ? 'photo' : 'upload', photo: null, asset: face.asset, character: null, tint: null, face: `/p/${face.media}` }),
  };
}

function harness(answers: { page?: () => Promise<FacesPage> } = {}) {
  const sent: string[] = [];
  const real = { ...facesApi };
  facesApi.page = answers.page ?? (async () => { sent.push('page'); return PAGE; });
  facesApi.wear = async (userId, face) => { sent.push(`wear ${userId} ${JSON.stringify(face)}`); return worn(PAGE, userId, face); };
  facesApi.names = async (userId, names) => { sent.push(`names ${userId} ${names.join('|')}`); return { ...PAGE, people: PAGE.people.map((p) => p.id === userId ? { ...p, names, first_name_only: names.length === 0 } : p) }; };
  const went: string[] = [];
  const ui = mounted(() => FacesSection({ me: { id: 'u-hal', role: 'admin' } as never, go: (href) => { went.push(href); } }));
  return { sent, went, ui, restore: () => Object.assign(facesApi, real) };
}

describe('the parents\' Faces page (ISC-11, ISC-12)', () => {
  test('its answer is the server\'s page, typed the same on both sides', () => {
    expect(SAME).toBe(true);
  });

  test('the family, each with their face or letter, the way in words, Change or Choose, and their names on one line', async () => {
    const h = harness();
    try {
      expect(renderToStaticMarkup(h.ui.render())).toContain('Opening the faces');
      h.ui.render();
      await h.ui.flush();
      const html = renderToStaticMarkup(h.ui.render());
      expect(h.sent).toEqual(['page']);
      expect(html).toContain('<h1>Faces</h1>');
      expect(html).toMatch(/data-face-person="u-hal">.*<img src="\/api\/m\/pensieve\/person\/1{8}-[^"]+\/face" alt=""\/>.*<b>Hal<\/b><span>Library face · follows Immich<\/span>.*Change/s);
      expect(html).toMatch(/data-face-person="u-cora">.*<b aria-hidden="true">C<\/b>.*<b>Cora<\/b><span>Letter<\/span>.*Choose/s);
      expect(html).toContain('value="Cora, Corky"');
      expect(html.match(/<label for="wsf-names-[^"]+">Goes by<\/label>/g)).toHaveLength(2);
      expect(html).toContain('Their first name. Add nicknames with commas.');
      // The back button goes to the hub.
      element(h.ui.render(), (c) => c.props?.label === 'Back to Settings')!.props.onBack();
      expect(h.went).toEqual(['/settings']);
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('a line of names is saved as its names, split on commas', async () => {
    expect(namesFromLine(' Cora ,  Corky,, Cora  Bee ')).toEqual(['Cora', 'Corky', 'Cora Bee']);
    expect(lineFromNames(['Cora', 'Corky'])).toBe('Cora, Corky');
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      const line = element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      expect(await line.props.onSave('Cora, Corky, Bean')).toBeNull();
      expect(h.sent).toEqual(['page', 'names u-cora Cora|Corky|Bean']);
      const again = element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      expect(again.props.person.names).toEqual(['Cora', 'Corky', 'Bean']);
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('a refused line says why, in the server\'s words', async () => {
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      facesApi.names = async () => { throw new Error('"Mom" is everyone\'s mom, so it never picks out one person.'); };
      const line = element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      expect(await line.props.onSave('Mom')).toContain('never picks out one person');
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('Choose opens the five ways: a library face is one tap, a character is one tap on its tint, and the Letter tile goes back', async () => {
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      const cora = element(h.ui.render(), (c) => c.props?.['data-face-person'] === 'u-cora')!;
      const row = element(cora, (c) => c.props?.className === 'wsf-row')!;
      expect(renderToStaticMarkup(row)).toContain('Choose');
      row.props.onClick();
      const chooser = element(h.ui.render(), (c) => c.type === Chooser)!;
      expect(chooser.props.person.id).toBe('u-cora');
      const html = renderToStaticMarkup(chooser);
      expect(html).toContain("<h1>Cora&#x27;s face</h1>");
      for (const label of ['Library face', 'Photo', 'Upload', 'Character', 'Letter']) expect(html).toContain(`<span>${label}`);
      expect(html).toMatch(/aria-pressed="true" disabled=""[^>]*data-face-way="letter"/); // the letter is what she shows now
      expect(html).toContain('2 people');
      expect(html).toContain('Follows Immich');
      chooser.props.onWear({ kind: 'library', personId: '22222222-2222-4222-8222-222222222222' });
      await Bun.sleep(0);
      expect(h.sent).toEqual(['page', 'wear u-cora {"kind":"library","personId":"22222222-2222-4222-8222-222222222222"}']);
      const picked = renderToStaticMarkup(element(h.ui.render(), (c) => c.type === Chooser)!);
      expect(picked).toMatch(/aria-pressed="true"[^>]*data-face-choice="22222222-[^"]+"[^>]*>.*<span class="wsf-chosen">chosen<\/span>/s);
      expect(picked).toMatch(/data-face-way="library"><svg[^>]*>.*?<\/svg><span>Library face<small>chosen<\/small>/s);
      element(h.ui.render(), (c) => c.type === Chooser)!.props.onWear({ kind: 'character', character: 'fox', tint: 'gold' });
      await Bun.sleep(0);
      const fox = element(h.ui.render(), (c) => c.type === Chooser)!;
      expect(fox.props.person).toMatchObject({ way: 'character', character: 'fox', tint: 'gold' });
      expect(renderToStaticMarkup(fox)).toContain('<img src="/faces/fox.svg" alt="" data-tint="gold"/>');
      element(h.ui.render(), (c) => c.type === Chooser)!.props.onWear(null);
      await Bun.sleep(0);
      expect(h.sent.at(-1)).toBe('wear u-cora null');
      element(h.ui.render(), (c) => c.type === Chooser)!.props.onBack();
      expect(element(h.ui.render(), (c) => c.type === Chooser)).toBeNull();
      expect(renderToStaticMarkup(element(h.ui.render(), (c) => c.props?.['data-face-person'] === 'u-cora')!)).toContain('<span>Letter</span>');
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('each way says itself in words on the list', () => {
    const base = PAGE.people[1]!;
    expect(wayWords({ ...base, way: 'library' }, PAGE)).toBe('Library face · follows Immich');
    expect(wayWords({ ...base, way: 'photo' }, PAGE)).toBe('Photo from Immich');
    expect(wayWords({ ...base, way: 'upload' }, PAGE)).toBe('Uploaded picture');
    expect(wayWords({ ...base, way: 'character', character: 'fox' }, PAGE)).toBe('Character · fox');
    expect(wayWords({ ...base, way: 'letter' }, PAGE)).toBe('Letter');
  });

  test('the fit keeps the picture covering the square, and the JPEG is what was shown', () => {
    // A wide photo at zoom 1: its height fills the square, its width overhangs both sides equally.
    expect(placement({ w: 2000, h: 1000 }, { zoom: 1, x: 0, y: 0 })).toEqual({ w: 2, h: 1, left: -0.5, top: 0, x: 0, y: 0 });
    // Moved too far, it stops where its edge meets the square's.
    expect(placement({ w: 2000, h: 1000 }, { zoom: 1, x: 3, y: 1 })).toMatchObject({ left: 0, top: 0, x: 0.5, y: 0 });
    // Zoomed in, it may move by what now overhangs.
    expect(placement({ w: 1000, h: 1000 }, { zoom: 2, x: -0.25, y: 0.75 })).toEqual({ w: 2, h: 2, left: -0.75, top: 0, x: -0.25, y: 0.5 });
  });

  test('an older answer never replaces a newer one', async () => {
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      const names = (page: FacesPage) => page.people.find((p) => p.id === 'u-cora')!.names;
      const withNames = (list: string[]): FacesPage => ({ ...PAGE, people: PAGE.people.map((p) => p.id === 'u-cora' ? { ...p, names: list } : p) });
      // The first save is held; the second is asked after it and answers first.
      let release: (page: FacesPage) => void = () => {};
      facesApi.names = (_id, list) => list[1] === 'Slow'
        ? new Promise<FacesPage>((resolve) => { release = resolve; })
        : Promise.resolve(withNames(list));
      const line = () => element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      const slow = line().props.onSave('Cora, Slow');
      await line().props.onSave('Cora, Fast');
      expect(line().props.person.names).toEqual(['Cora', 'Fast']);
      release(withNames(['Cora', 'Slow']));
      await slow;
      expect(line().props.person.names).toEqual(['Cora', 'Fast']);
      expect(names(PAGE)).toEqual(['Cora', 'Corky']);
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('avatar image failure falls back to the letter, and an actively edited nickname draft is not overwritten when a previous save resolves', async () => {
    const dom = installTinyDom();
    const real = { ...facesApi };
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const root = createRoot(dom.container as unknown as HTMLElement);
      let resolveSlow: ((p: FacesPage) => void) | null = null;
      facesApi.page = async () => PAGE;
      facesApi.names = (_userId, list) => new Promise<FacesPage>((resolve) => {
        resolveSlow = () => resolve({
          ...PAGE,
          people: PAGE.people.map((p) => (p.id === 'u-cora' ? { ...p, names: list, first_name_only: false } : p)),
        });
      });

      await act(async () => { root.render(createElement(FacesSection, { me: { id: 'u-hal', role: 'admin' } as never, go: () => {} })); });
      await act(async () => { await Promise.resolve(); });

      // Hal's avatar image falls back to initial 'H' on error.
      const halCard = dom.container.querySelector('[data-face-person="u-hal"]')!;
      const img = halCard.querySelector('img')!;
      expect(img).not.toBeNull();
      const err = img.listeners.find((l) => l.type === 'error');
      expect(err).toBeDefined();
      await act(async () => { (err!.fn as (e: unknown) => void)({ type: 'error', target: img }); });
      expect(halCard.querySelector('img')).toBeNull();
      expect(halCard.querySelector('b')?.textContent).toBe('H');

      // User submits 'Cora, Corky, Bean', then keeps typing ', Bee' while save is in flight.
      const reactProps = <T,>(el: unknown) => Object.entries(el as object).find(([key]) => key.startsWith('__reactProps$'))![1] as T;
      const coraCard = dom.container.querySelector('[data-face-person="u-cora"]')!;
      const input = coraCard.querySelector('[id="wsf-names-u-cora"]') as unknown as {
        value: string; attributes: Map<string, string>;
      };
      const form = coraCard.querySelector('form')!;
      const setInput = (text: string) => {
        input.value = text;
        reactProps<{ onChange: (e: unknown) => void }>(input).onChange({ target: input, currentTarget: { value: text } });
      };
      await act(async () => { setInput('Cora, Corky, Bean'); });
      await act(async () => {
        reactProps<{ onSubmit: (e: unknown) => void }>(form).onSubmit({ preventDefault: () => {}, target: form, currentTarget: form });
      });
      await act(async () => { setInput('Cora, Corky, Bean, Bee'); });

      // Previous save resolves with ['Cora', 'Corky', 'Bean']: the active draft ', Bee' stays intact.
      await act(async () => { resolveSlow!(PAGE); await Promise.resolve(); });
      expect(input.attributes.get('value') ?? reactProps<{ value: string }>(input).value).toBe('Cora, Corky, Bean, Bee');

      await act(async () => { root.unmount(); });
    } finally {
      Object.assign(facesApi, real);
      dom.restore();
    }
  });

  test('the page\'s files hold no colour literal and no text under 20 px', () => {
    const css = source('client/src/screens/settings/faces.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\b(white|black)\b(?!-)/i);
    expect([...css.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 20)).toEqual([]);
    expect([...css.matchAll(/min-(?:height|width):\s*(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 64)).toEqual([]);
  });

  test('on a phone the "Goes by" label takes its own line, so the names input has the row (fix round, digest section 3)', () => {
    // Measured in Chrome before this rule: the input was 28 px wide at 320 px and 54 px at 390 px; after it, 168 and 166
    // (evidence/beats-pixels/fix-d/before-faces-css and after). This pins the rule that gives it the room.
    const css = source('client/src/screens/settings/faces.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
    const phone = css.match(/@media \(max-width: 480px\) \{(.*?\}) \}/)?.[1] ?? '';
    expect(phone).toContain('.wsf-names { grid-template-columns: minmax(0, 1fr) auto; }');
    expect(phone).toContain('.wsf-names label { grid-column: 1 / -1; }');
    expect(css).toMatch(/@media \(max-width: 360px\) \{ \.wsf-names \{ padding-left: 0; \} \}/);
  });
});
