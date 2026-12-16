/**
 * The look's graphics (approved mockup icons v3, 2026-12-15): free-standing
 * shapes beside a button's words, drawn in the style of the look the house
 * wears, with every colour a token.
 */
import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LookGlyph, LookThemeContext } from '../client/src/wall/look/LookGlyph.tsx';
import { GLYPH_NAMES, glyphShape, glyphStyle } from '../client/src/wall/look/glyphs.ts';
import { THEME_NAMES } from '../shared/christmas.ts';

const draw = (theme: string, name: (typeof GLYPH_NAMES)[number], on: 'card' | 'ground' = 'card') =>
  renderToStaticMarkup(createElement(LookThemeContext.Provider, { value: theme }, createElement(LookGlyph, { name, on })));

describe('which look draws which way', () => {
  test('Workshop is the hologram, Backyard the cartoon line, Briar Rose the gown; every other look its accent', () => {
    expect(glyphStyle('workshop')).toBe('hud');
    expect(glyphStyle('backyard')).toBe('yard');
    expect(glyphStyle('fairytale')).toBe('fairy');
    for (const theme of THEME_NAMES.filter((t) => t !== 'workshop' && t !== 'backyard' && t !== 'fairytale')) expect(glyphStyle(theme)).toBe('classic');
    expect(glyphStyle(undefined)).toBe('classic');
  });

  test('the wall\'s theme reaches the graphic; with none it draws Everyday', () => {
    expect(draw('workshop', 'day')).toContain('data-glyph-style="hud"');
    expect(draw('backyard', 'day')).toContain('data-glyph-style="yard"');
    expect(renderToStaticMarkup(createElement(LookGlyph, { name: 'day', on: 'card' }))).toContain('data-glyph-style="classic"');
  });

  test('the accent looks paint a card from accent to ink and the ground from its light gold', () => {
    expect(draw('base', 'timer', 'card')).toContain('var(--glyph-card-hi)');
    expect(draw('base', 'timer', 'ground')).toContain('var(--glyph-ground-hi)');
  });

  test('Workshop draws the orb\'s arcs and glow around a translucent shape', () => {
    const hud = draw('workshop', 'intercom', 'ground');
    expect(hud).toContain('class="lg-arc"');
    expect(hud).toContain('var(--glyph-holo-glow)');
    expect(hud).toContain('class="lg-shape lg-holo"');
  });
});

describe('a look that tells its own story swaps the shape', () => {
  test('credits in the Workshop, a crown and a castle for Briar Rose, a season\'s own coin', () => {
    expect(glyphShape('koin', 'hud')).not.toBe(glyphShape('koin', 'classic'));
    expect(glyphShape('house', 'fairy')).not.toBe(glyphShape('house', 'classic'));
    expect(glyphShape('koin', 'fairy')).not.toBe(glyphShape('koin', 'classic'));
    const coin = glyphShape('koin', 'classic', 'base');
    for (const season of ['spring', 'fall', 'christmas-evergreen']) expect(glyphShape('koin', 'classic', season)).not.toBe(coin);
    expect(glyphShape('koin', 'classic', 'christmas')).toBe(glyphShape('koin', 'classic', 'christmas-gingerbread'));
    expect(glyphShape('day', 'hud')).toBe(glyphShape('day', 'classic'));
  });

  test('every graphic in every style is a picture only, its paints its own, and holds no colour literal', () => {
    for (const style of ['classic', 'hud', 'yard', 'fairy'] as const) {
      for (const name of GLYPH_NAMES) {
        const html = renderToStaticMarkup(createElement('div', null,
          createElement(LookGlyph, { name, on: 'card', style }), createElement(LookGlyph, { name, on: 'card', style })));
        expect(html).toContain('aria-hidden="true"');
        expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(html).not.toMatch(/<script|on[a-z]+=/i);
        const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
        expect(new Set(ids).size).toBe(ids.length);
      }
    }
  });

  test('the tokens paint every colour the graphics name, in every look', () => {
    const tokens = readFileSync(join(import.meta.dir, '..', 'design', 'tokens.css'), 'utf8');
    const css = readFileSync(join(import.meta.dir, '..', 'client', 'src', 'wall', 'look', 'look-glyph.css'), 'utf8');
    const source = readFileSync(join(import.meta.dir, '..', 'client', 'src', 'wall', 'look', 'LookGlyph.tsx'), 'utf8');
    for (const name of new Set([...`${css}${source}`.matchAll(/var\((--glyph-[a-z0-9-]+)\)/g)].map((m) => m[1]))) {
      expect(tokens, name).toContain(`${name}:`);
    }
  });
});

describe('Briar Rose writes its two big words in script', () => {
  test('only Briar Rose is a script look; it keeps the name as written, every other look capitalises', async () => {
    const { scriptLook } = await import('../client/src/wall/look/LookGlyph.tsx');
    const { wallTitleText } = await import('../client/src/wall/home/WallHeader.tsx');
    expect(scriptLook('fairytale')).toBe(true);
    for (const theme of THEME_NAMES.filter((t) => t !== 'fairytale')) expect(scriptLook(theme)).toBe(false);
    expect(wallTitleText('The Burrow', true)).toBe('The Burrow');
    expect(wallTitleText(undefined, true)).toBe('The Burrow');
    expect(wallTitleText('The Burrow')).toBe('THE BURROW');
    const css = readFileSync(join(import.meta.dir, '..', 'client', 'src', 'wall', 'wall-themes.css'), 'utf8');
    expect(css).toContain(':root[data-theme="fairytale"] .wall-word-title');
    expect(readFileSync(join(import.meta.dir, '..', 'design', 'tokens.css'), 'utf8')).toMatch(/--wall-script:[^;]*Z003[^;]*cursive;/);
  });
});
