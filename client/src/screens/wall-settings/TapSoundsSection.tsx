/**
 * The parents' wall settings, TAP SOUNDS (approved mockup
 * var/mockup-tap-sounds.html, 2026-12-15): whether a press on the kitchen wall
 * makes a sound, which sound, and whether the wall keeps quiet in the night
 * hours (server/modules/map/sounds.ts). Every tap saves at once, and the wall
 * picks the change up at its next read. Hear it plays the sound here, on the
 * phone, so a parent can choose without walking to the kitchen.
 */
import { useEffect, useState } from 'react';
import { call } from '../../api.ts';
import { seasonOfTheme } from '../../../../shared/christmas.ts';
import { HOUSE_THEME_OPTIONS } from '../../../../shared/themes.ts';
import { LOOK_VOICE, playTap, voiceFor, type TapSettings, type TapVoice } from '../../wall/sound.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.ts';
import './night-hours.css';
import './house-section.css';
import './tap-sounds-section.css';

export const READY: boolean = true;

export const SOUNDS_PATH = '/api/m/map/sounds';
const HUB = '/wall-settings';

type Sound = Exclude<TapVoice, 'off'>;

/** Each sound's name, and whose it is. */
export const SOUND_NAMES: Readonly<Record<Sound, { name: string; whose: string }>> = {
  click: { name: 'Click', whose: 'Soft and dry' },
  hud: { name: 'Chirp', whose: 'Workshop’s beep' },
  yard: { name: 'Pop', whose: 'Backyard’s pop' },
  chime: { name: 'Bell', whose: 'Briar Rose’s; plays a tune' },
};

/** "Now: Bell, for Briar Rose": what Match the look sounds like in the look the house wears today. */
export function matchWords(theme: string | undefined): string {
  const season = seasonOfTheme(theme);
  const look = HOUSE_THEME_OPTIONS.find((option) => option.id === season?.name)?.name ?? 'Everyday';
  const voice = LOOK_VOICE[season?.name ?? ''];
  const sound: Sound = voice && voice !== 'off' ? voice : 'click';
  return `Now: ${SOUND_NAMES[sound].name}, for ${look}`;
}

const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');

function Toggle({ on, label, onFlip }: { on: boolean; label: string; onFlip: () => void }) {
  return <button type="button" className="snd-toggle" role="switch" aria-checked={on} aria-label={label} onClick={onFlip} />;
}

export function TapSoundsSection({ go }: WallSettingsSectionProps) {
  const [sounds, setSounds] = useState<TapSettings | null>(null);
  const [problem, setProblem] = useState('');
  const theme = typeof document === 'undefined' ? undefined : document.documentElement.dataset.theme;

  useEffect(() => {
    let live = true;
    call<TapSettings>(SOUNDS_PATH).then((page) => { if (live) setSounds(page); }, (error) => { if (live) setProblem(problemOf(error)); });
    return () => { live = false; };
  }, []);

  // Shown at once, then the server's answer; a refusal puts the page back as the server has it.
  async function change(next: Partial<TapSettings>) {
    if (!sounds) return;
    setProblem('');
    setSounds({ ...sounds, ...next });
    try {
      setSounds(await call<TapSettings>(SOUNDS_PATH, { method: 'PUT', body: JSON.stringify(next) }));
    } catch (error) {
      setProblem(problemOf(error));
      try { setSounds(await call<TapSettings>(SOUNDS_PATH)); } catch { /* the problem line already says so */ }
    }
  }

  const choices: { id: TapSettings['voice']; name: string; words: string }[] = [
    { id: 'look', name: 'Match the look', words: matchWords(theme) },
    ...(Object.keys(SOUND_NAMES) as Sound[]).map((id) => ({ id, name: SOUND_NAMES[id].name, words: SOUND_NAMES[id].whose })),
  ];

  return (
    <section className={sounds && !sounds.on ? 'wall-settings house-set snd-off' : 'wall-settings house-set'} aria-label="Tap sounds">
      <div className="night-bar">
        <button type="button" className="night-back" onClick={() => go(HUB)}>Back</button>
        <div className="night-title"><h1>Tap sounds</h1><p>a sound on each press</p></div>
      </div>
      {problem ? <p className="night-problem" role="alert">{problem}</p> : null}
      {!sounds ? (problem ? null : <p className="night-loading">Reading the tap sounds…</p>) : (
        <>
          <div className="night-card house-set-card">
            <div className="snd-switch"><b>Sounds on the wall</b><Toggle on={sounds.on} label="Sounds on the wall" onFlip={() => void change({ on: !sounds.on })} /></div>
            <p className="house-set-note">{sounds.on
              ? 'A short, quiet sound each time a button on the wall is pressed.'
              : 'The wall is silent when pressed. Timers, the intercom and music still sound.'}</p>
          </div>
          <div className="night-card house-set-card">
            <h2 className="house-set-h" id="snd-which">Which sound</h2>
            <ul className="snd-list" role="radiogroup" aria-labelledby="snd-which">
              {choices.map((choice) => (
                <li className="snd-pick" key={choice.id} data-sound={choice.id}>
                  <button type="button" className="snd-radio" role="radio" aria-checked={sounds.voice === choice.id} aria-label={choice.name}
                    onClick={() => { if (sounds.voice !== choice.id) void change({ voice: choice.id }); }} />
                  <span className="snd-words"><b>{choice.name}</b><span>{choice.words}</span></span>
                  <button type="button" className="house-set-btn" aria-label={`Hear ${choice.name}`}
                    onClick={() => playTap(choice.id === 'look' ? voiceFor(theme, null) : choice.id)}>Hear it</button>
                </li>
              ))}
            </ul>
          </div>
          <div className="night-card house-set-card snd-night">
            <div className="snd-switch"><b>Quiet at night</b><Toggle on={sounds.quiet_at_night} label="Quiet at night" onFlip={() => void change({ quiet_at_night: !sounds.quiet_at_night })} /></div>
            <p className="house-set-note">No tap sounds during the night hours set in Wall settings → Night hours.</p>
          </div>
          <p className="snd-ground">Every choice saves as you tap. Hear it plays the sound on this phone.</p>
        </>
      )}
    </section>
  );
}
