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
