/**
 * The weather in the wall's header (run ISA wall-kit F3,
 * ISC-30, ISC-32): lane D3's file. The temperature now and the sky's mark with
 * its word, on the jewel ground (--on-* inks), inside the header's weather
 * place (home/places.ts, WALL_PLACES.weather: 340 by 104).
 *
 * Weather unavailable says nothing. A reading that is not current (over two
 * hours old on the wall's own clock, or the house out of step) keeps its
 * temperature only beside how old it is, in words; over a day old it says
 * nothing. With no weather on the panel (dormant) it draws nothing.
 *
 * The mark is a fixed box holding the look's own drawing of the sky
 * (WeatherMark, approved weather-marks v2) for the jewel ground; the word
 * always names the sky. Everything here comes from the panel the wall already
 * read; the component asks nothing of anyone.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { MapWeather } from '../../api.ts';
import { WeatherMark } from './WeatherMark.tsx';
import { currentWeather } from './sky.ts';
import { WeatherSheet } from './WeatherSheet.tsx';
import './wall-weather.css';

export const READY: boolean = true;

export type HeaderWeatherProps = { weather: MapWeather | undefined; now: Date };

export function HeaderWeather({ weather, now }: HeaderWeatherProps) {
  const [stage, setStage] = useState<HTMLElement | null>(null);
  const sky = currentWeather(weather, now);
  if (!sky) return null;
  const said = sky.kind === 'current'
    ? `${sky.word}${sky.temperature ? `, ${sky.temperature.slice(0, -1)} degrees` : ''}`
    : `Weather ${sky.age}: ${sky.word}${sky.temperature ? `, ${sky.temperature.slice(0, -1)} degrees` : ''}`;
  // A tap opens the weather sheet over the stage (approved mockup wall-next, frame B, 2026-12-15).
  return (
    <>
      <button
        type="button"
        className="wall-wx"
        data-wx={sky.kind}
        aria-label={`${said}. Open the forecast`}
        aria-haspopup="dialog"
        onClick={(event) => setStage(event.currentTarget.closest<HTMLElement>('[data-wall="stage"]'))}
      >
        <span className="wall-wx-mark" data-mark={sky.mark} aria-hidden="true"><WeatherMark mark={sky.mark} on="ground" size={56} /></span>
        {sky.temperature ? <b className="wall-wx-temp" aria-hidden="true">{sky.temperature}</b> : null}
        <span className="wall-wx-words" aria-hidden="true">
          <span>{sky.word}</span>
          {sky.kind === 'old' ? <span className="wall-wx-age">{sky.age}</span> : <span className="wall-wx-more">Forecast ▸</span>}
        </span>
      </button>
      {stage ? createPortal(<WeatherSheet weather={weather} now={now} onClose={() => setStage(null)} />, stage) : null}
    </>
  );
}
