import { useContext, useLayoutEffect, useRef } from 'react';
import { LookThemeContext, scriptLook } from '../look/LookGlyph.tsx';
import type { MapWeather } from '../../api.ts';
import { houseClock } from './header.ts';
import { houseShortDate } from '../timers/model.ts';
import { TimerPills } from '../timers/Timers.tsx';
import type { WallPlaceId } from './places.ts';
import { HeaderWeather } from '../weather/HeaderWeather.tsx';
import { IntercomButton, useIntercom } from '../intercom/Intercom.tsx';
import { HeaderRoomGate, useHeaderRoom } from '../weather/HeaderRoom.tsx';
import { TimerControl } from '../timer-start/TimerControl.tsx';
import { ListsButton, type ListsCounts } from '../lists/ListsSheet.tsx';

/** The header word as drawn: the house title in capitals, THE BURROW when there is none. */
export function wallTitleText(title?: string, script = false): string {
  const text = title?.trim() || 'The Burrow';
  // A script look writes the name as the family wrote it: a script face in capitals reads badly.
  return script ? text : text.toUpperCase();
}

/** The word the header row was laid out for: a wider title is scaled down to its width. */
const LAID_OUT_FOR = 'THE BURROW';
/** The smallest the title is drawn; a 12-character title of the widest letters lands just above it. */
const TITLE_FLOOR_PX = 28;

/** How much of its size a title keeps so it is no wider than LAID_OUT_FOR in the same face: 1 when it fits as is. */
export function titleScale(width: (text: string) => number, text: string): number {
  const own = width(text);
  if (!(own > 0)) return 1;
  return Math.min(1, width(LAID_OUT_FOR) / own);
}

/**
 * The header word, never wider than THE BURROW (the header row shares its width
 * with the pills, the date and the clock, which a wider word pushes off the stage).
 * Measured in the wall's own face once it has loaded, so the Mac and the Pi agree.
 */
function WallTitle({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      element.style.removeProperty('font-size');
      const style = getComputedStyle(element);
      const context = document.createElement('canvas').getContext('2d');
      if (!context) return;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const spacing = Number.parseFloat(style.letterSpacing) || 0;
      const width = (t: string) => context.measureText(t).width + spacing * Array.from(t).length;
      const scale = titleScale(width, text);
      if (scale < 1) element.style.fontSize = `${Math.max(TITLE_FLOOR_PX, Math.floor(Number.parseFloat(style.fontSize) * scale))}px`;
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [text]);
  return <span ref={ref} className="wall-word-title" data-wall-title="">{text}</span>;
}

export type WallHeaderProps = {
  now: Date;
  lost: string | null;
  /** The Map block's weather, for the weather place. */
  weather?: MapWeather;
  /** The board's places that are on. */
  places?: readonly WallPlaceId[];
  /** The house's wall title (branding.wallTitle); absent or blank, the wall says THE BURROW. */
  title?: string;
  /** The LISTS button's counts (approved mockup lists v1): what is left on Groceries, and the week's dinners. */
  lists?: ListsCounts;
  /** The sheet wrote to the house: read the panel again now, so the counts follow. */
  onChanged?: () => void;
};

/**
 * The home board's header: THE BURROW, the house's date and a large clock, in
 * the house's own zone (ISC-27). When the Burrow has not answered for five
 * minutes the line under the name says so in words (ISC-92); it clears on the
 * next good read. While timers run, or a finished one's quiet notice stands,
 * they sit between the name and the clock and the date shortens to make room
 * (run ISA F8, ISC-113, ISC-115, ISC-155).
 *
 * Two places wait on it (places.ts, run ISA wall-kit): the
 * Timer control after the timers (lane I) and the weather before the date
 * (lane D3). The weather shares the row with one running timer at most and
 * never with the quiet notice (weather/HeaderRoom.tsx, the rule agreed with the
 * timers' owner): with two or more running, or the notice standing, it steps
 * out and the header is laid out exactly as with no weather, the date beside
 * the clock and the timers' row at its full width. With the weather there and
 * one timer running, the date moves under THE BURROW, where the family's name
 * sits, so the timer keeps its room (the approved mockup's fullest header).
 * While the line under the name says the house is lost and the timers are in
 * the row, the weather gives its place to the timers too: the lost line holds
 * THE BURROW's corner, the date is back beside the clock, and with the
 * weather's 340 px gone too the row would be narrower than the quiet notice and
 * the count pill need (ISC-202's measure); the reading the wall holds then is
 * only the last the house sent. While those lanes are off the header is as it
 * was.
 *
 * The timers change every second while one runs. The header reads none of it:
 * the pills are their own leaf, and the two facts the header lays out by come
 * from HeaderRoomGate, so the header draws again only when one of those changes
 * or its own props do.
 */
const NO_LISTS: ListsCounts = { needs: 0, dinners: 0 };

export function WallHeader(props: WallHeaderProps) {
  return <HeaderRoomGate><WallHeaderRow {...props} /></HeaderRoomGate>;
}

function WallHeaderRow({ now, lost, weather, places = [], title, lists = NO_LISTS, onChanged }: WallHeaderProps) {
  const clock = houseClock(now);
  const script = scriptLook(useContext(LookThemeContext));
  const room = useHeaderRoom();
  const timers = room.timers;
  const weatherOn = places.includes('weather') && room.weather && !(lost && timers);
  // The intercom's CALL pill (approved mockup wall-next, frame D): only while the house has intercom rooms,
  // and not beside running timers or a lost notice, where the header has no room.
  const intercom = useIntercom();
  const callOn = intercom !== null && !timers && !lost;
  // LISTS is always in the row (approved mockup lists v1). With CALL and the weather both in the row the date moves
  // under the name, as it does beside running timers; beside the clock it is the short one whenever the row is full
  // (timers, CALL, or the TIMER control and the weather together), and the whole date otherwise.
  const dateUnder = weatherOn && !lost && (timers || callOn);
  const shortDate = timers || callOn || (places.includes('timer') && weatherOn);
  return (
    <header className="wall-header" data-wall-card="header">
      <div className="wall-word">
        <WallTitle text={wallTitleText(title, script)} />
        {lost
          ? <small className="wall-lost" role="alert"><span className="wall-lost-mark" aria-hidden="true">!</span>{lost}</small>
          : <small>{dateUnder ? clock.date : 'FAMILY PORTAL'}</small>}
      </div>
      {timers ? <TimerPills /> : null}
      {places.includes('timer') ? <div className="wall-place" data-place="timer"><TimerControl /></div> : null}
      {weatherOn ? <div className="wall-place" data-place="weather"><HeaderWeather weather={weather} now={now} /></div> : null}
      {/* LISTS (approved mockup lists v1, frame A): always here; 80 by 80 while timers run, so they keep their room. */}
      <ListsButton counts={lists} compact={!!timers} onChanged={onChanged} />
      {callOn ? <IntercomButton intercom={intercom} /> : null}
      <div className="wall-when">
        {dateUnder ? null : <div className="wall-date">{shortDate ? houseShortDate(now) : clock.date}</div>}
        <div className="wall-clock">{clock.time}<span>{clock.half}</span></div>
      </div>
    </header>
  );
}
