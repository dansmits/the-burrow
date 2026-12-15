/**
 * A sky's mark (approved mockup weather-marks v2): the look's own drawing of
 * the sky sky.ts names, in place of the kit's painted `wx/` pictures. A
 * picture only; the word beside it always names the sky. A mark the wall does
 * not draw leaves its box empty.
 */
import { LookGlyph } from '../look/LookGlyph.tsx';
import { isWeatherName } from '../look/glyphs.ts';

export function WeatherMark({ mark, on, size, className }: { mark: string | null | undefined; on: 'card' | 'ground'; size: number; className?: string }) {
  if (!mark || !isWeatherName(mark)) return null;
  return <LookGlyph name={mark} on={on} size={size} className={className ?? 'wall-wx-glyph'} />;
}
