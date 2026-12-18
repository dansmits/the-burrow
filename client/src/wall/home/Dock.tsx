import { LookGlyph } from '../look/LookGlyph.tsx';
import { WALL_DOCK, type WallDoor } from '../contract.ts';

/** The dock: three big doors sharing the row, left to right, each with a word label (ISC-28). */
export function Dock({ onDoor }: { onDoor: (door: WallDoor) => void }) {
  return (
    <nav className="wall-dock" data-wall-card="dock" aria-label="The wall's doors">
      {WALL_DOCK.map((door) => (
        <div key={door.id} className="wall-door-slot">
          <button type="button" className="wall-door" data-wall-door={door.id} onClick={() => onDoor(door.id)}>
            <LookGlyph name={door.id} on="ground" size={68} />
            <span className="wall-door-words"><b>{door.label}</b><span>{door.sub}</span></span>
          </button>
        </div>
      ))}
    </nav>
  );
}
