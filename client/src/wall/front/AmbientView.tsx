/**
 * The ambient screen (approved mockup var/mockup-ambient.html, 2026-12-14):
 * what the wall shows after five quiet minutes, in place of The Daily Burrow.
 *
 * - The day's "On this day" still photographs, full screen, each shown whole
 *   over a soft blurred copy of itself, cross-fading every AMBIENT_PHOTO_MS
 *   and drifting slowly (only under prefers-reduced-motion: no-preference).
 *   A day with none shows the theme's own ground instead.
 * - The clock and date, bottom left, with the photograph's caption under them.
 *   The caption is the one control: a tap on it opens the album at that photo.
 * - The weather, top right.
 * - The glance card, bottom right: one thing from the board at a time
 *   (ambient.ts). A running timer takes the card over until it is done.
 *
 * Every colour is the look's own token; a look may add a frame in CSS alone
 * (wall-ambient.css). Every word is 20 px or more.
 */
import { usePackPicture } from '../look/pack.ts';
import { LookGlyph } from '../look/LookGlyph.tsx';
import type { GlyphName } from '../look/glyphs.ts';
import { useEffect, useState, type CSSProperties } from 'react';
import type { PensieveSlide } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { houseDay } from '../home/header.ts';
import { currentWeather, forecastFor } from '../weather/sky.ts';
import { NoteSheet } from '../note/NoteSheet.tsx';
import { KitPicture } from '../kit/KitPicture.tsx';
import type { KitLists } from '../kit/kit.ts';
import type { TimerFront } from '../timers/Timers.tsx';
import { useFrontTimersRunning } from './timers-read.ts';
import { DRIFT_MS, DRIFT_SPOTS, GLANCE_MS, glanceAt, glances, isEvening, type Glance } from './ambient.ts';
import { agoWords, frontClock, frontDate, inWords } from './front.ts';
import './wall-ambient.css';

export type AmbientPhoto = { shown: PensieveSlide | null; previous: PensieveSlide | null };

export type AmbientViewProps = {
  panel: WallPanel | null;
  now: Date;
  /** The words the shell shows while it has lost the house, or null. */
  lost: string | null;
  photo: AmbientPhoto;
  /**
   * The running timers, soonest first; left out, the view reads them live from the timers' feed in one small leaf
   * (LiveGlance), so only the card draws again each second.
   */
  timers?: readonly TimerFront[];
  /** A touch is taking the screen down: it fades and still catches the finger. */
  leaving?: boolean;
  onOpen: (src: string) => void;
  onPhotoFailed?: (src: string) => void;
  kit?: KitLists;
};

/** One photograph: shown whole, over a blurred copy of itself that fills the screen. */
function Photo({ slide, coming, evening, onFailed }: { slide: PensieveSlide; coming: boolean; evening: boolean; onFailed?: (src: string) => void }) {
  return (
    <div className="wall-amb-photo" data-amb-photo={coming ? 'coming' : 'under'} data-evening={evening ? 'true' : undefined}>
      <img className="wall-amb-blur" src={slide.src} alt="" aria-hidden="true" draggable={false} />
      <img className="wall-amb-fit" src={slide.src} alt="" draggable={false} onError={() => onFailed?.(slide.src)} />
    </div>
  );
}

function Weather({ panel, now, lost, kit }: { panel: WallPanel | null; now: Date; lost: string | null; kit?: KitLists }) {
  const sky = lost ? null : currentWeather(panel?.blocks?.map?.weather, now);
  if (!sky) return null;
  const today = forecastFor(panel?.blocks?.map?.weather, houseDay(now), now);
  const range = [today?.high ? `high ${today.high}` : null, today?.low ? `low ${today.low}` : null].filter(Boolean).join(', ');
  return (
    <div className="wall-amb-wx" data-amb="weather">
      <KitPicture place="wx" name={sky.mark} on="ground" size={76} kit={kit} />
      <div>
        {sky.temperature ? <b>{sky.temperature}</b> : null}
        <span>{[sky.kind === 'old' ? `${sky.word}, ${sky.age}` : sky.word, range].filter(Boolean).join(' · ')}</span>
      </div>
    </div>
  );
}

const KICK: Record<Glance['kind'], string> = {
  next: 'Up next', dinner: 'Tonight’s dinner', countdown: 'Counting down', note: 'The note', tasks: 'Today’s tasks', quiet: 'At home',
};
const MARK: Partial<Record<Glance['kind'], GlyphName>> = { dinner: 'dinner', countdown: 'countdown', note: 'note' };

function GlanceBody({ glance }: { glance: Glance }) {
  const mark = MARK[glance.kind];
  const kick = glance.kind === 'next' ? `${glance.now ? 'Now' : KICK.next}${glance.time ? ` · ${glance.time}` : ''}` : KICK[glance.kind];
  return (
    <div className="wall-amb-item" data-amb-glance={glance.kind}>
      <div className="wall-amb-k">{mark ? <LookGlyph name={mark} on="card" size={34} /> : null}{kick}</div>
      {glance.kind === 'next' ? (
        <>
          <div className="wall-amb-t">{glance.title}</div>
          {glance.then ? <div className="wall-amb-s">Then: {glance.then}</div> : null}
        </>
      ) : glance.kind === 'dinner' ? (
        <div className="wall-amb-t">{glance.dish}</div>
      ) : glance.kind === 'countdown' ? (
        <>
          <div className="wall-amb-t">{glance.countdown.days_left >= 1 ? `${glance.countdown.label} in ${glance.countdown.words}` : `${glance.countdown.label}: ${glance.countdown.words}`}</div>
        </>
      ) : glance.kind === 'note' ? (
        <div className="wall-amb-note" role="img" aria-label="The family’s note"><NoteSheet strokes={glance.strokes} className="wall-amb-ink" /></div>
      ) : glance.kind === 'tasks' ? (
        <div className="wall-amb-rings" data-count={glance.rings.length}>
          {glance.rings.map((ring) => (
            <div key={ring.id} className="wall-amb-ring" data-done={ring.finished ? 'true' : 'false'}>
              <i style={{ '--p': ring.finished ? 100 : ring.pct } as CSSProperties} aria-hidden="true"><span>{ring.finished ? '✓' : ring.initial}</span></i>
              <div><b>{ring.name}</b><em>{ring.words}</em></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="wall-amb-t">Nothing else on the board today</div>
      )}
    </div>
  );
}

function TimerBody({ running }: { running: readonly TimerFront[] }) {
  const timer = running[0]!;
  return (
    <div className="wall-amb-item" data-amb-glance="timer" data-front-timer={timer.id}>
      <div className="wall-amb-k"><LookGlyph name="timer" on="card" size={34} />Timer · {timer.label}</div>
      <div className="wall-amb-count">{timer.clock}<small>left</small></div>
      <div className="wall-amb-bar" aria-hidden="true"><i style={{ '--p': timer.share } as CSSProperties} /></div>
      {running.length > 1 ? <div className="wall-amb-s">{`+${running.length - 1} more running`}</div> : null}
    </div>
  );
}

/** The glance card: a running timer while there is one, otherwise the board's things in turn. */
function GlanceCard({ list, running }: { list: readonly Glance[]; running: readonly TimerFront[] }) {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (list.length < 2) return undefined;
    const every = window.setInterval(() => setTurn((n) => n + 1), GLANCE_MS);
    return () => window.clearInterval(every);
  }, [list.length]);
  if (running.length) {
    return <div className="wall-amb-glance" data-amb="glance" data-urgent="true"><TimerBody running={running} /></div>;
  }
  const { glance, index } = glanceAt(list, turn);
  return (
    <div className="wall-amb-glance" data-amb="glance">
      <GlanceBody key={`${index}:${glance.kind}`} glance={glance} />
      {list.length > 1 ? (
        <div className="wall-amb-dots" aria-hidden="true">{list.map((item, at) => <i key={`${at}:${item.kind}`} data-on={at === index ? 'true' : undefined} />)}</div>
      ) : null}
    </div>
  );
}

/** The leaf that reads the timers live, so the rest of the screen is not drawn again every second a timer runs. */
function LiveGlanceCard({ list }: { list: readonly Glance[] }) {
  return <GlanceCard list={list} running={useFrontTimersRunning()} />;
}

export function AmbientView({ panel, now, lost, photo, timers, leaving = false, onOpen, onPhotoFailed, kit }: AmbientViewProps) {
  const clock = frontClock(now);
  const evening = isEvening(now);
  const list = glances(panel, now, lost);
  const shown = photo.shown;
  const caption = shown
    ? { who: shown.people.length ? inWords(shown.people) : null, when: [String(shown.year), agoWords(shown.year, now), shown.place].filter(Boolean).join(' · ') }
    : null;

  // The words move a few pixels every few minutes, so no line stands in one place on the screen all day.
  const [drift, setDrift] = useState(0);
  useEffect(() => {
    const every = window.setInterval(() => setDrift((n) => (n + 1) % DRIFT_SPOTS.length), DRIFT_MS);
    return () => window.clearInterval(every);
  }, []);
  const [dx, dy] = DRIFT_SPOTS[drift]!;
  // A worn look pack's own ground for the quiet screen, when no photo is shown (docs/LOOK-PACKS.md).
  const ambientGround = usePackPicture('background.ambient');

  return (
    <div
      className="wall-amb"
      data-front="layer"
      data-amb-photos={shown ? 'true' : 'false'}
      data-front-leaving={leaving ? 'true' : undefined}
      role="region"
      aria-label="The family’s ambient screen"
    >
      {shown ? (
        <>
          {photo.previous && photo.previous.src !== shown.src ? <Photo key={photo.previous.src} slide={photo.previous} coming={false} evening={evening} /> : null}
          <Photo key={shown.src} slide={shown} coming evening={evening} onFailed={onPhotoFailed} />
        </>
      ) : (
        <div className="wall-amb-ground" data-amb="ground" style={ambientGround ? { background: `center / cover no-repeat url("${ambientGround}")` } : undefined} />
      )}
      <div className="wall-amb-scrim" aria-hidden="true" />
      <div className="wall-amb-frame" aria-hidden="true" />

      <div className="wall-amb-layer" style={{ transform: `translate(${dx}px, ${dy}px)` }}>
        <div className="wall-amb-hint">Touch anywhere for the board</div>
        <Weather panel={panel} now={now} lost={lost} kit={kit} />

        <div className="wall-amb-clock" data-amb="clock">
          <div className="wall-amb-time">{clock.time}<small>{clock.half}</small></div>
          <div className="wall-amb-date">{frontDate(now)}</div>
          {shown && caption ? (
            <button type="button" className="wall-amb-cap" data-front-lead="" data-photo-open="" onClick={() => onOpen(shown.src)} aria-label={`Open this photo in the album: ${[caption.who, caption.when].filter(Boolean).join(', ')}`}>
              {caption.who ? <b>{caption.who}</b> : null}
              <span>On this day · {caption.when}</span>
              <i aria-hidden="true">›</i>
            </button>
          ) : (
            <div className="wall-amb-cap wall-amb-cap-none">{lost ?? 'No family photos from this day yet'}</div>
          )}
        </div>

        {timers ? <GlanceCard list={list} running={timers} /> : <LiveGlanceCard list={list} />}
      </div>
    </div>
  );
}
