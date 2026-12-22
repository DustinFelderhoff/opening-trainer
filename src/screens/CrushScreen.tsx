import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Eyebrow, ScreenHeader } from "../components/ui";
import type { PuzzleRecord } from "../lib/codec";
import type { CoachPack } from "../lib/coachPack";
import { mapCoachPackCrushPuzzles, type MappedCoachPuzzle } from "../lib/coachPack";
import { buildCrushSections, type CrushSection } from "../lib/crush";
import { normalizeChesscomUsername } from "../lib/profile";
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
  onSolverActiveChange?: (active: boolean) => void;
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
  onSolverActiveChange,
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

  useEffect(() => {
    const active = Boolean(sequence);
    onSolverActiveChange?.(active);
    return () => {
      if (active) onSolverActiveChange?.(false);
    };
  }, [sequence, onSolverActiveChange]);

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
  const effectiveUsername =
    progress.profile?.username ?? normalizeChesscomUsername(coachPack?.username);
  const hasUsername = Boolean(effectiveUsername);

  return (
    <div className="space-y-4">
      <ScreenHeader
        eyebrow="Practice"
        title="Crush"
        subtitle="Punish opponent mistakes from your latest Chess.com games: opening, middlegame and endgame."
      />

      <div className="flex flex-wrap items-center gap-2">
        {onAnalyseGames && (
          <Button
            variant="primary"
            disabled={running || !hasUsername}
            onClick={onAnalyseGames}
          >
            {running ? "Analysing…" : "Get latest games"}
          </Button>
        )}
        {running && onCancelAnalysis && (
          <Button variant="secondary" onClick={onCancelAnalysis}>
            Cancel
          </Button>
        )}
      </div>

      {!hasUsername && (
        <p className="rounded-2xl bg-paper p-3 text-sm text-ink-soft">
          Save your Chess.com username in Settings first.{" "}
          {onOpenSettings && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onOpenSettings}
              className="underline"
            >
              Open Settings
            </Button>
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
                className="font-display text-section font-semibold text-ink"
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
                  <Eyebrow as="p">Opponent mistake patterns</Eyebrow>
                  <ul className="mt-1 flex flex-wrap gap-x-3 text-sm text-ink-soft">
                    {section.patterns.map((p) => (
                      <li key={p.key}>
                        <strong className="font-semibold text-ink">{p.label}</strong> ×
                        {p.count} · {countText(p.games, "game", "games")}
                      </li>
                    ))}
                  </ul>
                </div>
                <Button variant="primary" block onClick={() => start(section)}>
                  Practise
                </Button>
                <ul className="space-y-2">
                  {visiblePuzzles.map((puzzle) => {
                    const entry = byId.get(puzzle.id);
                    if (!entry) return null;
                    const card = progress.cards[entry.record.id];
                    const due = !card || card.due <= today;
                    return (
                      <li key={entry.record.id}>
                        <Button
                          variant="secondary"
                          block
                          onClick={() => startOne(entry)}
                          aria-label={`Practise ${puzzle.title}`}
                        >
                          <span className="min-w-0 flex-1 text-left">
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
                        </Button>
                      </li>
                    );
                  })}
                </ul>
                {section.puzzles.length > visibleCount && (
                  <Button
                    variant="secondary"
                    size="sm"
                    block
                    onClick={() => setVisibleCount((n) => n + PAGE_STEP_ROWS)}
                  >
                    Show more puzzles
                  </Button>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
