/**
 * The voice assistant's name, as the house set it (branding.assistantName).
 *
 * The name reaches the client with the session (the portal) and with every
 * /api/panel read (the wall). Both call setAssistantName before they store what
 * they read, so the render that follows already uses it. Until then, and for a
 * house that sets none, she is Pat.
 *
 * It is module state, not React context, because the name is woven into plain
 * functions and constants (the Pat machine's lines, the timer hints) that run
 * outside any component.
 */
export const DEFAULT_ASSISTANT_NAME = 'Pat';

let current = DEFAULT_ASSISTANT_NAME;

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

/** Take the name from a branding payload; blank or missing means Pat. */
export function setAssistantName(name: string | undefined | null): void {
  current = name?.trim() || DEFAULT_ASSISTANT_NAME;
}
