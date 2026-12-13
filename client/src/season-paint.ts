/**
 * The house season on the page: read from the `data-theme` the server stamped
 * into the served document, and painted back onto it whenever a read brings a
 * new one (the portal's session, the wall's panel).
 */
import { useEffect } from 'react';
import { BASE_SEASON, seasonOfTheme, type SeasonPayload } from '../../shared/christmas.ts';

/** The season the served document was painted in; Everyday when it carries none the client knows. */
export function seasonFromDocument(): SeasonPayload {
  if (typeof document === 'undefined') return BASE_SEASON;
  return seasonOfTheme(document.documentElement.dataset.theme) ?? BASE_SEASON;
}

/** Paint the season's theme onto <html data-theme>; null leaves the page as it is. */
export function usePaintedSeason(season: SeasonPayload | null): void {
  useEffect(() => {
    if (!season || typeof document === 'undefined') return;
    document.documentElement.dataset.theme = season.theme;
  }, [season?.theme]);
}
