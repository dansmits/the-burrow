import { describe, expect, test } from 'bun:test';
import { LOOK_VOICE, PRESSABLE, voiceFor } from '../client/src/wall/sound.ts';

describe('the wall answers a press in the look\'s own voice', () => {
  test('each look has its voice, and every other look clicks', () => {
    expect(voiceFor('workshop', null)).toBe('hud');
    expect(voiceFor('backyard', null)).toBe('yard');
    expect(voiceFor('fairytale', null)).toBe('chime');
    for (const theme of ['base', 'spring', 'summer', 'fall', 'halloween', 'christmas', 'christmas-evergreen', undefined]) {
      expect(voiceFor(theme, null)).toBe('click');
    }
    expect(Object.values(LOOK_VOICE)).not.toContain('off');
  });

  test('the house can silence the wall, or pick one voice for every look', () => {
    expect(voiceFor('workshop', 'off')).toBe('off');
    expect(voiceFor('base', 'hud')).toBe('hud');
    expect(voiceFor('backyard', 'nonsense')).toBe('yard');
  });

  test('only real controls sound, never a disabled one', () => {
    expect(PRESSABLE).toContain('button:not(:disabled)');
    expect(PRESSABLE).toContain('[role="button"]:not([aria-disabled="true"])');
  });
});

describe('Briar Rose taps a music-box phrase', () => {
  test('a run of taps walks the pentatonic phrase and wraps; a pause starts it again', async () => {
    const { BRIAR_PHRASE, PHRASE_RESET_MS, nextBriarNote } = await import('../client/src/wall/sound.ts');
    const start = 1_000_000;
    const run = BRIAR_PHRASE.map((_, i) => nextBriarNote(start + i * 200));
    expect(run).toEqual([...BRIAR_PHRASE]);
    expect(nextBriarNote(start + BRIAR_PHRASE.length * 200)).toBe(BRIAR_PHRASE[0]);
    expect(nextBriarNote(start + BRIAR_PHRASE.length * 200 + 100)).toBe(BRIAR_PHRASE[1]);
    expect(nextBriarNote(start + 10_000 + PHRASE_RESET_MS)).toBe(BRIAR_PHRASE[0]);
    // Every note is G major pentatonic (G A B D E), so neighbours never clash.
    const pentatonic = new Set([7, 9, 11, 2, 4]);
    for (const hz of BRIAR_PHRASE) expect(pentatonic.has(((Math.round(12 * Math.log2(hz / 440)) + 9) % 12 + 12) % 12)).toBe(true);
  });

  test('each tap is quiet, short and stays under the ear-fatigue band', async () => {
    const { BRIAR_PHRASE, briarTap } = await import('../client/src/wall/sound.ts');
    for (const note of BRIAR_PHRASE) {
      const parts = briarTap(note);
      for (const part of parts) {
        expect(part.at + part.length).toBeLessThanOrEqual(0.35);
        expect(part.level).toBeLessThanOrEqual(0.08);
        const top = part.kind === 'tone' ? Math.max(part.from, part.to) : part.freq;
        expect(top).toBeLessThan(10_000);
      }
      expect(parts.reduce((sum, part) => sum + part.level, 0)).toBeLessThan(0.2);
    }
  });
});
