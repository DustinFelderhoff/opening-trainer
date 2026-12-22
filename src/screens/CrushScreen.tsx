import { useMemo, useRef, useState } from "react";
import type { PuzzleRecord } from "../lib/codec";
import type { CoachPack } from "../lib/coachPack";
import { mapCoachPackCrushPuzzles, type MappedCoachPuzzle } from "../lib/coachPack";
import { buildCrushSections, type CrushSection } from "../lib/crush";
import type { PuzzleAttemptPayload, PuzzleAttemptReward } from "../lib/puzzle";
import { todayISO } from "../lib/srs";
import type { ProgressData } from "../lib/types";
import { PuzzlePlayer } from "./PuzzlePlayer";

export interface CrushScreenProps {
  progress: ProgressData;
  coachPack?: CoachPack | null;
  coachRun?: {
    running: boolean;
    text: string;
    percent: number;
    result: string | null;
    error: string | null;
  };
  onAnalyseGames?: () => void;
  onCancelAnalysis?: () => void;
  onOpenSettings?: () => void;
  onPuzzleAttempt: (
    puzzle: PuzzleRecord,
    payload: PuzzleAttemptPayload,
    isPotd: boolean,
    potdDate?: string,
    fromToday?: boolean,
  ) => PuzzleAttemptReward;
}

const PRACTISE_SET_LIMIT = 10;
const FIRST_PAGE_ROWS = 10;
const PAGE_STEP_ROWS = 20;

interface Sequence {
  entries: MappedCoachPuzzle[];
  index: number;
  solved: number;
}

function countText(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function CrushScreen({
  progress,
  coachPack = null,
  coachRun,
  onAnalyseGames,
  onCancelAnalysis,
  onOpenSettings,
  onPuzzleAttempt,
}: CrushScreenProps) {
  const [sequence, setSequenceState] = useState<Sequence | null>(null);
  const sequenceRef = useRef<Sequence | null>(null);
  const [summary, setSummary] = useState<{ total: number; solved: number } | null>(null);
  const [visibleCount, setVisibleCount] = useState(FIRST_PAGE_ROWS);
  const mapped = useMemo(
    () => (coachPack ? mapCoachPackCrushPuzzles(coachPack) : []),
    [coachPack],
  );
  const byId = useMemo(
    () => new Map(mapped.map((entry) => [entry.puzzle.id, entry] as const)),
    [mapped],
  );
  const sections = useMemo(
    () => buildCrushSections(mapped.map((entry) => entry.puzzle)),
    [mapped],
  );
  const today = todayISO();

  // Every sequence transition goes through the ref first so an onSolved and
  // onNext fired in the same batch both see the latest solved count.
  const setSequence = (next: Sequence | null) => {
    sequenceRef.current = next;
    setSequenceState(next);
  };

  const start = (section: CrushSection) => {
    const entries = section.puzzles
      .slice(0, PRACTISE_SET_LIMIT)
      .map((puzzle) => byId.get(puzzle.id))
      .filter((entry): entry is MappedCoachPuzzle => Boolean(entry));
    if (entries.length === 0) return;
    setSummary(null);
    setSequence({ entries, index: 0, solved: 0 });
  };

  const startOne = (entry: MappedCoachPuzzle) => {
    setSummary(null);
    setSequence({ entries: [entry], index: 0, solved: 0 });
  };

  const next = () => {
    const cur = sequenceRef.current;
    if (!cur) return;
    if (cur.index + 1 < cur.entries.length) {
      setSequence({ ...cur, index: cur.index + 1 });
    } else {
      setSummary({ total: cur.entries.length, solved: cur.solved });
      setSequence(null);
    }
  };

  const onSolved = (firstTry: boolean) => {
    const cur = sequenceRef.current;
    if (!firstTry || !cur) return;
    setSequence({ ...cur, solved: cur.solved + 1 });
  };

  if (sequence) {
    const current = sequence.entries[sequence.index];
    const multi = sequence.entries.length > 1;
    const hasNext = sequence.index + 1 < sequence.entries.length;
    return (
      <PuzzlePlayer
        key={current.record.id}
        puzzle={current.record}
        coachPuzzle={current.puzzle}
        fromToday={false}
        onRecordAttempt={onPuzzleAttempt}
        onExit={() => setSequence(null)}
        exitLabel={multi ? "End set" : "Back to Crush"}
        onSolved={onSolved}
        onNext={multi ? next : undefined}
        nextLabel={hasNext ? "Next puzzle" : "Finish set"}
        sessionInfo={multi ? { index: sequence.index, total: sequence.entries.length } : null}
      />
    );
  }

  const running = Boolean(coachRun?.running);
  const hasUsername = Boolean(progress.profile?.username);

  return (
    <div className="space-y-4">
      <header>
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">Practice</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-ink">Crush</h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Punish opponent mistakes from your latest Chess.com games: opening, middlegame
          and endgame.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {onAnalyseGames && (
          <button
            type="button"
            disabled={running || !hasUsername}
            onClick={onAnalyseGames}
            className="min-h-12 rounded-2xl bg-pine px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            {running ? "Analysing…" : "Get latest games"}
          </button>
        )}
        {running && onCancelAnalysis && (
          <button
            type="button"
            onClick={onCancelAnalysis}
            className="min-h-12 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink"
          >
            Cancel
          </button>
        )}
      </div>

      {!hasUsername && (
        <p className="rounded-2xl bg-paper p-3 text-sm text-ink-soft">
          Save your Chess.com username in Settings first.{" "}
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-11 px-1 font-semibold text-pine underline"
            >
              Open Settings
            </button>
          )}
        </p>
      )}

      {summary && (
        <p role="status" className="rounded-2xl bg-sage/70 p-3 text-sm font-semibold text-pine">
          Crush set complete — solved first try: {summary.solved}/{summary.total}.
        </p>
      )}

      {sections.map((section) => {
        const visiblePuzzles = section.puzzles.slice(0, visibleCount);
        return (
          <section
            key={section.phase}
            aria-labelledby={`crush-${section.phase}-heading`}
            className="space-y-2 rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2
                id={`crush-${section.phase}-heading`}
                className="font-display text-xl font-semibold text-ink"
              >
                {section.title}
              </h2>
              <span className="text-sm text-ink-soft">
                {section.count === 0
                  ? "0 puzzles"
                  : `${countText(section.count, "puzzle", "puzzles")} · ${countText(
                      section.gameCount,
                      "game",
                      "games",
                    )}`}
              </span>
            </div>

            {section.count === 0 ? (
              <p className="rounded-xl bg-paper p-3 text-sm text-ink-soft">
                No {section.phase} crush puzzles yet. Tap Get latest games to analyse your
                games.
              </p>
            ) : (
              <>
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
                    Opponent mistake patterns
                  </h3>
                  <ul className="mt-1 flex flex-wrap gap-x-3 text-sm text-ink-soft">
                    {section.patterns.map((p) => (
                      <li key={p.key}>
                        <strong className="font-semibold text-ink">{p.label}</strong> ×
                        {p.count} · {countText(p.games, "game", "games")}
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => start(section)}
                  className="min-h-12 w-full rounded-2xl bg-pine px-4 text-sm font-semibold text-white"
                >
                  Practise
                </button>
                <ul className="space-y-2">
                  {visiblePuzzles.map((puzzle) => {
                    const entry = byId.get(puzzle.id);
                    if (!entry) return null;
                    const card = progress.cards[entry.record.id];
                    const due = !card || card.due <= today;
                    return (
                      <li key={entry.record.id}>
                        <button
                          type="button"
                          onClick={() => startOne(entry)}
                          aria-label={`Practise ${puzzle.title}`}
                          className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-paper-deep bg-paper px-3 py-2 text-left text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block font-semibold text-ink">
                              {puzzle.title}
                            </span>
                            <span className="block text-ink-soft">
                              vs {puzzle.source.opponent} · move{" "}
                              {puzzle.source.moveNumber} · opponent played{" "}
                              {puzzle.source.playedSan} ·{" "}
                              {due ? "Due today" : `Due ${card.due}`}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold text-pine">Practise</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {section.puzzles.length > visibleCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + PAGE_STEP_ROWS)}
                    className="min-h-11 w-full rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink"
                  >
                    Show more puzzles
                  </button>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
