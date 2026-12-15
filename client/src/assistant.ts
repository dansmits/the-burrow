/**
 * The voice assistant's name, as the house set it (branding.assistantName).
 *
 * The name reaches the client with the session (the portal) and with every
 * /api/panel read (the wall). Both call setAssistantName before they store what
 * they read, so the render that follows already uses it. Until then she is
 * the name this browser last heard (house-memory.ts), so a wall that boots
 * before its network is up does not flash the default; a browser that has
 * never heard one, and a house that sets none, call her Pat.
 *
 * It is module state, not React context, because the name is woven into plain
 * functions and constants (the Pat machine's lines, the timer hints) that run
 * outside any component.
 */
import { rememberedHouseWord, rememberHouseWord } from './house-memory.ts';

export const DEFAULT_ASSISTANT_NAME = 'Pat';

/** The name this browser last heard from the house, or Pat. */
export function rememberedAssistantName(): string {
  return rememberedHouseWord('assistantName') ?? DEFAULT_ASSISTANT_NAME;
}

let current = rememberedAssistantName();

/** How the wall draws her orb: the gold orb, the ringed HUD with her name across it, or three fairy lights. */
export type AssistantOrb = 'classic' | 'hud' | 'fairies';

/** The orb this browser last heard the house ask for, or the gold one. */
export function rememberedAssistantOrb(): AssistantOrb {
  return rememberedHouseWord('assistantOrb') === 'hud' ? 'hud' : 'classic';
}

let orb: AssistantOrb = rememberedAssistantOrb();

/** The theme the house wears; Workshop always draws the HUD orb, Briar Rose the three fairies. */
let houseTheme = typeof document === 'undefined' ? '' : document.documentElement.dataset.theme ?? '';

/** Take the house's theme from a read (the wall's panel), for the orb. */
export function setHouseTheme(theme: string | undefined | null): void {
  houseTheme = theme ?? '';
}

/** The orb the dock draws: the fairies whenever the house wears Briar Rose, the HUD in Workshop, else the house's choice. */
export function assistantOrb(): AssistantOrb {
  if (pack?.orb) return pack.orb === 'gold' ? 'classic' : pack.orb;
  if (houseTheme === 'fairytale') return 'fairies';
  return orb === 'hud' || houseTheme === 'workshop' ? 'hud' : 'classic';
}

/** Take the orb from a branding payload, and remember it; anything but "hud" is the gold orb. */
export function setAssistantOrb(value: string | undefined | null): void {
  orb = value === 'hud' ? 'hud' : 'classic';
  rememberHouseWord('assistantOrb', orb === 'hud' ? 'hud' : undefined);
}

/** Her name as the HUD orb spells it across its face: "Jarvis" is "J.A.R.V.I.S.". */
export function assistantInitials(): string {
  const letters = Array.from(named().normalize('NFC').replace(/[^\p{L}]/gu, '').toUpperCase());
  return letters.length ? `${letters.join('.')}.` : '';
}

/**
 * A worn look pack's assistant (wall/look/pack.ts): its name and orb stand in
 * for the house's while the wall wears it, and are never remembered as the
 * house's own.
 */
let pack: { name?: string; orb?: 'gold' | 'hud' | 'fairies' } | null = null;

export function setAssistantPack(next: { name?: string; orb?: 'gold' | 'hud' | 'fairies' } | null): void {
  pack = next;
}

function named(): string {
  return pack?.name ?? current;
}

/** The assistant's name as written in a sentence: "Jarvis". */
export function assistantName(): string {
  return named();
}

/** The name as the dock's big word shows it: "JARVIS". */
export function assistantWord(): string {
  return named().toUpperCase();
}

/** The wake phrase people say: "Hey Jarvis". */
export function heyAssistant(): string {
  return `Hey ${named()}`;
}

/** Take the name from a branding payload, and remember it; blank or missing means Pat. */
export function setAssistantName(name: string | undefined | null): void {
  current = name?.trim() || DEFAULT_ASSISTANT_NAME;
  rememberHouseWord('assistantName', name);
}

/**
 * Take her name and orb from a read that may carry no branding at all. A
 * signed-out session ({user: null}, which is what the wall's own session read
 * gets) says nothing about her, so it leaves what the panel gave alone.
 */
export function setAssistantFrom(branding: { assistantName?: string; assistantOrb?: string } | undefined | null): void {
  if (!branding) return;
  setAssistantName(branding.assistantName);
  setAssistantOrb(branding.assistantOrb);
}
