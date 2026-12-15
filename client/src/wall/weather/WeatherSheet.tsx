/**
 * The weather sheet over the home board (approved mockup var/mockup-wall-next.html,
 * frame B, Dan 2026-12-15): opened by a tap on the header weather. The reading now
 * with its facts, the next hours, and five days. It closes by itself after the
 * wall's idle wait and holds the wall from reloading while open. It asks nothing
 * of anyone: everything is in the panel the wall already read.
 */
import { useEffect, useRef, useState } from 'react';
import type { MapWeather } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { KitPicture } from '../kit/KitPicture.tsx';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import { feelsLike, weatherSheet } from './sheet.ts';

export function WeatherSheet({ weather, now, onClose }: { weather: MapWeather | undefined; now: Date; onClose: () => void }) {
  const [touched, setTouched] = useState(0);
  useWallHold(true, 'weather sheet', touched);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const id = setTimeout(() => close.current(), WALL_IDLE_MS);
    return () => clearTimeout(id);
  }, [touched]);
  return <WeatherSheetView weather={weather} now={now} onClose={onClose} onTouch={() => setTouched((n) => n + 1)} />;
}

/** The sheet as drawn, without its timers: for the wall and for tests. */
export function WeatherSheetView({ weather, now, onClose, onTouch }: { weather: MapWeather | undefined; now: Date; onClose: () => void; onTouch?: () => void }) {
  const model = weatherSheet(weather, now);
  const feels = feelsLike(weather);
  return (
    <div className="wall-wxs" data-weather="sheet" role="dialog" aria-modal="true" aria-label="Weather">
      <button type="button" className="wall-wxs-backdrop" data-no-press="" aria-label="Close" onClick={onClose} />
      <div className="wall-wxs-card" onPointerDown={onTouch}>
        <div className="wall-wxs-head">
          <span className="wall-wxs-title">Weather</span>
          <button type="button" className="wall-wxs-done" data-weather="close" onClick={onClose}>Done</button>
        </div>
        <div className="wall-wxs-now">
          <span className="wall-wxs-now-mark" aria-hidden="true">
            {model.now ? <KitPicture place="wx" name={model.now.mark} on="card" size={150} /> : null}
          </span>
          <div className="wall-wxs-now-temp">
            <b>{model.now?.temperature ?? '–'}</b>
            <span>{model.now ? [model.now.word, model.now.kind === 'old' ? model.now.age : feels].filter(Boolean).join(' · ') : 'No reading from the house'}</span>
          </div>
          <dl className="wall-wxs-facts">
            {model.facts.map((fact) => (
              <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
            ))}
          </dl>
        </div>
        {model.hours.length ? (
          <ol className="wall-wxs-hours" aria-label="The next hours">
            {model.hours.map((hour) => (
              <li key={hour.at} aria-label={`${hour.label}: ${[hour.word, hour.temperature, hour.rain ? `${hour.rain} chance of rain` : null].filter(Boolean).join(', ')}`}>
                <span>{hour.label}</span>
                <span className="wall-wxs-mark" aria-hidden="true">{hour.mark ? <KitPicture place="wx" name={hour.mark} on="card" size={48} /> : null}</span>
                <b>{hour.temperature ?? '–'}</b>
                <small>{hour.rain ?? ' '}</small>
              </li>
            ))}
          </ol>
        ) : null}
        {model.days.length ? (
          <ol className="wall-wxs-days" data-count={model.days.length} aria-label="The next days">
            {model.days.map((day) => (
              <li key={day.day}>
                <b className="wall-wxs-day">{day.label}</b>
                <span className="wall-wxs-mark" aria-hidden="true">{day.mark ? <KitPicture place="wx" name={day.mark} on="card" size={84} /> : null}</span>
                <span className="wall-wxs-hl"><b>{day.high ?? '–'}</b> <span>{day.low ?? '–'}</span></span>
                <span className="wall-wxs-word">{day.word ?? ' '}</span>
                <span className="wall-wxs-rain">{day.rain ? `Rain ${day.rain}` : ' '}</span>
                {day.bar ? <span className="wall-wxs-bar" aria-hidden="true"><i style={{ left: `${day.bar.from}%`, right: `${100 - day.bar.to}%` }} /></span> : null}
              </li>
            ))}
          </ol>
        ) : <p className="wall-wxs-none">The forecast is not on the wall right now.</p>}
      </div>
    </div>
  );
}
