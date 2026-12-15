import type { ReactNode } from 'react';
import type { WallDoor, WallPanel } from '../contract.ts';
import { usePensieveTurn, wallSlides } from '../../screens/PensieveWall.tsx';
import { WallHeader } from './WallHeader.tsx';
import { TodayCard } from './TodayCard.tsx';
import { MusicCard } from './MusicCard.tsx';
import { TasksCard } from './TasksCard.tsx';
import { PhotoCard } from './PhotoCard.tsx';
import { UpcomingCard } from './UpcomingCard.tsx';
import { Dock } from './Dock.tsx';
import { wallPlacesOn, wallPlacesToday, WallPlacesShown, type WallPlaceId } from './places.ts';
import { NoteSlip } from '../note/NoteSlip.tsx';
import { DinnerLine } from '../dinner/DinnerLine.tsx';
import { houseDay } from './header.ts';
import { wallTitleFor } from '../../house-memory.ts';
import '../wall-places.css';

/**
 * The home board: the approved mockup (design/wall-home-mockup.html) carrying
 * the family's live GET /api/panel answer. Header, Today, Music, Upcoming
 * events, the photo, Tasks (moved from the middle on 2026-12-15), and the dock, each in the mockup's
 * place and size on the 1920 by 1080 stage. Nothing on it scrolls.
 *
 * The board's new places (places.ts, run ISA wall-kit): the
 * weather and the Timer control in the header, the faces and the dinner on
 * Today, the balances and a countdown on Tasks, and the family's note pinned
 * beside the photo. Each is drawn only while its lane is on, and the dinner
 * only on a day that has one, the faces only once a face is chosen, the
 * countdown only on a day with one to come (wallPlacesToday); the shell names those that are
 * in the stage's `data-places`, and wall-places.css makes room for them only
 * then. The Today card reads them from WallPlacesShown.
 */
export function HomeBoard({
  panel,
  now,
  lost,
  music,
  onDoor,
  onRing,
  onMemories,
  onNote,
  under = false,
  pat,
  places = wallPlacesOn(),
  onChanged,
}: {
  panel: WallPanel | null;
  now: Date;
  lost: string | null;
  music: { busy: boolean; problem: string; onMedia: (entityId: string, action: 'play' | 'pause') => void };
  onDoor: (door: WallDoor) => void;
  onRing: (id: string) => void;
  /** Open the memories viewer on the photo at this address. */
  onMemories?: (src: string) => void;
  /** Open the family's note board full screen (the note place). */
  onNote?: () => void;
  /** True while the memories viewer covers the board: it stays mounted, hidden and inert. */
  under?: boolean;
  pat: ReactNode;
  /** The places that are on: every lane's switch, unless a test names them. */
  places?: readonly WallPlaceId[];
  /** Something on the board wrote to the house (a dinner): read the panel again now. */
  onChanged?: () => void;
}) {
  const blocks = panel?.blocks;
  const turn = usePensieveTurn(wallSlides(blocks?.pensieve).length);
  const day = houseDay(now);
  // While the grocery lane is on its dinner line is drawn, set or not (the dinner week, 2026-12-15).
  const dinner = blocks?.grocery ? blocks.grocery.dinner ?? [] : undefined;
  const shown = wallPlacesToday(places, dinner, day, blocks?.map?.weather, now, blocks?.pensieve?.people, blocks?.calendar?.countdowns);
  return (
    <WallPlacesShown.Provider value={shown}>
    <div className="wall-home" inert={under}>
      <WallHeader now={now} lost={lost} weather={blocks?.map?.weather} places={shown} title={wallTitleFor(panel)} />
      <TodayCard calendar={blocks?.calendar} now={now} />
      {shown.includes('dinner') ? <div className="wall-place" data-place="dinner"><DinnerLine dinner={dinner} day={day} onChanged={onChanged} /></div> : null}
      <MusicCard map={blocks?.map} busy={music.busy} problem={music.problem} onMedia={music.onMedia} />
      <UpcomingCard calendar={blocks?.calendar} countdowns={blocks?.calendar?.countdowns} now={now} places={shown} onWeek={() => onDoor('day')} />
      <TasksCard board={blocks?.tasks} onRing={onRing} places={shown} />
      {shown.includes('note') ? <div className="wall-place" data-place="note"><NoteSlip note={blocks?.owlery?.note} onOpen={() => onNote?.()} /></div> : null}
      <PhotoCard block={blocks?.pensieve} index={turn} onOpen={onMemories} />
      <Dock onDoor={onDoor} pat={pat} />
    </div>
    </WallPlacesShown.Provider>
  );
}
