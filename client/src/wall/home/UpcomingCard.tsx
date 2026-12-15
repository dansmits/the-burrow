import type { CSSProperties } from 'react';
import type { CalendarCountdown, CalendarDayView } from '../../api.ts';
import { CountdownLine } from '../countdowns/CountdownLine.tsx';
import { eventMark, upcomingCard } from './upcoming.ts';
import type { WallPlaceId } from './places.ts';

/**
 * UPCOMING EVENTS on the home board, in the tall middle column (approved
 * mockup var/mockup-wall-next.html, frame A): the days after today grouped by
 * day, each event with its calendar's colour, its time and its title, as many
 * as fit (upcoming.ts), then a line that opens THE DAY for the rest. The
 * nearest countdown sits at its foot. Nothing here scrolls.
 */
export function UpcomingCard({
  calendar,
  countdowns,
  now,
  places = [],
  onWeek,
}: {
  calendar: CalendarDayView | null | undefined;
  countdowns?: CalendarCountdown[];
  now: Date;
  places?: readonly WallPlaceId[];
  /** Open THE DAY, where the whole week is. */
  onWeek?: () => void;
}) {
  const upcoming = calendar?.upcoming;
  const model = upcoming ? upcomingCard(upcoming.events, upcoming.from) : null;
  const countdown = places.includes('countdown');
  return (
    <section className="wall-card wall-upcoming" data-wall-card="upcoming" aria-label="Upcoming events">
      <h2 className="wall-label">Upcoming events <em>next 7 days</em></h2>
      <div className="wall-up-rows">
        {!upcoming ? <p className="wall-up-none">The week ahead is not on the wall yet</p>
          : model!.total === 0 ? <p className="wall-up-none">Nothing on the calendar this week</p>
            : model!.rows.map((row) => row.kind === 'day'
              ? <p key={`d-${row.day}`} className="wall-up-day" data-up-day={row.day}>{row.words}</p>
              : (
                <div key={`e-${row.event.id}`} className="wall-up-ev" data-up-event={row.event.id}>
                  <i className="wall-up-mark" aria-hidden="true" style={{ '--mark': eventMark(row.event) } as CSSProperties} />
                  <time>{row.event.all_day ? 'All day' : row.event.start_label}</time>
                  <b>
                    <span className="wall-up-title">{row.event.title}</span>
                    {row.event.calendar ? <small>{row.event.calendar.name}</small> : null}
                  </b>
                </div>
              ))}
      </div>
      {model && model.total > 0 ? (
        <button type="button" className="wall-up-more" onClick={() => onWeek?.()}>
          {model.more > 0 ? `+${model.more} more this week · open the week` : 'Open the week'}
        </button>
      ) : null}
      {countdown
        ? <div className="wall-place" data-place="countdown"><CountdownLine countdowns={countdowns} now={now} /></div>
        : <p className="wall-up-foot">Tap THE DAY for the month</p>}
    </section>
  );
}
