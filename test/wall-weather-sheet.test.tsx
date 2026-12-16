import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MapWeather } from '../client/src/api.ts';
import { setHouseTimeZone } from '../client/src/wall/home/header.ts';
import { WeatherSheetView } from '../client/src/wall/weather/WeatherSheet.tsx';
import { uvWords, weatherSheet } from '../client/src/wall/weather/sheet.ts';
import { hoursAhead, readingDetail } from '../server/modules/map/weather.ts';
import type { HAState } from '../server/ha.ts';

setHouseTimeZone('America/Chicago');
const NOW = new Date('2026-12-15T23:10:00Z'); // 5:10 PM in the house
const MIN = 60_000;

function wx(extra: Partial<MapWeather> = {}): MapWeather {
  return {
    now: { condition: 'partlycloudy', temperature: 72, unit: '°F', observed_at: new Date(NOW.getTime() - 5 * MIN).toISOString(), stale: false },
    forecast: [
      { day: '2026-12-15', condition: 'partlycloudy', high: 78, low: 61, rain: 10 },
      { day: '2026-12-16', condition: 'rainy', high: 70, low: 58, rain: 60 },
      { day: '2026-12-17', condition: 'cloudy', high: 66, low: 52 },
      { day: '2026-12-18', condition: 'sunny', high: 64, low: 45, rain: 0 },
      { day: '2026-12-19', condition: 'sunny', high: 69, low: 49 },
      { day: '2026-12-20', condition: 'sunny', high: 70, low: 50 },
    ],
    forecast_at: new Date(NOW.getTime() - 10 * MIN).toISOString(),
    hours: [
      { at: '2026-12-15T23:00:00.000Z', condition: 'partlycloudy', temperature: 71 },
      { at: '2026-12-16T00:00:00.000Z', condition: 'rainy', temperature: 68, rain: 40 },
    ],
    detail: { feels_like: 70, humidity: 48, wind: 8, wind_unit: 'mph', uv: 3, sunset: '2026-12-15T23:21:00.000Z', sunrise: '2026-12-16T13:10:00.000Z' },
    ...extra,
  };
}

describe('the weather sheet (approved mockup wall-next, frame B)', () => {
  test('now: the reading, its facts in the mockup order, and the sun\'s next set while it is up', () => {
    const model = weatherSheet(wx(), NOW);
    expect(model.now?.temperature).toBe('72°');
    expect(model.facts).toEqual([
      { label: 'High / Low', value: '78° / 61°' },
      { label: 'Rain', value: '10%' },
      { label: 'Wind', value: '8 mph' },
      { label: 'Humidity', value: '48%' },
      { label: 'Sunset', value: '5:21 PM' },
      { label: 'UV', value: '3 · moderate' },
    ]);
  });

  test('after dark the sheet names the sunrise instead', () => {
    const model = weatherSheet(wx({ detail: { sunset: '2026-12-16T23:21:00.000Z', sunrise: '2026-12-16T13:10:00.000Z' } }), NOW);
    expect(model.facts).toContainEqual({ label: 'Sunrise', value: '7:10 AM' });
  });

  test('hours in house time with their rain chance, and five days on one shared scale', () => {
    const model = weatherSheet(wx(), NOW);
    expect(model.hours.map((h) => [h.label, h.temperature, h.rain])).toEqual([['5 PM', '71°', null], ['6 PM', '68°', '40%']]);
    expect(model.days.map((d) => d.label)).toEqual(['Today', 'Wed', 'Thu', 'Fri', 'Sat']);
    // 45° (Friday's low) is the left edge and 78° (today's high) the right.
    expect(model.days[0]!.bar).toEqual({ from: 48, to: 100 });
    expect(model.days[3]!.bar).toEqual({ from: 0, to: 58 });
    expect(model.days.map((d) => d.rain)).toEqual(['10%', '60%', null, '0%', null]);
  });

  test('a forecast held over two hours shows no hours and no days (ISC-32)', () => {
    const model = weatherSheet(wx({ forecast_at: new Date(NOW.getTime() - 3 * 60 * MIN).toISOString() }), NOW);
    expect([model.hours, model.days]).toEqual([[], []]);
    expect(renderToStaticMarkup(createElement(WeatherSheetView, { weather: wx({ forecast_at: null }), now: NOW, onClose: () => {} })))
      .toContain('The forecast is not on the wall right now.');
  });

  test('the sheet draws as a dialog with a Done button, two hours and five days', () => {
    const html = renderToStaticMarkup(createElement(WeatherSheetView, { weather: wx(), now: NOW, onClose: () => {} }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('data-weather="close"');
    expect(html).toContain('feels like 70°');
    expect(html.match(/<li[ >]/g)?.length).toBe(7);
  });

  test('UV in words', () => {
    expect([1, 4, 6, 9, 12].map(uvWords)).toEqual(['1 · low', '4 · moderate', '6 · high', '9 · very high', '12 · extreme']);
  });
});

describe('the house side of the sheet', () => {
  test('the next eight hours from this one, from a forecast still trusted', () => {
    const at = new Date('2026-12-15T23:10:00Z');
    const hours = Array.from({ length: 12 }, (_, i) => ({
      datetime: new Date(Date.parse('2026-12-15T21:00:00Z') + i * 3_600_000).toISOString(), condition: 'sunny' as const, temperature: 60 + i, templow: null, ...(i === 3 ? { rain: 30 } : {}),
    }));
    const ahead = hoursAhead(hours, at.getTime(), at);
    expect(ahead.length).toBe(8);
    expect(ahead[0]).toEqual({ at: '2026-12-15T23:00:00.000Z', condition: 'sunny', temperature: 62 });
    expect(ahead[1]!.rain).toBe(30);
    expect(hoursAhead(hours, at.getTime() - 3 * 3_600_000, at)).toEqual([]);
  });

  test('detail takes only what the house gives, and the sun\'s next rise and set', () => {
    const state = { entity_id: 'weather.home', state: 'sunny', attributes: { apparent_temperature: 70, humidity: 45.4, wind_speed: 6, wind_speed_unit: 'mph', uv_index: 4, pressure: 30 } } as unknown as HAState;
    const sun = { entity_id: 'sun.sun', state: 'above_horizon', attributes: { next_rising: '2026-12-16T13:10:00+00:00', next_setting: '2026-12-15T23:21:00+00:00' } } as unknown as HAState;
    expect(readingDetail(state, sun)).toEqual({ feels_like: 70, humidity: 45, wind: 6, wind_unit: 'mph', uv: 4, sunrise: '2026-12-16T13:10:00.000Z', sunset: '2026-12-15T23:21:00.000Z' });
    expect(readingDetail(undefined, undefined)).toEqual({});
  });
});
