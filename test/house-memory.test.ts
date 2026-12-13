// A wall that boots before its network is up draws its first frames before the
// house answers. It shows the names it last heard (house-memory.ts), not the
// built-in PAT and THE BURROW.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { assistantWord, rememberedAssistantName, setAssistantName, setAssistantNameFrom } from '../client/src/assistant.ts';
import { rememberedHouseWord, rememberHouseWord, wallTitleFor } from '../client/src/house-memory.ts';

const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let store: Map<string, string>;

function fakeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
  };
}

beforeEach(() => {
  store = new Map();
  Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage(), configurable: true, writable: true });
});

afterEach(() => {
  setAssistantName(undefined);
  if (had) Object.defineProperty(globalThis, 'localStorage', had);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

test('the assistant name the house sends is remembered for the next boot', () => {
  expect(rememberedAssistantName()).toBe('Pat');
  setAssistantName('Jarvis');
  expect(assistantWord()).toBe('JARVIS');
  expect(store.get('burrow.house.assistantName')).toBe('Jarvis');
  expect(rememberedAssistantName()).toBe('Jarvis');
});

test('a house that stops naming its assistant is forgotten, so the next boot says Pat', () => {
  setAssistantName('Jarvis');
  setAssistantName(undefined);
  expect(store.has('burrow.house.assistantName')).toBe(false);
  expect(rememberedAssistantName()).toBe('Pat');
});

test('before the first panel the wall title is the remembered one; once a panel arrives, the panel decides', () => {
  expect(wallTitleFor(null)).toBeUndefined();
  rememberHouseWord('wallTitle', 'The Smits');
  expect(wallTitleFor(null)).toBe('The Smits');
  expect(wallTitleFor({ branding: { wallTitle: 'The Smiths' } })).toBe('The Smiths');
  // A panel without a title means the house wants the default, whatever was remembered.
  expect(wallTitleFor({ branding: {} })).toBeUndefined();
  rememberHouseWord('wallTitle', '  ');
  expect(rememberedHouseWord('wallTitle')).toBeUndefined();
});

test('a remembered value that cannot be the house\'s is ignored', () => {
  store.set('burrow.house.wallTitle', 'x'.repeat(41));
  expect(rememberedHouseWord('wallTitle')).toBeUndefined();
});

test('storage that refuses never breaks the wall', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('storage is off'); },
  });
  expect(() => setAssistantName('Jarvis')).not.toThrow();
  expect(assistantWord()).toBe('JARVIS');
  expect(rememberedAssistantName()).toBe('Pat');
  expect(wallTitleFor(null)).toBeUndefined();
});

test('the wall\'s signed-out session read leaves the name the panel gave alone', () => {
  setAssistantNameFrom({ assistantName: 'Jarvis' });
  // The wall reads /api/session too, and a signed-out answer is just {user: null}.
  setAssistantNameFrom(undefined);
  expect(assistantWord()).toBe('JARVIS');
  expect(rememberedAssistantName()).toBe('Jarvis');
  // A signed-in session always carries branding, so a house without a name still means Pat.
  setAssistantNameFrom({});
  expect(assistantWord()).toBe('PAT');
});
