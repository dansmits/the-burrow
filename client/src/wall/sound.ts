/**
 * The wall's tap sounds (feat/wall-sounds): a short sound each time a button
 * on the kitchen wall is pressed, in the voice of the look the house wears.
 *
 *   click — every everyday and seasonal look: a soft, dry click.
 *   hud   — Workshop: a quick rising holographic chirp, a lab display answering.
 *   yard  — Backyard: a bouncy cartoon pop.
 *   chime — Briar Rose (fairytale): a music-box tine with a fairy-dust sparkle.
 *           Each tap is the next note of a short pentatonic phrase, so a run of
 *           taps plays a little tune; after a pause it starts the phrase again.
 *
 * Every sound is synthesized here with the Web Audio API — no recordings, so
 * nothing in the repository is anyone else's sound. Each is under a fifth of a
 * second and quiet, so a tap never talks over the music on the speaker.
 *
 * The browser only lets a page make sound after a gesture; a tap IS that
 * gesture, so the audio context is made on the first one and kept.
 * A parent sets them in Settings › The screen › Tap sounds (server/modules/map/sounds.ts):
 * on or off, the look's own sound or one pinned sound, and quiet in the night
 * hours. That choice reaches the wall on the Map's panel block (`wallVoice`).
 * `localStorage['burrow.wall.sounds'] = 'off'` still silences one wall by itself.
 */

export type TapVoice = 'click' | 'hud' | 'yard' | 'chime' | 'off';

const STORE = 'burrow.wall.sounds';

/** The voice each look taps in; a look not named here clicks. */
export const LOOK_VOICE: Readonly<Record<string, TapVoice>> = {
  workshop: 'hud',
  backyard: 'yard',
  fairytale: 'chime',
};

/** The voice for the theme word on `<html data-theme>`, or silence when the house turned sounds off. */
export function voiceFor(theme: string | undefined, stored: string | null): TapVoice {
  if (stored === 'off') return 'off';
  if (stored === 'click' || stored === 'hud' || stored === 'yard' || stored === 'chime') return stored;
  return LOOK_VOICE[theme ?? ''] ?? 'click';
}

/** The house's choice, as the Map's panel block carries it (`tap_sounds`). */
export type TapSettings = { on: boolean; voice: 'look' | Exclude<TapVoice, 'off'>; quiet_at_night: boolean };

/**
 * The voice for one press: this wall's own silence first, then the house's
 * choice (off, or quiet in the night hours), then a voice pinned on this wall
 * or by the house, then the look's own. A wall with no choice yet sounds as
 * it always has.
 */
export function wallVoice(theme: string | undefined, stored: string | null, settings: TapSettings | undefined, night: boolean): TapVoice {
  if (stored === 'off') return 'off';
  if (settings && !settings.on) return 'off';
  if (settings?.quiet_at_night && night) return 'off';
  const pinned = settings && settings.voice !== 'look' ? settings.voice : null;
  return voiceFor(theme, stored ?? pinned);
}

/** What counts as a press: a real button or something that says it is one, not a disabled one. */
export const PRESSABLE = 'button:not(:disabled), [role="button"]:not([aria-disabled="true"]), a[href], input[type="checkbox"], input[type="radio"]';

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }
  return ctx;
}

/**
 * Briar Rose's phrase: G major pentatonic, rising and falling back (G5 B5 D6
 * E6 D6 B5). Pentatonic so any two neighbouring taps sound sweet together, and
 * an arc, not a melody anyone owns.
 */
export const BRIAR_PHRASE = [783.99, 987.77, 1174.66, 1318.51, 1174.66, 987.77] as const;

/** A pause this long (ms) starts the phrase again from its first note. */
export const PHRASE_RESET_MS = 1500;

/** One sound in a tap: an enveloped oscillator, or a burst of filtered noise. */
export type TapPart =
  | { kind: 'tone'; type: OscillatorType; from: number; to: number; at: number; length: number; level: number }
  | { kind: 'tick'; at: number; length: number; freq: number; level: number };

/**
 * Briar Rose's tap on one note: a music-box tine (the note, ringing), the
 * tine's own bright inharmonic ping at the pluck, two grace sparkles an octave
 * and a twelfth above, and a breath of high shimmer. Quiet, and gone in a
 * third of a second.
 */
export function briarTap(note: number): TapPart[] {
  return [
    { kind: 'tone', type: 'sine', from: note, to: note, at: 0, length: 0.34, level: 0.075 },
    { kind: 'tone', type: 'sine', from: note * 2, to: note * 2, at: 0, length: 0.16, level: 0.02 },
    { kind: 'tone', type: 'sine', from: note * 6.27, to: note * 6.27, at: 0, length: 0.035, level: 0.012 },
    { kind: 'tone', type: 'triangle', from: note * 2, to: note * 2.01, at: 0.035, length: 0.09, level: 0.016 },
    { kind: 'tone', type: 'triangle', from: note * 3, to: note * 3.02, at: 0.07, length: 0.08, level: 0.011 },
    { kind: 'tick', at: 0.01, length: 0.06, freq: 7200, level: 0.05 },
  ];
}

let phraseStep = 0;
let lastTapAt = -Infinity;

/** The note for a tap at `nowMs`: the phrase's next one, or its first after a pause. */
export function nextBriarNote(nowMs: number): number {
  if (nowMs - lastTapAt > PHRASE_RESET_MS) phraseStep = 0;
  lastTapAt = nowMs;
  const note = BRIAR_PHRASE[phraseStep % BRIAR_PHRASE.length]!;
  phraseStep += 1;
  return note;
}

/** One enveloped oscillator: attack in 3 ms, then an exponential fall to silence. */
function tone(a: AudioContext, out: AudioNode, type: OscillatorType, from: number, to: number, start: number, length: number, level: number): void {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** A burst of filtered noise: the "tick" of a physical switch. */
function tick(a: AudioContext, out: AudioNode, start: number, length: number, freq: number, level: number): void {
  const frames = Math.max(1, Math.floor(a.sampleRate * length));
  const buffer = a.createBuffer(1, frames, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 3;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 1.2;
  const gain = a.createGain();
  gain.gain.value = level;
  src.connect(filter).connect(gain).connect(out);
  src.start(start);
}

/** Play one tap in a voice. Never throws: a wall with no audio is a quiet wall. */
export function playTap(voice: TapVoice): void {
  if (voice === 'off') return;
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') void a.resume().catch(() => undefined);
  const t = a.currentTime + 0.005;
  const out = a.createGain();
  out.gain.value = 0.5;
  out.connect(a.destination);
  try {
    if (voice === 'click') {
      tick(a, out, t, 0.012, 3200, 0.35);
      tone(a, out, 'sine', 1900, 1500, t, 0.03, 0.06);
    } else if (voice === 'hud') {
      tone(a, out, 'sine', 1250, 2500, t, 0.06, 0.09);
      tone(a, out, 'triangle', 2500, 3300, t + 0.045, 0.07, 0.05);
      tone(a, out, 'sine', 5000, 5200, t + 0.05, 0.09, 0.015);
      tick(a, out, t, 0.006, 6000, 0.08);
    } else if (voice === 'yard') {
      tone(a, out, 'sine', 820, 330, t, 0.11, 0.16);
      tone(a, out, 'sine', 460, 610, t + 0.09, 0.07, 0.07);
      tick(a, out, t, 0.008, 1400, 0.12);
    } else if (voice === 'chime') {
      for (const part of briarTap(nextBriarNote(performance.now()))) {
        if (part.kind === 'tone') tone(a, out, part.type, part.from, part.to, t + part.at, part.length, part.level);
        else tick(a, out, t + part.at, part.length, part.freq, part.level);
      }
    }
  } catch {
    // A browser that refuses one node refuses quietly.
  }
}

function stored(): string | null {
  try {
    return globalThis.localStorage?.getItem(STORE) ?? null;
  } catch {
    return null;
  }
}

/**
 * Listen for presses on the wall and answer each with the look's tap. One
 * capturing listener on the document, so every button on every card and
 * sheet sounds without each component knowing. `house` is read at each
 * press, so a new choice or the turn of the night needs no reinstall.
 * Returns the uninstall.
 */
export function installTapSounds(
  doc: Document = document,
  house: () => { settings: TapSettings | undefined; night: boolean } = () => ({ settings: undefined, night: false }),
): () => void {
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const target = event.target instanceof Element ? event.target.closest(PRESSABLE) : null;
    if (!target) return;
    const { settings, night } = house();
    playTap(wallVoice(doc.documentElement.dataset.theme, stored(), settings, night));
  };
  doc.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  return () => doc.removeEventListener('pointerdown', onDown, { capture: true });
}

/**
 * A done timer's alarm on the wall itself (server/modules/map/timers.ts): three
 * bright bell notes, played again by the done card every couple of seconds
 * until someone taps STOP or the ring length runs out. Not a tap sound, so the
 * tap sounds' off switch and night quiet do not silence it: a timer always
 * rings. Never throws.
 */
export function playAlarm(): void {
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') void a.resume().catch(() => undefined);
  const t = a.currentTime + 0.01;
  const out = a.createGain();
  out.gain.value = 0.9;
  out.connect(a.destination);
  try {
    for (const [at, note] of [[0, 1318.51], [0.28, 1046.5], [0.56, 1567.98]] as const) {
      tone(a, out, 'sine', note, note, t + at, 0.55, 0.4);
      tone(a, out, 'triangle', note * 2, note * 2, t + at, 0.2, 0.08);
    }
  } catch {
    // A browser that refuses one node refuses quietly.
  }
}
