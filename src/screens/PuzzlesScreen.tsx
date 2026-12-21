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
  loadPuzzlesForFilter,
  PUZZLE_FOCUS_FILTERS,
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

const FOCUS_LABELS: Record<string, string> = {
  london: "London",
  "caro-kann": "Caro-Kann",
  "middlegame-tactics": "Middlegame tactics",
  "own-game": "My games",
  crush: "Crush",
};

function focusLabel(value: string): string {
  return FOCUS_LABELS[value] ?? value.replace(/_/g, " ");
}

export function PuzzlesScreen({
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
  onOpeningCardAttempt,
  onShowLine,
  autoStartSet = false,
  onAutoStartHandled,
}: PuzzlesScreenProps) {
  const rewards = progress.rewards ?? emptyRewards();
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
  const [visibleCount, setVisibleCount] = useState(20);
  const [sequence, setSequence] = useState<SequenceState | null>(null);
  const [summary, setSummary] = useState<SetSummary | null>(null);
  const [startingSet, setStartingSet] = useState(false);
  const [setError, setSetError] = useState<string | null>(null);
  const autoStartedRef = useRef(false);
  const plannedBand = plannedPuzzleBand(progress.profile, rewards);
  const plannedFocusValue = plannedFocus(rewards);

  useEffect(() => {
    if (crushRequest > 0) setFocus("crush");
  }, [crushRequest]);

  useEffect(() => {
    if (!corePack) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setVisibleCount(20);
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
          Find the best move from each position. Works offline once loaded from the
          core pack.
        </p>
      </header>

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

      <section className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-ink">
          Today&apos;s puzzle plan
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Planned band: <strong className="text-ink">{plannedBand}</strong> · focus:{" "}
          <strong className="text-ink">
            {plannedFocusValue === "all" ? "All" : focusLabel(plannedFocusValue)}
          </strong>
          . Suggested set: up to 5 unattempted puzzles in your planned band, excluding
          today&apos;s puzzle of the day.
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

      {corePack && (
        <>
          {focus !== "crush" && (
          <section aria-labelledby="band-heading">
            <h2
              id="band-heading"
              className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft"
            >
              Band
            </h2>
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
                        ? "border-pine bg-pine text-white"
                        : "border-paper-deep bg-card text-ink hover:bg-paper"
                    }`}
                  >
                    <span className="block tabular-nums">{id}</span>
                    <span
                      className={`mt-0.5 block text-sm font-normal tabular-nums ${
                        selected ? "text-sage" : "text-ink-soft"
                      }`}
                    >
                      {stats.firstTrySolved}/{stats.attempted} first try
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
          )}

          <section aria-labelledby="focus-heading">
            <h2
              id="focus-heading"
              className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft"
            >
              Focus
            </h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {PUZZLE_FOCUS_FILTERS.map((filter) => {
                const selected = focus === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFocus(filter.id)}
                    className={`min-h-11 rounded-full border px-3.5 text-sm font-semibold transition-colors ${
                      selected
                        ? "border-pine bg-pine text-white"
                        : "border-paper-deep bg-card text-ink-soft hover:bg-paper"
                    }`}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>
          </section>

          <section aria-labelledby="puzzle-list-heading">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="puzzle-list-heading"
                className="font-display text-xl font-semibold text-ink"
              >
                {focus === "crush" ? "Crush" : `${band} · ${focusLabel(focus)}`}
              </h2>
              {!loading && !loadError && (
                <span className="text-sm text-ink-soft">
                  {puzzles.length} loaded
                </span>
              )}
            </div>

            {loading && (
              <p role="status" className="mt-2 text-sm text-ink-soft">
                Loading puzzles for this band and focus…
              </p>
            )}
            {loadError && (
              <div
                role="alert"
                className="mt-2 rounded-2xl border border-brick/20 bg-brick-soft p-4 text-sm text-brick"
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
                    className="min-h-11 rounded-xl bg-pine px-4 text-sm font-semibold text-white"
                  >
                    Play puzzle of the day
                  </button>
                </div>
              </div>
            )}
            {!loading && !loadError && focus !== "own-game" && focus !== "crush" && puzzles.length === 0 && (
              <p className="mt-2 rounded-2xl bg-paper p-4 text-sm text-ink-soft">
                No puzzles are available for this band and focus.
              </p>
            )}

            {focus === "crush" && (
              <div className="mt-3 space-y-4">
                <p className="rounded-2xl bg-paper p-4 text-sm leading-relaxed text-ink-soft">
                  Crush opponent mistakes: find the winning reply after a blunder or
                  mistake in your latest Chess.com games.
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
                    Save your Chess.com username in Settings first.
                  </p>
                )}
                {coachRun?.running && (
                  <p role="status" className="text-sm text-ink-soft">
                    {coachRun.text} ({Math.round(coachRun.percent)}%)
                  </p>
                )}
                {mappedCrush.length === 0 ? (
                  <p className="rounded-2xl bg-paper p-4 text-sm text-ink-soft">
                    No crush puzzles yet. Tap Get latest games to analyse your latest
                    games and find opponent mistakes to punish.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {mappedCrush.map(({ puzzle, record }) => {
                      const card = progress.cards[record.id];
                      const due = !card || card.due <= today;
                      return (
                        <li
                          key={record.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-paper-deep bg-card p-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">{puzzle.title}</p>
                            <p className="text-ink-soft">
                              vs {puzzle.source.opponent} · move{" "}
                              {puzzle.source.moveNumber} · opponent played{" "}
                              {puzzle.source.playedSan} ·{" "}
                              {due ? "Due today" : `Due ${card.due}`}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPersonalCardId(record.id)}
                            className="min-h-11 shrink-0 rounded-xl bg-pine px-4 text-sm font-semibold text-white"
                          >
                            Practise
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {focus === "own-game" && (
              <div className="mt-3 space-y-4">
                {mappedPersonal.length === 0 && openingCards.length === 0 && (
                  <p className="rounded-2xl bg-paper p-4 text-sm text-ink-soft">
                    Analyse your games or import a coach pack in Settings to see your
                    own-game puzzles and opening cards here.
                  </p>
                )}
                {mappedPersonal.length > 0 && (
                  <div>
                    <h3 className="font-display text-lg font-semibold text-ink">
                      Personal puzzles
                    </h3>
                    <ul className="mt-2 space-y-2">
                      {mappedPersonal.map(({ puzzle, record }) => {
                        const card = progress.cards[record.id];
                        const due = !card || card.due <= today;
                        return (
                          <li
                            key={record.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-paper-deep bg-card p-3 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-ink">{puzzle.title}</p>
                              <p className="text-ink-soft">
                                vs {puzzle.source.opponent} · move{" "}
                                {puzzle.source.moveNumber} ·{" "}
                                {due ? "Due today" : `Due ${card.due}`}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPersonalCardId(record.id)}
                              className="min-h-11 shrink-0 rounded-xl bg-pine px-4 text-sm font-semibold text-white"
                            >
                              Start
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                {openingCards.length > 0 && (
                  <div>
                    <h3 className="font-display text-lg font-semibold text-ink">
                      Opening cards
                    </h3>
                    <ul className="mt-2 space-y-2">
                      {openingCards.map((cardDef) => {
                        const card = progress.cards[cardDef.id];
                        const due = !card || card.due <= today;
                        return (
                          <li
                            key={cardDef.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-paper-deep bg-card p-3 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-ink">{cardDef.title}</p>
                              <p className="text-ink-soft">
                                {due ? "Due today" : `Due ${card.due}`} ·{" "}
                                {cardDef.sourceCount}{" "}
                                {cardDef.sourceCount === 1 ? "game" : "games"}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setOpeningCardId(cardDef.id)}
                              className="min-h-11 shrink-0 rounded-xl bg-pine px-4 text-sm font-semibold text-white"
                            >
                              Start
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {puzzles.length > 0 && (
              <>
                <ul className="mt-3 space-y-2">
                  {puzzles.slice(0, visibleCount).map((puzzle) => (
                    <li
                      key={puzzle.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-paper-deep bg-card p-3"
                    >
                      <div className="min-w-0 text-sm">
                        <p className="font-semibold text-ink">
                          Rating {puzzle.rating} · {puzzle.band}
                        </p>
                        <p className="mt-0.5 text-ink-soft">
                          {focusLabel(puzzle.focus)}
                          {puzzle.themes.length > 0
                            ? ` · ${puzzle.themes.join(", ")}`
                            : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => startPuzzle(puzzle)}
                        className="min-h-11 shrink-0 rounded-xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
                      >
                        Start
                      </button>
                    </li>
                  ))}
                </ul>
                {puzzles.length > visibleCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + 20)}
                    className="mt-3 min-h-11 w-full rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink"
                  >
                    Show more puzzles
                  </button>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}


