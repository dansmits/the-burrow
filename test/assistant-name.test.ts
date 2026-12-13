// The voice assistant's name comes from the house (branding.assistantName), at
// most eight letters so the dock button holds it, and is Pat when unset.
import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assistantName, assistantWord, heyAssistant, setAssistantName } from '../client/src/assistant.ts';
import { PAT_LINES, PAT_WORDS } from '../client/src/wall/pat/machine.ts';
import { problemWords } from '../client/src/wall/timer-start/flow.ts';
import { timerHint } from '../client/src/wall/timers/model.ts';
import { cleanAssistantName, readBranding } from '../server/seed.ts';

const saved = { config: process.env.BURROW_FAMILY_CONFIG, name: process.env.BURROW_ASSISTANT_NAME };
const dirs: string[] = [];
afterEach(() => {
  setAssistantName(undefined);
  for (const [key, value] of [['BURROW_FAMILY_CONFIG', saved.config], ['BURROW_ASSISTANT_NAME', saved.name]] as const)
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function family(extra: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-assistant-name-'));
  dirs.push(dir);
  const path = join(dir, 'family.json');
  writeFileSync(path, JSON.stringify({ houseName: 'The Smits House', dailyTitle: 'The Daily Smits', coinName: 'Dollar Bucks',
    members: [{ name: 'Dan', username: 'dan', role: 'admin', glyph: 'D' }], ...extra }));
  return path;
}

test('a name is 1 to 8 letters, spaces, apostrophes or hyphens, starting with a letter', () => {
  expect(cleanAssistantName('Jarvis')).toBe('Jarvis');
  expect(cleanAssistantName('  Jo   Jo ')).toBe('Jo Jo');
  expect(cleanAssistantName("O'Neil")).toBe("O'Neil");
  expect(cleanAssistantName('Zoë')).toBe('Zoë');
  expect(cleanAssistantName('Mary-Margaret')).toBeNull();
  expect(cleanAssistantName('R2D2')).toBeNull();
  expect(cleanAssistantName('<b>Hi</b>')).toBeNull();
  expect(cleanAssistantName('-Jarvis')).toBeNull();
  expect(cleanAssistantName('')).toBeNull();
  expect(cleanAssistantName(7)).toBeNull();
});

test('readBranding carries assistantName from the environment, the family file, or Pat', () => {
  delete process.env.BURROW_ASSISTANT_NAME;
  process.env.BURROW_FAMILY_CONFIG = family({ assistantName: 'Jarvis' });
  expect(readBranding().assistantName).toBe('Jarvis');
  process.env.BURROW_ASSISTANT_NAME = 'Hazel';
  expect(readBranding().assistantName).toBe('Hazel');
  delete process.env.BURROW_ASSISTANT_NAME;
  process.env.BURROW_FAMILY_CONFIG = family({ assistantName: 'Far Too Long A Name' });
  expect(readBranding().assistantName).toBe('Pat');
  process.env.BURROW_FAMILY_CONFIG = family({});
  expect(readBranding().assistantName).toBe('Pat');
});

test('the wall says the house name everywhere it named Pat, and Pat without one', () => {
  expect([assistantName(), assistantWord(), heyAssistant()]).toEqual(['Pat', 'PAT', 'Hey Pat']);
  expect(PAT_LINES.error).toBe("Pat didn't catch that. Please try again.");

  setAssistantName('Jarvis');
  expect([assistantName(), assistantWord(), heyAssistant()]).toEqual(['Jarvis', 'JARVIS', 'Hey Jarvis']);
  expect(Object.values(PAT_LINES).every((line) => line.startsWith('Jarvis'))).toBe(true);
  expect(PAT_WORDS.speaking).toBe('Jarvis');
  expect(problemWords('away')).toContain('“Hey Jarvis, set a timer”');
  expect(timerHint([])).toBe('Say “Hey Jarvis, cancel the timer” or “add five minutes to the timer”');

  setAssistantName('   ');
  expect(assistantName()).toBe('Pat');
});
