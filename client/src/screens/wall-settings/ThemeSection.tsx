/**
 * The parents' wall settings, the house's theme (approved mockup
 * var/mockup-theme-picker.html): one look for the kitchen wall and every
 * portal. Each option is a tap that saves at once, as Night hours does; the
 * Christmas look is kept beside it, for Automatic's December and for
 * Christmas all year. An open wall wears the new theme on its next read,
 * within a minute; this page wears it straight away.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { call } from '../../api.ts';
import { createAnswerOrder, type AnswerOrder } from '../../answer-order.ts';
import { LOOKS, type LookId, type SeasonPayload } from '../../../../shared/christmas.ts';
import { HOUSE_THEME_OPTIONS, type HouseThemeChoice } from '../../../../shared/themes.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.ts';
import { LookPacks } from './LookPacks.tsx';
import './theme-section.css';

export const READY: boolean = true;

export const THEME_PATH = '/api/m/map/look';

/** What the Burrow answers: the choice, the Christmas look, and what the house wears today. */
export type ThemePage = { choice: HouseThemeChoice; christmas_look: LookId; today: SeasonPayload; pack?: { id: string; name: string } };

/** The order Automatic walks through the year, for its little preview. */
const AUTO_STRIPES = ['base', 'spring', 'summer', 'fall', 'halloween', 'christmas'] as const;

/** The theme a preview is painted in: Christmas shows the house's own Christmas look. */
function previewTheme(choice: HouseThemeChoice, look: LookId): string {
  if (choice === 'christmas') return LOOKS.find((entry) => entry.id === look)?.theme ?? 'christmas';
  return choice;
}

/** A little wall in a theme's own tokens: the ground, two cards, the assistant and the dock. */
function Mini({ theme }: { theme: string }) {
  return (
    <span className="theme-mini" data-theme-preview={theme} aria-hidden="true">
      <i className="theme-mini-card" /><i className="theme-mini-card" /><i className="theme-mini-dot" /><i className="theme-mini-dock" />
    </span>
  );
}

function AutoMini() {
  return (
    <span className="theme-mini theme-mini-auto" aria-hidden="true">
      {AUTO_STRIPES.map((theme) => <i key={theme} data-theme-preview={theme} />)}
    </span>
  );
}

/** What today means, in a parent's words. */
export function todayWords(page: ThemePage): string {
  const name = HOUSE_THEME_OPTIONS.find((option) => option.id === page.today.name)?.name ?? 'Everyday';
  const look = page.today.name === 'christmas' ? LOOKS.find((entry) => entry.id === page.christmas_look)?.name : undefined;
  const wears = look ? `${name} (${look})` : name;
  if (page.pack) return `The house wears the look pack ${page.pack.name}, on ${wears}. Stop wearing it below to go back to this choice.`;
  return page.choice === 'auto' ? `Automatic is on: today the house wears ${wears}.` : `The house wears ${wears} every day.`;
}

export type ThemeViewProps = {
  page: ThemePage | null;
  problem: string;
  busy: boolean;
  onPick: (choice: HouseThemeChoice) => void;
  onLook: (look: LookId) => void;
  onBack: () => void;
  /** The look packs card, drawn under the Christmas look (LookPacks.tsx); left out in a test of the picker alone. */
  packs?: ReactNode;
};

/** The page as drawn from its state; ThemeSection below holds the state and talks to the Burrow. */
export function ThemeView({ page, problem, busy, onPick, onLook, onBack, packs }: ThemeViewProps) {
  return (
    <section className="wall-settings theme-page" aria-label="Theme">
      <div className="theme-bar">
        <button type="button" className="theme-back" onClick={onBack}>Back</button>
        <div className="theme-title"><h1>Theme</h1><p>the wall and everyone's portal</p></div>
      </div>
      {problem ? <p className="theme-problem" role="alert">{problem}</p> : null}
      {!page ? (problem ? null : <p className="theme-loading">Reading the house's theme…</p>) : (
        <>
          <p className="theme-now" role="status">{todayWords(page)}</p>
          <div className="theme-grid" role="group" aria-label="The house's theme">
            {HOUSE_THEME_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="theme-opt"
                aria-pressed={page.choice === option.id}
                disabled={busy}
                onClick={() => onPick(option.id)}
              >
                {option.id === 'auto' ? <AutoMini /> : <Mini theme={previewTheme(option.id, page.christmas_look)} />}
                <b>{option.name}</b>
                <span>{option.hint}</span>
              </button>
            ))}
          </div>
          <div className="theme-card">
            <h2>Christmas look</h2>
            <p>For December on Automatic, and for Christmas all year.</p>
            <div className="theme-looks" role="group" aria-label="Christmas look">
              {LOOKS.map((look) => (
                <button key={look.id} type="button" className="theme-look" aria-pressed={page.christmas_look === look.id}
                  disabled={busy} onClick={() => onLook(look.id)}>
                  <Mini theme={look.theme} />
                  <b>{look.name}</b>
                </button>
              ))}
            </div>
          </div>
          {packs ?? null}
          <p className="theme-note">It saves as you tap. An open wall changes within a minute.</p>
        </>
      )}
    </section>
  );
}

/** Reads the house's theme once, then shows each save's own answer; an older answer never replaces a newer one. */
export function ThemeSection({ go }: WallSettingsSectionProps) {
  const [order] = useState<AnswerOrder>(() => createAnswerOrder());
  const [page, setPage] = useState<ThemePage | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  // Read again when a look pack is worn or taken off, since that changes what the house wears today.
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let live = true;
    const asked = order.ask();
    call<ThemePage>(THEME_PATH)
      .then((answer) => {
        if (!live || !order.show(asked)) return;
        setPage(answer);
        if (reads > 0) document.documentElement.dataset.theme = answer.today.theme;
      })
      .catch((error: unknown) => { if (live && order.current(asked)) setProblem(error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.'); });
    return () => { live = false; };
  }, [order, reads]);

  async function save(choice: HouseThemeChoice, look: LookId) {
    setBusy(true);
    setProblem('');
    const asked = order.ask();
    try {
      const answer = await call<ThemePage>(THEME_PATH, { method: 'PUT', body: JSON.stringify({ choice, christmas_look: look }) });
      if (order.show(asked)) {
        setPage(answer);
        // This page wears the house's new theme now; other pages take it on their next read.
        document.documentElement.dataset.theme = answer.today.theme;
      }
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : 'The Burrow did not answer. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ThemeView
      page={page}
      problem={problem}
      busy={busy}
      onPick={(choice) => { if (page) void save(choice, page.christmas_look); }}
      onLook={(look) => { if (page) void save(page.choice, look); }}
      onBack={() => go('/wall-settings')}
      packs={<LookPacks onWorn={() => setReads((n) => n + 1)} />}
    />
  );
}
