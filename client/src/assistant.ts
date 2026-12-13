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

/** The assistant's name as written in a sentence: "Jarvis". */
export function assistantName(): string {
  return current;
}

/** The name as the dock's big word shows it: "JARVIS". */
export function assistantWord(): string {
  return current.toUpperCase();
}

/** The wake phrase people say: "Hey Jarvis". */
export function heyAssistant(): string {
  return `Hey ${current}`;
}

/** Take the name from a branding payload, and remember it; blank or missing means Pat. */
export function setAssistantName(name: string | undefined | null): void {
  current = name?.trim() || DEFAULT_ASSISTANT_NAME;
  rememberHouseWord('assistantName', name);
}

/**
 * Take the name from a read that may carry no branding at all. A signed-out
 * session ({user: null}, which is what the wall's own session read gets) says
 * nothing about the name, so it leaves the name the panel gave alone.
 */
export function setAssistantNameFrom(branding: { assistantName?: string } | undefined | null): void {
  if (branding) setAssistantName(branding.assistantName);
}
