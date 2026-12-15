import type { ReactNode } from 'react';
import { LookGlyph } from '../look/LookGlyph.tsx';
import { WALL_DOCK, type WallDoor } from '../contract.ts';


/**
 * The dock: four big doors, left to right, each with a word label (ISC-28).
 * The third is Pat's own button, which the pat lane draws; the dock gives it
 * its slot and its wider share of the row.
 */
export function Dock({ onDoor, pat }: { onDoor: (door: WallDoor) => void; pat: ReactNode }) {
  return (
    <nav className="wall-dock" data-wall-card="dock" aria-label="The wall's doors">
      {WALL_DOCK.map((door) => door.id === 'pat'
        ? <div key={door.id} className="wall-door-slot wall-door-slot-pat">{pat}</div>
        : (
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
