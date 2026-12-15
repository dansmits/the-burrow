/**
 * The look pack the house wears, on the wall (docs/LOOK-PACKS.md): it comes
 * with the Map's panel block (`look_pack`), and the wall wears it until a read
 * says otherwise. Its colours go onto <html> as the look's own tokens, its
 * assistant onto assistant.ts, and its pictures reach the places that draw
 * them through LookPackContext. An empty slot is the built-in look's drawing.
 */
import { createContext, useContext, useEffect } from 'react';
import { PACK_TOKENS, type PackSlot, type WornPack } from '../../../../shared/look-packs.ts';
import { setAssistantPack } from '../../assistant.ts';

/** The worn pack's picture addresses by slot; empty when the house wears none. */
export const LookPackContext = createContext<Partial<Record<PackSlot, string>>>({});

/** One slot's picture address, or undefined for the built-in drawing. */
export function usePackPicture(slot: PackSlot): string | undefined {
  return useContext(LookPackContext)[slot];
}

/** Put the pack's colours and assistant on, and take them off again when it goes. */
export function useWornPack(pack: WornPack | null | undefined): void {
  const key = pack ? JSON.stringify([pack.id, pack.tokens, pack.assistant]) : '';
  // The assistant is read while the wall draws (the dock's big word, the orb), so it is set
  // before the children draw, not in an effect after them. Setting it twice is harmless.
  setAssistantPack(pack?.assistant ?? null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    for (const token of PACK_TOKENS) root.style.removeProperty(token);
    if (pack) for (const [token, value] of Object.entries(pack.tokens)) root.style.setProperty(token, value);
    return () => {
      for (const token of PACK_TOKENS) root.style.removeProperty(token);
      setAssistantPack(null);
    };
    // The key holds everything read here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
