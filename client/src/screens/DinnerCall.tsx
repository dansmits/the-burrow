import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { createDinnerCallControl, type DinnerCallState } from './dinner-call.ts';

/**
 * The parents' dinner call: one press, then a second to confirm, runs the
 * house's dinner script (server/modules/map/dinner.ts). It lived on the
 * Marauder's Map until the Map was retired; it now sits under Groceries,
 * beside the shopping for tonight's dinner.
 */
export function DinnerCallView({ ready, state = { phase: 'idle', message: '' }, onPress }: {
  ready: boolean;
  state?: DinnerCallState;
  onPress?: () => void;
}) {
  const label = ready && state.phase === 'armed' ? 'Tap again to call dinner'
    : ready && state.phase === 'sending' ? 'Calling dinner…' : 'Call dinner';
  return (
    <section className="dinner-call" aria-label="Dinner call">
      <button type="button" className="dinner-call-button" disabled={!ready || state.phase === 'sending'}
        aria-describedby="dinner-call-status" onClick={onPress}>{label}</button>
      <p id="dinner-call-status" role="status">{ready ? state.message : 'Not set up'}</p>
    </section>
  );
}

export function DinnerCall({ ready }: { ready: boolean }) {
  const [state, setState] = useState<DinnerCallState>({ phase: 'idle', message: '' });
  const control = useRef<ReturnType<typeof createDinnerCallControl> | null>(null);
  useEffect(() => {
    setState({ phase: 'idle', message: '' });
    if (!ready) return;
    const active = createDinnerCallControl({ send: api.callDinner, changed: setState });
    control.current = active;
    return () => { active.dispose(); control.current = null; };
  }, [ready]);
  return <DinnerCallView ready={ready} state={state} onPress={() => { void control.current?.press(); }} />;
}

/** The dinner call for a parent, or nothing for anyone else (the server decides who may call it). */
export function DinnerCallFor() {
  const [dinner, setDinner] = useState<{ ready: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    api.dinnerCall().then((answer) => { if (live) setDinner(answer.dinner); }).catch(() => { if (live) setDinner(null); });
    return () => { live = false; };
  }, []);
  return dinner ? <DinnerCall ready={dinner.ready} /> : null;
}
