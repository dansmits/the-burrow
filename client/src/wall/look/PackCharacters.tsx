/**
 * A worn look pack's two characters on the home board (docs/LOOK-PACKS.md):
 * one over the photo card's top right corner, one peeking over the dock's top
 * edge. Pictures only: they never take a tap (the board under them does), and
 * each keeps inside its own box, so the stage never grows past 1920×1080.
 */
import { usePackPicture } from './pack.ts';
import './look-pack.css';

export function PackCharacters() {
  const corner = usePackPicture('character.corner');
  const dock = usePackPicture('character.dock');
  return (
    <>
      {corner ? <img className="wall-pack-corner" data-pack-slot="character.corner" src={corner} alt="" aria-hidden="true" draggable={false} /> : null}
      {dock ? <img className="wall-pack-dock" data-pack-slot="character.dock" src={dock} alt="" aria-hidden="true" draggable={false} /> : null}
    </>
  );
}
