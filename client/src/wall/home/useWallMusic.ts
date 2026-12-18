import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type WallMusicResult, type WallMusicState } from '../../api.ts';
import { WALL_START_READ_MS, WALL_START_WATCH_MS, wallMusicProblem, wallNextRead, wallStarted, wallStartFrom, wallTakeoverWords, type WallStart } from './music-live.ts';

/** A question the wall asks before it replaces a family member's music (ISC-215). */
export type WallMusicQuestion = { words: string; replace: () => void; keep: () => void };

export type WallMusic = {
  /** The last read of the speakers, or null before the first one answers. */
  state: WallMusicState | null;
  busy: boolean;
  problem: string;
  question: WallMusicQuestion | null;
  /** A play is on its way: sent, or sent and not yet heard from the speakers. The card shows it starting. */
  starting: boolean;
  /**
   * Send a command; a takeover answer becomes `question`, anything else a line or nothing.
   * With `play`, an answer the speakers have not confirmed yet is watched for up to 20 s
   * instead of shown as unknown at once: most speakers start a moment after the server stops waiting.
   */
  run: (command: (confirmation?: string) => Promise<WallMusicResult>, play?: boolean) => void;
  /** An Echo being asked for Amazon Music: the words the card shows meanwhile ("Asking Alexa in Kitchen…"). */
  asking: string;
  /** Ask an Echo (Amazon Music, server/modules/music/amazon.ts); a refusal becomes the card's line. */
  ask: (command: () => Promise<{ ok: boolean; message?: string }>, words?: string) => void;
};

/**
 * The wall's music: reads `/api/panel/m/music/state` every 4 s while mounted
 * (ISC-61) and runs commands one at a time. A read sent before a command
 * finished is never shown after it, so a slow poll cannot put back the state
 * a tap just changed; the read after every command is sent at once.
 */
export function useWallMusic(): WallMusic {
  const [state, setState] = useState<WallMusicState | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [question, setQuestion] = useState<WallMusicQuestion | null>(null);
  const [starting, setStarting] = useState(false);
  const [asking, setAsking] = useState('');
  const latest = useRef<WallMusicState | null>(null);
  // A play the server sent but could not confirm, with the line to show if it never starts.
  // `shown`: the line is already on the card (a speaker error), and is taken back if the room starts after all.
  const watch = useRef<(WallStart & { message: string; shown: boolean }) | null>(null);
  // Each read and each finished command takes the next number; a read older than the last command is dropped.
  const count = useRef(0);
  const settledAt = useRef(0);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const read = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    const asked = ++count.current;
    // Reads start every 4 s, not 4 s after an answer, so a slow answer never pushes a change past 5 s (ISC-61).
    const started = Date.now();
    try {
      const next = await api.panelMusicState();
      if (alive.current && asked > settledAt.current) {
        latest.current = next;
        setState(next);
        const w = watch.current;
        if (w && (wallStarted(next, w) || Date.now() - w.at > WALL_START_WATCH_MS)) {
          watch.current = null;
          setStarting(false);
          if (!wallStarted(next, w)) setProblem(w.message);
          else if (w.shown) setProblem('');
        }
      }
    } catch {
      // The card keeps its last read; the next one tries again.
    } finally {
      if (alive.current && asked === count.current) timer.current = setTimeout(() => { void read(); }, watch.current ? WALL_START_READ_MS : wallNextRead(started, Date.now()));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void read();
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [read]);

  const run = useCallback((command: (confirmation?: string) => Promise<WallMusicResult>, play = false) => {
    const send = async (confirmation?: string) => {
      setBusy(true);
      setProblem('');
      setQuestion(null);
      watch.current = null;
      setStarting(play);
      const at = Date.now();
      const before = latest.current;
      try {
        const result = await command(confirmation);
        if (!alive.current) return;
        if ('outcome' in result && result.outcome === 'takeover') {
          setStarting(false);
          const token = result.confirmation;
          setQuestion({ words: wallTakeoverWords(result), replace: () => { void send(token); }, keep: () => setQuestion(null) });
        } else if (play && 'outcome' in result && result.outcome === 'unknown' && result.affected.length) {
          watch.current = { ...wallStartFrom(before, result.affected, at), message: result.message, shown: false };
        } else if (play && 'ok' in result && result.reason === 'speaker_error' && result.affected?.length) {
          // Said at once, but some speakers start anyway a moment later: keep watching and take it back if so.
          setStarting(false);
          setProblem(wallMusicProblem(result));
          watch.current = { ...wallStartFrom(before, result.affected, at), message: wallMusicProblem(result), shown: true };
        } else {
          setStarting(false);
          setProblem(wallMusicProblem(result));
        }
      } catch (error) {
        if (alive.current) {
          setStarting(false);
          setProblem(error instanceof Error && error.message ? error.message : 'The speakers did not answer. Try again in a moment.');
        }
      } finally {
        settledAt.current = ++count.current;
        if (alive.current) {
          setBusy(false);
          void read();
        }
      }
    };
    void send();
  }, [read]);

  const ask = useCallback((command: () => Promise<{ ok: boolean; message?: string }>, words = '') => {
    void (async () => {
      setBusy(true);
      setProblem('');
      setQuestion(null);
      setAsking(words);
      try {
        const result = await command();
        if (alive.current && !result.ok) setProblem(result.message || 'The Echo did not answer. Try again.');
      } catch (error) {
        if (alive.current) setProblem(error instanceof Error && error.message ? error.message : 'The Echo did not answer. Try again.');
      } finally {
        settledAt.current = ++count.current;
        if (alive.current) {
          setBusy(false);
          setAsking('');
          void read();
        }
      }
    })();
  }, [read]);

  return { state, busy, problem, question, starting, run, asking, ask };
}
