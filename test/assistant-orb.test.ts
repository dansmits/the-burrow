// A house can draw its assistant as the HUD orb (assistantOrb: "hud"): rings
// round a dark centre with her name spelt across it, "J.A.R.V.I.S.". Every
// other house keeps the gold orb.
import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { assistantInitials, assistantOrb, setAssistantFrom, setAssistantName, setAssistantOrb } from '../client/src/assistant.ts';
import { PatButtonView } from '../client/src/wall/pat/Pat.tsx';
import { initialPatState } from '../client/src/wall/pat/machine.ts';
import { cleanAssistantOrb, readBranding } from '../server/seed.ts';
import { verifyFamilyJson } from '../tools/verify-custom.ts';

const saved = { config: process.env.BURROW_FAMILY_CONFIG, orb: process.env.BURROW_ASSISTANT_ORB };
const dirs: string[] = [];
afterEach(() => {
  setAssistantName(undefined);
  setAssistantOrb(undefined);
  for (const [key, value] of [['BURROW_FAMILY_CONFIG', saved.config], ['BURROW_ASSISTANT_ORB', saved.orb]] as const)
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function family(extra: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-assistant-orb-'));
  dirs.push(dir);
  const path = join(dir, 'family.json');
  writeFileSync(path, JSON.stringify({ houseName: 'The Smits House', dailyTitle: 'The Daily Smits', coinName: 'Dollar Bucks',
    members: [{ name: 'Dan', username: 'dan', role: 'admin', glyph: 'D' }], ...extra }));
  return path;
}

function button(): string {
  return renderToStaticMarkup(createElement(PatButtonView, { state: initialPatState(true, 0), onTap: () => {} }));
}

test('the orb is "classic" or "hud", from the environment, the family file, or classic', () => {
  expect(cleanAssistantOrb('hud')).toBe('hud');
  expect(cleanAssistantOrb('classic')).toBe('classic');
  expect(cleanAssistantOrb('HUD')).toBeNull();
  expect(cleanAssistantOrb(1)).toBeNull();

  delete process.env.BURROW_ASSISTANT_ORB;
  process.env.BURROW_FAMILY_CONFIG = family({ assistantOrb: 'hud' });
  expect(readBranding().assistantOrb).toBe('hud');
  process.env.BURROW_ASSISTANT_ORB = 'classic';
  expect(readBranding().assistantOrb).toBe('classic');
  delete process.env.BURROW_ASSISTANT_ORB;
  process.env.BURROW_FAMILY_CONFIG = family({ assistantOrb: 'sparkly' });
  expect(readBranding().assistantOrb).toBe('classic');
  process.env.BURROW_FAMILY_CONFIG = family({});
  expect(readBranding().assistantOrb).toBe('classic');
});

test('verify-custom refuses an orb style it does not know', () => {
  const orbIssues = (extra: Record<string, unknown>) =>
    verifyFamilyJson(family(extra)).filter((issue) => issue.message.includes('assistantOrb'));
  expect(orbIssues({ assistantOrb: 'hud' })).toEqual([]);
  expect(orbIssues({})).toEqual([]);
  expect(orbIssues({ assistantOrb: 'sparkly' })).toHaveLength(1);
});

test('her name is spelt across the HUD orb, letters only', () => {
  setAssistantName('Jarvis');
  expect(assistantInitials()).toBe('J.A.R.V.I.S.');
  setAssistantName("O'Neil");
  expect(assistantInitials()).toBe('O.N.E.I.L.');
  setAssistantName('Jo Jo');
  expect(assistantInitials()).toBe('J.O.J.O.');
  setAssistantName(undefined);
  expect(assistantInitials()).toBe('P.A.T.');
});

test('the dock draws the gold orb unless the house asks for the HUD', () => {
  setAssistantName('Jarvis');
  expect(button()).toContain('wall-pat-orb-halo');
  expect(button()).not.toContain('wall-pat-hud');

  setAssistantFrom({ assistantName: 'Jarvis', assistantOrb: 'hud' });
  expect(assistantOrb()).toBe('hud');
  const html = button();
  expect(html).toContain('data-pat-orb="hud"');
  expect(html).toContain('J.A.R.V.I.S.');
  expect(html).toContain('data-letters="6"');
  expect(html).not.toContain('wall-pat-orb-halo');
  // The tap stays the button's: the SVG inside only draws.
  expect(html).toMatch(/<button[^>]*data-pat="button"/);

  // A signed-out session (no branding) leaves the orb alone; a house that drops the setting is gold again.
  setAssistantFrom(undefined);
  expect(assistantOrb()).toBe('hud');
  setAssistantFrom({ assistantName: 'Jarvis' });
  expect(assistantOrb()).toBe('classic');
});

test('eight letters get the smallest size so they still fit across the orb', () => {
  setAssistantFrom({ assistantName: 'Margaret', assistantOrb: 'hud' });
  expect(button()).toContain('data-letters="8"');
});

test('Briar Rose draws the three-fairy orb, whatever orb the house chose; leaving it gives the orb back', async () => {
  const { setHouseTheme } = await import('../client/src/assistant.ts');
  try {
    setHouseTheme('fairytale');
    setAssistantOrb('hud');
    expect(assistantOrb()).toBe('fairies');
    const html = button();
    expect(html).toContain('data-pat-orb="fairies"');
    expect(html.match(/class="wall-pat-fae-light"/g)).toHaveLength(3);
    for (const fairy of ['rose', 'leaf', 'sky']) expect(html).toContain(`data-fae="${fairy}"`);
    expect(html).not.toContain('wall-pat-hud');
    setHouseTheme('base');
    expect(assistantOrb()).toBe('hud');
  } finally {
    setHouseTheme(undefined);
  }
});
