import { useEffect, useRef, useState } from "react";
import type { DecodedPuzzlePack, PuzzleRecord } from "../lib/codec";
import type { CoachOpeningCard, CoachPack } from "../lib/coachPack";
import {
  mapCoachPackCrushPuzzles,
  mapCoachPackPuzzles,
  mapOpeningCards,
} from "../lib/coachPack";
import { todayISO } from "../lib/srs";
import {
  activePuzzleFilterCount,
  loadPuzzlesForFilter,
  PUZZLE_FOCUS_CHIPS,
  puzzleFocusLabel,
  puzzleRowLabels,
  selectPuzzleOfDayRecord,
  type PuzzleFocusFilter,
} from "../lib/puzzleContent";
import {
  BAND_IDS,
  emptyRewards,
  pickPuzzleSet,
  plannedFocus,
  plannedPuzzleBand,
  puzzleBandStats,
} from "../lib/rewards";
import type { BandId, ProgressData } from "../lib/types";
import type { PuzzleAttemptPayload, PuzzleAttemptReward } from "../lib/puzzle";
import { OpeningCardPlayer } from "./OpeningCardPlayer";
import { PuzzlePlayer } from "./PuzzlePlayer";

interface PuzzlesScreenProps {
  progress: ProgressData;
  onOpenSettings?: () => void;
  corePack: DecodedPuzzlePack | null;
  coreError: string | null;
  onRetryCore: () => void;
  onPuzzleAttempt: (
    puzzle: PuzzleRecord,
    payload: PuzzleAttemptPayload,
    isPotd: boolean,
    potdDate?: string,
    fromToday?: boolean,
  ) => PuzzleAttemptReward;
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
  crushRequest?: number;
  onCrushRequestHandled?: () => void;
  onOpeningCardAttempt: (
    card: CoachOpeningCard,
    passed: boolean,
    fromToday: boolean,
  ) => void;
  onShowLine: (lineId: string) => void;
  autoStartSet?: boolean;
  onAutoStartHandled?: () => void;
}

interface SequenceState {
  puzzles: PuzzleRecord[];
  index: number;
  solvedFirstTry: number;
  isPotd?: boolean;
  potdDate?: string;
}

interface SetSummary {
  total: number;
  solvedFirstTry: number;
}

type PuzzleMode = "puzzles" | "crush" | "my-games";

const PUZZLE_MODES: ReadonlyArray<{ id: PuzzleMode; label: string }> = [
  { id: "puzzles", label: "Puzzles" },
  { id: "crush", label: "Crush" },
  { id: "my-games", label: "My games" },
];

const FIRST_PAGE_ROWS = 10;
const PAGE_STEP_ROWS = 20;

export function PuzzlesScreen({
  onOpenSettings,
  progress,
  corePack,
  coreError,
  onRetryCore,
  onPuzzleAttempt,
  coachPack = null,
  coachRun,
  onAnalyseGames,
  onCancelAnalysis,
  crushRequest = 0,
  onCrushRequestHandled,
  onOpeningCardAttempt,
  onShowLine,
  autoStartSet = false,
  onAutoStartHandled,
}: PuzzlesScreenProps) {
  const rewards = progress.rewards ?? emptyRewards();
  const [mode, setMode] = useState<PuzzleMode>("puzzles");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [personalCardId, setPersonalCardId] = useState<string | null>(null);
  const [openingCardId, setOpeningCardId] = useState<string | null>(null);
  const [band, setBand] = useState<BandId>(() =>
    plannedPuzzleBand(progress.profile, rewards),
  );
  const [focus, setFocus] = useState<PuzzleFocusFilter>(() => {
    const planned = plannedFocus(rewards);
    return planned === "all" ? "all" : planned;
  });
  const [puzzles, setPuzzles] = useState<PuzzleRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [visibleCount, setVisibleCount] = useState(FIRST_PAGE_ROWS);
  const [sequence, setSequence] = useState<SequenceState | null>(null);
  const [summary, setSummary] = useState<SetSummary | null>(null);
  const [startingSet, setStartingSet] = useState(false);
  const [setError, setSetError] = useState<string | null>(null);
  const autoStartedRef = useRef(false);
  const plannedBand = plannedPuzzleBand(progress.profile, rewards);
  const plannedFocusValue = plannedFocus(rewards);
  const plannedStats = puzzleBandStats(rewards, plannedBand);

  useEffect(() => {
    if (crushRequest <= 0) return;
    setMode("crush");
    onCrushRequestHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crushRequest]);

  useEffect(() => {
    if (!corePack) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setVisibleCount(FIRST_PAGE_ROWS);
    // Drop the previous selection's rows immediately so they are never shown under the
    // new band/focus heading while the new chunk is still loading.
    setPuzzles([]);
    loadPuzzlesForFilter(corePack, band, focus)
      .then((loaded) => {
        if (cancelled) return;
        setPuzzles(loaded);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPuzzles([]);
        setLoadError(
          error instanceof Error && error.message
            ? error.message
            : "Couldn't load this puzzle area. Check your connection and try again.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [corePack, band, focus, retryNonce]);

  const startPuzzle = (puzzle: PuzzleRecord, isPotd = false) => {
    setSummary(null);
    setSequence({
      puzzles: [puzzle],
      index: 0,
      solvedFirstTry: 0,
      isPotd,
      potdDate: isPotd ? todayISO() : undefined,
    });
  };

  const startPlannedSet = async () => {
    if (!corePack) return;
    setStartingSet(true);
    setSetError(null);
    setSummary(null);
    try {
      const plannedBand = plannedPuzzleBand(progress.profile, rewards);
      const planned = plannedFocus(rewards);
      const loaded = await loadPuzzlesForFilter(corePack, plannedBand, planned);
      const potd = selectPuzzleOfDayRecord(corePack, todayISO());
      const picked = pickPuzzleSet(
        loaded,
        rewards,
        plannedBand,
        plannedFocusValue,
        5,
        [potd.id],
      );
      if (picked.length === 0) {
        setSetError("No puzzles are available in this band and focus yet.");
        return;
      }
      setMode("puzzles");
      setBand(plannedBand);
      setFocus(planned);
      setSequence({ puzzles: picked, index: 0, solvedFirstTry: 0 });
    } catch (error) {
      setSetError(
        error instanceof Error && error.message
          ? error.message
          : "Couldn't load the puzzle set. Try again.",
      );
    } finally {
      setStartingSet(false);
    }
  };

  useEffect(() => {
    if (!autoStartSet || !corePack || autoStartedRef.current) return;
    autoStartedRef.current = true;
    onAutoStartHandled?.();
    void startPlannedSet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartSet, corePack]);

  const handleNext = () => {
    if (!sequence) return;
    if (sequence.index + 1 < sequence.puzzles.length) {
      setSequence({ ...sequence, index: sequence.index + 1 });
      return;
    }
    setSummary({
      total: sequence.puzzles.length,
      solvedFirstTry: sequence.solvedFirstTry,
    });
    setSequence(null);
  };

  const handleSolved = (firstTry: boolean) => {
    if (!firstTry) return;
    setSequence((current) =>
      current ? { ...current, solvedFirstTry: current.solvedFirstTry + 1 } : current,
    );
  };

  const mappedPersonal = coachPack ? mapCoachPackPuzzles(coachPack) : [];
  const mappedCrush = coachPack ? mapCoachPackCrushPuzzles(coachPack) : [];
  const openingCards = coachPack
    ? mapOpeningCards(coachPack)
        .filter((entry) => entry.valid)
        .map((entry) => entry.card)
    : [];
  const activePersonal = personalCardId
    ? [...mappedPersonal, ...mappedCrush].find(
        (entry) => entry.puzzle.id === personalCardId,
      )
    : undefined;
  const activeOpeningCard = openingCardId
    ? openingCards.find((card) => card.id === openingCardId)
    : undefined;
  const today = todayISO();
  const plannedFocusLabel =
    plannedFocusValue === "all" ? "All" : puzzleFocusLabel(plannedFocusValue);

  if (activePersonal) {
    return (
      <PuzzlePlayer
        key={activePersonal.record.id}
        puzzle={activePersonal.record}
        coachPuzzle={activePersonal.puzzle}
        fromToday={false}
        onRecordAttempt={onPuzzleAttempt}
        onExit={() => setPersonalCardId(null)}
        exitLabel="Back to puzzles"
      />
    );
  }
  if (activeOpeningCard) {
    return (
      <OpeningCardPlayer
        key={activeOpeningCard.id}
        card={activeOpeningCard}
        fromToday={false}
        onAttempt={onOpeningCardAttempt}
        onShowLine={onShowLine}
        onExit={() => setOpeningCardId(null)}
        exitLabel="Back to puzzles"
      />
    );
  }

  if (sequence) {
    const current = sequence.puzzles[sequence.index];
    const hasNext = sequence.index + 1 < sequence.puzzles.length;
    return (
      <PuzzlePlayer
        key={current.id}
        puzzle={current}
        isPotd={sequence.isPotd}
        potdDate={sequence.potdDate}
        onRecordAttempt={onPuzzleAttempt}
        onExit={() => setSequence(null)}
        exitLabel={sequence.puzzles.length > 1 ? "End set" : "Back to puzzles"}
        onSolved={handleSolved}
        onNext={sequence.puzzles.length > 1 ? handleNext : undefined}
        nextLabel={hasNext ? "Next puzzle" : "Finish set"}
        sessionInfo={
          sequence.puzzles.length > 1
            ? { index: sequence.index, total: sequence.puzzles.length }
            : null
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
          Practice
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">
          Puzzles
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Find the best move from each position.
        </p>
      </header>

      <section>
        <div
          role="radiogroup"
          aria-label="Puzzle mode"
          className="grid grid-cols-3 gap-1 rounded-2xl border border-paper-deep bg-card p-1"
        >
          {PUZZLE_MODES.map((item, index) => {
            const selected = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setMode(item.id)}
                onKeyDown={(event) => {
                  const step =
                    event.key === "ArrowRight" || event.key === "ArrowDown"
                      ? 1
                      : event.key === "ArrowLeft" || event.key === "ArrowUp"
                        ? -1
                        : 0;
                  if (step === 0) return;
                  event.preventDefault();
                  const nextIndex =
                    (index + step + PUZZLE_MODES.length) % PUZZLE_MODES.length;
                  const next = PUZZLE_MODES[nextIndex];
                  setMode(next.id);
                  const group = event.currentTarget.parentElement;
                  const radios = group
                    ? Array.from(
                        group.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
                      )
                    : [];
                  radios[nextIndex]?.focus();
                }}
                className={`min-h-11 rounded-xl px-2 text-sm font-semibold transition-colors ${
                  selected ? "bg-sage text-pine" : "text-ink-soft hover:bg-paper"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {summary && (
        <section
          role="status"
          aria-live="polite"
          className="rounded-3xl border border-sage-deep bg-sage/70 p-4 text-sm font-semibold text-pine"
        >
          Puzzle set complete — solved first try: {summary.solvedFirstTry}/
          {summary.total}.
        </section>
      )}
      {setError && (
        <p
          role="alert"
          className="rounded-2xl border border-brick/20 bg-brick-soft p-4 text-sm text-brick"
        >
          {setError}
        </p>
      )}

      {coreError && (
        <section
          role="alert"
          className="rounded-2xl border border-brick/20 bg-brick-soft p-4 text-sm text-brick"
        >
          <p>{coreError}</p>
          <button
            type="button"
            onClick={onRetryCore}
            className="mt-2 min-h-11 rounded-xl border border-brick/30 bg-card px-4 text-sm font-semibold text-ink"
          >
            Retry
          </button>
        </section>
      )}

      {!corePack && !coreError && (
        <p role="status" className="text-sm text-ink-soft">
          Loading puzzle core…
        </p>
      )}

      {mode === "puzzles" && (
        <>
          <section
            aria-labelledby="today-set-heading"
            className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm"
          >
            <h2
              id="today-set-heading"
              className="font-display text-xl font-semibold text-ink"
            >
              Today&apos;s set
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              Band <strong className="font-semibold text-ink">{plannedBand}</strong> ·
              Focus <strong className="font-semibold text-ink">{plannedFocusLabel}</strong>{" "}
              · {plannedStats.firstTrySolved}/{plannedStats.attempted} first try
            </p>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              Up to 5 unattempted puzzles in your planned band, excluding the puzzle of the
              day.
            </p>
            <button
              type="button"
              disabled={!corePack || startingSet}
              onClick={() => void startPlannedSet()}
              className="mt-3 min-h-12 w-full rounded-2xl bg-pine px-4 text-sm font-semibold text-white transition-colors hover:bg-pine-light disabled:opacity-50"
            >
              {startingSet ? "Loading puzzle set…" : "Start puzzle set"}
            </button>
          </section>

          {corePack && (
            <section aria-labelledby="puzzle-list-heading">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <h2
                    id="puzzle-list-heading"
                    className="font-display text-xl font-semibold text-ink"
                  >
                    {band} · {puzzleFocusLabel(focus)}
                  </h2>
                  {!loading && !loadError && (
                    <span className="text-sm text-ink-soft">
                      {puzzles.length} loaded
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  aria-controls="puzzle-filters"
                  onClick={() => setFiltersOpen((open) => !open)}
                  className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink transition-colors hover:bg-paper"
                >
                  Filters ({activePuzzleFilterCount(focus)})
                </button>
              </div>

              <div
                id="puzzle-filters"
                className={
                  filtersOpen
                    ? "mt-3 space-y-4 rounded-2xl border border-paper-deep bg-card p-4"
                    : undefined
                }
              >
                {filtersOpen && (
                  <>
                    <div>
                      <h3
                        id="band-heading"
                        className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft"
                      >
                        Band
                      </h3>
                      <div className="mt-2 grid grid-cols-2 gap-2 min-[360px]:grid-cols-3">
                        {BAND_IDS.map((id) => {
                          const stats = puzzleBandStats(rewards, id);
                          const selected = band === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setBand(id)}
                              className={`min-h-14 rounded-2xl border px-2 py-2 text-left text-sm font-semibold leading-tight transition-colors ${
                                selected
                                  ? "border-sage-deep bg-sage text-pine"
                                  : "border-paper-deep bg-card text-ink hover:bg-paper"
                              }`}
                            >
                              <span className="block tabular-nums">{id}</span>
                              <span className="mt-0.5 block text-sm font-normal tabular-nums text-ink-soft">
                                {stats.firstTrySolved}/{stats.attempted} first try
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <h3
                        id="focus-heading"
                        className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft"
                      >
                        Focus
                      </h3>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {PUZZLE_FOCUS_CHIPS.map((filter) => {
                          const selected = focus === filter.id;
                          return (
                            <button
                              key={filter.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setFocus(filter.id)}
                              className={`min-h-11 rounded-full border px-3.5 text-sm font-semibold transition-colors ${
                                selected
                                  ? "border-sage-deep bg-sage text-pine"
                                  : "border-paper-deep bg-card text-ink-soft hover:bg-paper"
                              }`}
                            >
                              {filter.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {loading && (
                <p role="status" className="mt-3 text-sm text-ink-soft">
                  Loading puzzles for this band and focus…
                </p>
              )}
              {loadError && (
                <div
                  role="alert"
                  className="mt-3 rounded-2xl border border-brick/20 bg-brick-soft p-4 text-sm text-brick"
                >
                  <p>{loadError}</p>
                  <p className="mt-1 text-ink-soft">
                    Puzzle of the day still works offline from the core pack, and
                    other already-cached areas remain available.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setRetryNonce((n) => n + 1)}
                      className="min-h-11 rounded-xl border border-brick/30 bg-card px-4 text-sm font-semibold text-ink"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        startPuzzle(selectPuzzleOfDayRecord(corePack, todayISO()), true)
                      }
                      className="min-h-11 rounded-xl border border-brick/30 bg-card px-4 text-sm font-semibold text-ink"
                    >
                      Play puzzle of the day
                    </button>
                  </div>
                </div>
              )}
              {!loading && !loadError && puzzles.length === 0 && (
                <p className="mt-3 rounded-2xl bg-paper p-4 text-sm text-ink-soft">
                  No puzzles are available for this band and focus.
                </p>
              )}

              {!loading && !loadError && puzzles.length > 0 && (
                <>
                  <ul className="mt-3 space-y-2">
                    {puzzles.slice(0, visibleCount).map((puzzle) => {
                      const labels = puzzleRowLabels(puzzle);
                      return (
                        <li key={puzzle.id}>
                          <button
                            type="button"
                            onClick={() => startPuzzle(puzzle)}
                            aria-label={labels.accessible}
                            className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-paper-deep bg-card px-4 py-2 text-left text-sm transition-colors hover:bg-paper"
                          >
                            <span className="min-w-0 flex-1 font-semibold leading-snug text-ink">
                              {labels.visible}
                            </span>
                            <span className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-paper-deep px-4 font-semibold text-ink-soft">
                              Solve
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {puzzles.length > visibleCount && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount((n) => n + PAGE_STEP_ROWS)}
                      className="mt-3 min-h-11 w-full rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink"
                    >
                      Show more puzzles
                    </button>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}

      {mode === "crush" && (
        <section aria-labelledby="crush-heading" className="space-y-4">
          <h2
            id="crush-heading"
            className="font-display text-xl font-semibold text-ink"
          >
            Crush
          </h2>
          <p className="rounded-2xl bg-paper p-4 text-sm leading-relaxed text-ink-soft">
            Crush opponent mistakes: find the winning reply after a blunder or mistake in
            your latest Chess.com games.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {onAnalyseGames && (
              <button
                type="button"
                disabled={coachRun?.running || !progress.profile?.username}
                onClick={onAnalyseGames}
                className="min-h-12 rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light disabled:opacity-50"
              >
                {coachRun?.running ? "Analysing latest games…" : "Get latest games"}
              </button>
            )}
            {coachRun?.running && onCancelAnalysis && (
              <button
                type="button"
                onClick={onCancelAnalysis}
                className="min-h-12 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink hover:bg-paper"
              >
                Cancel
              </button>
            )}
          </div>
          {!progress.profile?.username && (
            <p className="rounded-2xl bg-paper px-3 py-2 text-sm text-ink-soft">
              Save your Chess.com username in Settings first.{" "}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="min-h-11 rounded-lg px-1 font-semibold text-pine underline decoration-sage-deep underline-offset-2"
                >
                  Open Settings
                </button>
              )}
            </p>
          )}
          {coachRun?.running && (
            <p role="status" className="text-sm text-ink-soft">
              {coachRun.text} ({Math.round(coachRun.percent)}%)
            </p>
          )}
          {mappedCrush.length === 0 ? (
            <p className="rounded-2xl bg-paper p-4 text-sm text-ink-soft">
              No crush puzzles yet. Tap Get latest games to analyse your latest games and
              find opponent mistakes to punish.
            </p>
          ) : (
            <ul className="space-y-2">
              {mappedCrush.map(({ puzzle, record }) => {
                const card = progress.cards[record.id];
                const due = !card || card.due <= today;
                return (
                  <li key={record.id}>
                    <button
                      type="button"
                      onClick={() => setPersonalCardId(record.id)}
                      aria-label={`Practise ${puzzle.title}`}
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-paper-deep bg-card px-4 py-2 text-left text-sm transition-colors hover:bg-paper"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-ink">
                          {puzzle.title}
                        </span>
                        <span className="block text-ink-soft">
                          vs {puzzle.source.opponent} · move {puzzle.source.moveNumber} ·
                          opponent played {puzzle.source.playedSan} ·{" "}
                          {due ? "Due today" : `Due ${card.due}`}
                        </span>
                      </span>
                      <span className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-paper-deep px-4 font-semibold text-ink-soft">
                        Practise
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {mode === "my-games" && (
        <section aria-labelledby="my-games-heading" className="space-y-4">
          <h2
            id="my-games-heading"
            className="font-display text-xl font-semibold text-ink"
          >
            My games
          </h2>
          {mappedPersonal.length === 0 && openingCards.length === 0 && (
            <p className="rounded-2xl bg-paper p-4 text-sm text-ink-soft">
              Analyse your games or import a coach pack in Settings to see your own-game
              puzzles and opening cards here.
            </p>
          )}
          {mappedPersonal.length > 0 && (
            <div>
              <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
                Personal puzzles
              </h3>
              <ul className="mt-2 space-y-2">
                {mappedPersonal.map(({ puzzle, record }) => {
                  const card = progress.cards[record.id];
                  const due = !card || card.due <= today;
                  return (
                    <li key={record.id}>
                      <button
                        type="button"
                        onClick={() => setPersonalCardId(record.id)}
                        aria-label={`Start ${puzzle.title}`}
                        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-paper-deep bg-card px-4 py-2 text-left text-sm transition-colors hover:bg-paper"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-ink">
                            {puzzle.title}
                          </span>
                          <span className="block text-ink-soft">
                            vs {puzzle.source.opponent} · move {puzzle.source.moveNumber} ·{" "}
                            {due ? "Due today" : `Due ${card.due}`}
                          </span>
                        </span>
                        <span className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-paper-deep px-4 font-semibold text-ink-soft">
                          Start
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {openingCards.length > 0 && (
            <div>
              <h3 className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
                Opening cards
              </h3>
              <ul className="mt-2 space-y-2">
                {openingCards.map((cardDef) => {
                  const card = progress.cards[cardDef.id];
                  const due = !card || card.due <= today;
                  return (
                    <li key={cardDef.id}>
                      <button
                        type="button"
                        onClick={() => setOpeningCardId(cardDef.id)}
                        aria-label={`Start ${cardDef.title}`}
                        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-paper-deep bg-card px-4 py-2 text-left text-sm transition-colors hover:bg-paper"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-ink">
                            {cardDef.title}
                          </span>
                          <span className="block text-ink-soft">
                            {due ? "Due today" : `Due ${card.due}`} ·{" "}
                            {cardDef.sourceCount}{" "}
                            {cardDef.sourceCount === 1 ? "game" : "games"}
                          </span>
                        </span>
                        <span className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-paper-deep px-4 font-semibold text-ink-soft">
                          Start
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
