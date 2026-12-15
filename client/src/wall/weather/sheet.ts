/**
 * The weather sheet's words (approved mockup var/mockup-wall-next.html, frame B,
 * Dan 2026-12-15): the reading now with its facts, the next hours, and five days
 * with a high-to-low bar on one shared scale. Pure: everything comes from the
 * panel's weather and the wall's clock, with the same age rules as the header
 * (ISC-32): a forecast held too long shows no hours and no days.
 */
import type { MapWeather } from '../../api.ts';
import { HOUSE_TZ, houseDay } from '../home/header.ts';
import { currentWeather, degrees, forecastHeld, skyMark, skyWord, type WeatherNow } from './sky.ts';

/** How many days the sheet shows, today first. */
export const SHEET_DAYS = 5;

export type SheetFact = { label: string; value: string };
export type SheetHour = { at: string; label: string; word: string | null; mark: string | null; temperature: string | null; rain: string | null };
export type SheetDay = {
  day: string; label: string; word: string | null; mark: string | null;
  high: string | null; low: string | null; rain: string | null;
  /** Where the low and high sit on the five days' shared scale, as percents from the left; null without both. */
  bar: { from: number; to: number } | null;
};
export type WeatherSheetModel = { now: WeatherNow | null; facts: SheetFact[]; hours: SheetHour[]; days: SheetDay[] };

const timeFormatters = new Map<string, Intl.DateTimeFormat>();
function houseTime(at: Date, hourOnly: boolean): string {
  const key = `${HOUSE_TZ}|${hourOnly}`;
  let fmt = timeFormatters.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone: HOUSE_TZ, hour: 'numeric', ...(hourOnly ? {} : { minute: '2-digit' }) });
    timeFormatters.set(key, fmt);
  }
  return fmt.format(at);
}

function weekday(day: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${day}T12:00:00Z`));
}

/** UV in a word, as weather services say it. */
export function uvWords(uv: number): string {
  const n = Math.round(uv);
  const word = n <= 2 ? 'low' : n <= 5 ? 'moderate' : n <= 7 ? 'high' : n <= 10 ? 'very high' : 'extreme';
  return `${n} · ${word}`;
}

const percent = (value: number | undefined): string | null => value === undefined ? null : `${Math.round(value)}%`;

export function weatherSheet(weather: MapWeather | undefined, now: Date): WeatherSheetModel {
  const reading = currentWeather(weather, now);
  const held = forecastHeld(weather, now);
  const today = houseDay(now);
  const todays = held ? weather?.forecast.find((entry) => entry.day === today) : undefined;
  const detail = reading ? weather?.detail ?? {} : {};

  const facts: SheetFact[] = [];
  if (todays && (todays.high !== null || todays.low !== null)) {
    facts.push({ label: 'High / Low', value: `${degrees(todays.high) ?? '–'} / ${degrees(todays.low) ?? '–'}` });
  }
  if (todays?.rain !== undefined) facts.push({ label: 'Rain', value: percent(todays.rain)! });
  if (detail.wind !== undefined) facts.push({ label: 'Wind', value: `${Math.round(detail.wind)}${detail.wind_unit ? ` ${detail.wind_unit}` : ''}` });
  if (detail.humidity !== undefined) facts.push({ label: 'Humidity', value: `${detail.humidity}%` });
  // The sun's next set, or with the sun down, its next rise.
  const sunset = detail.sunset ? new Date(detail.sunset) : null;
  const sunrise = detail.sunrise ? new Date(detail.sunrise) : null;
  if (sunset && sunrise && sunrise < sunset) facts.push({ label: 'Sunrise', value: houseTime(sunrise, false) });
  else if (sunset) facts.push({ label: 'Sunset', value: houseTime(sunset, false) });
  if (detail.uv !== undefined) facts.push({ label: 'UV', value: uvWords(detail.uv) });

  const hours: SheetHour[] = held
    ? (weather?.hours ?? []).map((hour) => ({
        at: hour.at,
        label: houseTime(new Date(hour.at), true),
        word: skyWord(hour.condition),
        mark: skyMark(hour.condition),
        temperature: degrees(hour.temperature),
        rain: hour.rain ? percent(hour.rain) : null,
      }))
    : [];

  const ahead = held ? (weather?.forecast ?? []).filter((entry) => entry.day >= today).slice(0, SHEET_DAYS) : [];
  const temps = ahead.flatMap((entry) => [entry.high, entry.low]).filter((t): t is number => t !== null && Number.isFinite(t));
  const lowest = Math.min(...temps);
  const span = Math.max(1, Math.max(...temps) - lowest);
  const days: SheetDay[] = ahead.map((entry) => ({
    day: entry.day,
    label: entry.day === today ? 'Today' : weekday(entry.day),
    word: skyWord(entry.condition),
    mark: skyMark(entry.condition),
    high: degrees(entry.high),
    low: degrees(entry.low),
    rain: percent(entry.rain),
    bar: entry.high !== null && entry.low !== null
      ? { from: Math.round(((entry.low - lowest) / span) * 100), to: Math.round(((entry.high - lowest) / span) * 100) }
      : null,
  }));

  return { now: reading, facts, hours, days };
}

/** "Feels like 70°", when the house gives it. */
export function feelsLike(weather: MapWeather | undefined): string | null {
  const feels = weather?.detail?.feels_like;
  return feels === undefined ? null : `feels like ${degrees(feels)}`;
}
