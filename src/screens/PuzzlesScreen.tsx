import type { OpeningPositionRef } from "../lib/londonOpeningPosition";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { DecodedPuzzlePack, PuzzleRecord } from "../lib/codec";
import type { CoachOpeningCard, CoachPack } from "../lib/coachPack";
import {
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
  puzzlesNextLabel,
  selectPuzzleOfDayRecord,
  todaySetTarget,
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
import {
  Alert,
  Button,
  Eyebrow,
  IconButton,
  ScreenHeader,
  StickyNext,
} from "../components/ui";
import { CloseIcon } from "../components/Icons";
import {
  INITIAL_PUZZLES_VISIBLE,
  type BoardPlayerMode,
  type LastSetSummary,
  type PuzzlesUiState,
  type ShowLineContext,
} from "../components/todayModel";

export type PuzzleMode = "puzzles" | "my-games";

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
  onOpeningCardAttempt: (
    card: CoachOpeningCard,
    passed: boolean,
    fromToday: boolean,
  ) => void;
  onShowPosition: (position: OpeningPositionRef, context?: ShowLineContext) => void;
  puzzlesUi: PuzzlesUiState;
  onPuzzlesUiChange: Dispatch<SetStateAction<PuzzlesUiState>>;
  setOrigin: "today" | "puzzles";
  onSetOriginChange: (origin: "today" | "puzzles") => void;
  onSetFinished: (summary: LastSetSummary) => void;
  autoStartSet?: boolean;
  onAutoStartHandled?: () => void;
  revealCardId?: string | null;
  onRevealHandled?: () => void;
  onBoardPlayerChange?: (mode: BoardPlayerMode) => void;
}

interface SequenceState {
  puzzles: PuzzleRecord[];
  index: number;
  solvedFirstTry: number;
  attempted: number;
  origin: "today" | "puzzles";
  band: BandId;
  focus: PuzzleFocusFilter;
  isPotd?: boolean;
  potdDate?: string;
}

function pickFocusForSet(
  focus: PuzzleFocusFilter,
): "all" | "london" | "caro-kann" | "middlegame-tactics" {
  return focus === "london" ||
    focus === "caro-kann" ||
    focus === "middlegame-tactics"
    ? focus
    : "all";
}

const PUZZLE_MODES: ReadonlyArray<{ id: PuzzleMode; label: string }> = [
  { id: "puzzles", label: "Puzzles" },
  { id: "my-games", label: "My games" },
];

const PAGE_STEP_ROWS = 20;
const ROW_BUTTON_CLASS =
  "flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-paper-deep bg-card px-4 py-2 text-left text-sm transition-colors hover:bg-paper";

export function PuzzlesScreen({
  progress,
  corePack,
  coreError,
  onRetryCore,
  onPuzzleAttempt,
  coachPack = null,
  onOpeningCardAttempt,
  onShowPosition,
  puzzlesUi,
  onPuzzlesUiChange,
  setOrigin,
  onSetOriginChange,
  onSetFinished,
  autoStartSet = false,
  onAutoStartHandled,
  revealCardId = null,
  onRevealHandled,
  onBoardPlayerChange,
}: PuzzlesScreenProps) {
  const rewards = progress.rewards ?? emptyRewards();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [personalCardId, setPersonalCardId] = useState<string | null>(null);
  const [openingCardId, setOpeningCardId] = useState<string | null>(null);
  const [puzzles, setPuzzles] = useState<PuzzleRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [sequence, setSequence] = useState<SequenceState | null>(null);
  const [summary, setSummary] = useState<LastSetSummary | null>(null);
  const [startingSet, setStartingSet] = useState(false);
  const [setError, setSetError] = useState<string | null>(null);
  const autoStartedRef = useRef(false);
  const listScrollRef = useRef<{ y: number; key?: string } | null>(null);
  const plannedBand = plannedPuzzleBand(progress.profile, rewards);
  const plannedFocusValue = plannedFocus(rewards);
  const band = puzzlesUi.band ?? plannedBand;
  const focus: PuzzleFocusFilter =
    puzzlesUi.focus ?? (plannedFocusValue === "all" ? "all" : plannedFocusValue);
  const visibleCount = puzzlesUi.visibleCount;
  const mode = puzzlesUi.mode;
  const setMode = (next: PuzzleMode) =>
    onPuzzlesUiChange((current) => ({ ...current, mode: next }));
  const setBand = (next: BandId) =>
    onPuzzlesUiChange((current) => ({
      ...current,
      band: next,
      visibleCount: INITIAL_PUZZLES_VISIBLE,
    }));
  const setFocus = (next: PuzzleFocusFilter) =>
    onPuzzlesUiChange((current) => ({
      ...current,
      focus: next,
      visibleCount: INITIAL_PUZZLES_VISIBLE,
    }));
  const setVisibleCount = (updater: (count: number) => number) =>
    onPuzzlesUiChange((current) => ({
      ...current,
      visibleCount: updater(current.visibleCount),
    }));
  const today = todayISO();
  const todayPotdId = corePack
    ? selectPuzzleOfDayRecord(corePack, today).id
    : null;
  const todayTarget = todaySetTarget({
    band,
    focus,
    plannedBand,
    plannedFocus: plannedFocusValue,
  });
  const targetStats = puzzleBandStats(rewards, todayTarget.band, {
    excludePotdId: todayPotdId,
    potdDate: today,
  });

  useEffect(() => {
    if (!corePack) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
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
    listScrollRef.current = { y: window.scrollY, key: `puzzle-${puzzle.id}` };
    setSummary(null);
    setSequence({
      puzzles: [puzzle],
      index: 0,
      solvedFirstTry: 0,
      attempted: 0,
      origin: "puzzles",
      band,
      focus,
      isPotd,
      potdDate: isPotd ? todayISO() : undefined,
    });
  };

  const pickSetFor = async (
    pack: DecodedPuzzlePack,
    targetBand: BandId,
    targetFocus: PuzzleFocusFilter,
  ) => {
    const loaded = await loadPuzzlesForFilter(pack, targetBand, targetFocus);
    const potd = selectPuzzleOfDayRecord(pack, today);
    return pickPuzzleSet(
      loaded,
      rewards,
      targetBand,
      pickFocusForSet(targetFocus),
      5,
      [potd.id],
    );
  };

  const startSet = async (
    targetBand: BandId,
    targetFocus: PuzzleFocusFilter,
    origin: "today" | "puzzles" = "puzzles",
  ) => {
    if (!corePack) return;
    setStartingSet(true);
    setSetError(null);
    setSummary(null);
    try {
      const picked = await pickSetFor(corePack, targetBand, targetFocus);
      if (picked.length === 0) {
        setSequence(null);
        setSetError("No puzzles are available in this band and focus yet.");
        return;
      }
      onPuzzlesUiChange((current) => ({
        ...current,
        mode: "puzzles",
        band: targetBand,
        focus: targetFocus,
        visibleCount: INITIAL_PUZZLES_VISIBLE,
      }));
      onSetOriginChange(origin);
      setSequence({
        puzzles: picked,
        index: 0,
        solvedFirstTry: 0,
        attempted: 0,
        origin,
        band: targetBand,
        focus: targetFocus,
      });
    } catch (error) {
      setSequence(null);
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
    void startSet(plannedBand, plannedFocusValue, setOrigin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartSet, corePack]);

  useEffect(() => {
    if (!revealCardId || mode !== "my-games") return;
    const node = Array.from(
      document.querySelectorAll<HTMLElement>("[data-opening-card-id]"),
    ).find((element) => element.dataset.openingCardId === revealCardId);
    node?.scrollIntoView({ block: "center" });
    onRevealHandled?.();
  }, [revealCardId, mode, onRevealHandled]);

  const finishSet = (current: SequenceState, endedEarly: boolean) => {
    const finished: LastSetSummary = {
      total: current.puzzles.length,
      solvedFirstTry: current.solvedFirstTry,
      attempted: Math.min(current.puzzles.length, current.attempted),
      endedEarly,
    };
    onSetFinished(finished);
    setSummary(current.origin === "today" ? null : finished);
    setSequence(null);
  };

  const handleNext = () => {
    if (!sequence) return;
    if (sequence.index + 1 < sequence.puzzles.length) {
      setSequence({ ...sequence, index: sequence.index + 1 });
    }
  };

  const handleAnotherSet = async () => {
    if (!corePack || !sequence || startingSet) return;
    const previous = sequence;
    const targetBand = previous.band ?? band;
    const targetFocus = previous.focus ?? focus;
    setStartingSet(true);
    setSetError(null);
    try {
      const picked = await pickSetFor(corePack, targetBand, targetFocus);
      if (picked.length === 0) {
        finishSet(previous, false);
        setSetError("No more puzzles in this band and focus yet.");
        return;
      }
      onSetFinished({
        total: previous.puzzles.length,
        solvedFirstTry: previous.solvedFirstTry,
        attempted: Math.min(previous.puzzles.length, previous.attempted),
        endedEarly: false,
      });
      setSequence({
        puzzles: picked,
        index: 0,
        solvedFirstTry: 0,
        attempted: 0,
        origin: previous.origin,
        band: targetBand,
        focus: targetFocus,
      });
    } catch (error) {
      finishSet(previous, true);
      setSetError(
        error instanceof Error && error.message
          ? error.message
          : "Couldn't load the puzzle set. Try again.",
      );
    } finally {
      setStartingSet(false);
    }
  };

  const handlePracticeMore = () => {
    if (!sequence) return;
    const potdPuzzle = sequence.puzzles[0];
    const potdBand =
      potdPuzzle?.band && (BAND_IDS as readonly string[]).includes(potdPuzzle.band)
        ? (potdPuzzle.band as BandId)
        : (sequence.band ?? band);
    void startSet(potdBand, "all", "puzzles");
  };

  const handleSolved = (firstTry: boolean) => {
    setSequence((current) =>
      current
        ? {
            ...current,
            solvedFirstTry: current.solvedFirstTry + (firstTry ? 1 : 0),
          }
        : current,
    );
  };
  const recordSequenceAttempt: typeof onPuzzleAttempt = (...args) => {
    const reward = onPuzzleAttempt(...args);
    setSequence((current) =>
      current
        ? { ...current, attempted: Math.max(current.attempted, current.index + 1) }
        : current,
    );
    return reward;
  };

  const mappedPersonal = coachPack ? mapCoachPackPuzzles(coachPack) : [];
  const openingCards = coachPack
    ? mapOpeningCards(coachPack)
        .filter((entry) => entry.valid)
        .map((entry) => entry.card)
    : [];
  const activePersonal = personalCardId
    ? mappedPersonal.find((entry) => entry.puzzle.id === personalCardId)
    : undefined;
  const activeOpeningCard = openingCardId
    ? openingCards.find((card) => card.id === openingCardId)
    : undefined;

  const playerMode: BoardPlayerMode = activePersonal
    ? "solver"
    : activeOpeningCard
      ? "oneScreen"
      : sequence
        ? "solver"
        : "none";
  useEffect(() => {
    onBoardPlayerChange?.(playerMode);
    return () => {
      if (playerMode !== "none") onBoardPlayerChange?.("none");
    };
  }, [playerMode, onBoardPlayerChange]);

  useLayoutEffect(() => {
    if (sequence || activePersonal || activeOpeningCard) return;
    const saved = listScrollRef.current;
    if (!saved) return;
    listScrollRef.current = null;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (saved.y <= max) {
      window.scrollTo({ top: saved.y, left: 0, behavior: "auto" });
      return;
    }
    const row = saved.key
      ? Array.from(document.querySelectorAll<HTMLElement>("[data-row-key]")).find(
          (element) => element.dataset.rowKey === saved.key,
        )
      : null;
    if (row) {
      row.scrollIntoView({ block: "center" });
    } else {
      window.scrollTo({ top: max, left: 0, behavior: "auto" });
    }
  }, [sequence, activePersonal, activeOpeningCard, puzzles, loading, mode]);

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
        onShowPosition={(position) =>
          onShowPosition(position, {
            returnTo: "puzzles",
            cardId: activeOpeningCard.id,
          })
        }
        onExit={() => setOpeningCardId(null)}
        exitLabel="Back to puzzles"
      />
    );
  }

  if (sequence) {
    const current = sequence.puzzles[sequence.index];
    const count = sequence.puzzles.length;
    const hasNext = sequence.index + 1 < count;
    const isMulti = count > 1;
    const isPotd = Boolean(sequence.isPotd);
    const nextLabel = puzzlesNextLabel({ count, isPotd, hasNext });
    return (
      <PuzzlePlayer
        key={current.id}
        puzzle={current}
        isPotd={sequence.isPotd}
        potdDate={sequence.potdDate}
        onRecordAttempt={recordSequenceAttempt}
        onExit={() => {
          if (isMulti) finishSet(sequence, hasNext);
          else setSequence(null);
        }}
        exitLabel={isMulti ? (hasNext ? "End set" : "Finish set") : "Back to puzzles"}
        onSolved={handleSolved}
        onNext={
          isMulti
            ? hasNext
              ? handleNext
              : () => void handleAnotherSet()
            : isPotd
              ? handlePracticeMore
              : undefined
        }
        nextLabel={nextLabel ?? undefined}
        sessionInfo={isMulti ? { index: sequence.index, total: count } : null}
      />
    );
  }

  const attemptedPuzzleIds = new Set([
    ...Object.keys(rewards.puzzleLog),
    ...rewards.puzzleLedger,
  ]);
  const unattemptedCount = puzzles.filter(
    (puzzle) => !attemptedPuzzleIds.has(puzzle.id),
  ).length;

  return (
    <div className="space-y-5 pb-20">
      <ScreenHeader
        eyebrow="Practice"
        title="Puzzles"
        subtitle="Find the best move from each position."
      />

      <section>
        <div
          role="radiogroup"
          aria-label="Puzzle mode"
          className="grid grid-cols-2 gap-1 rounded-2xl border border-paper-deep bg-card p-1"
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
        <Alert
          tone={summary.endedEarly ? "info" : "success"}
          action={
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void startSet(band, focus, "puzzles")}
              >
                Start another set
              </Button>
              <IconButton
                aria-label="Dismiss summary"
                onClick={() => setSummary(null)}
              >
                <CloseIcon className="h-5 w-5" aria-hidden="true" />
              </IconButton>
            </>
          }
        >
          {summary.endedEarly
            ? `Set ended early — ${summary.attempted} of ${summary.total} attempted, ${summary.solvedFirstTry} first try`
            : `Puzzle set complete — solved first try: ${summary.solvedFirstTry}/${summary.total}.`}
        </Alert>
      )}
      {setError && <Alert tone="danger">{setError}</Alert>}

      {coreError && (
        <Alert tone="danger">
          <p>{coreError}</p>
          <Button variant="secondary" size="sm" className="mt-2" onClick={onRetryCore}>
            Retry
          </Button>
        </Alert>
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
              Band <strong className="font-semibold text-ink">{todayTarget.band}</strong> ·
              Focus{" "}
              <strong className="font-semibold text-ink">
                {puzzleFocusLabel(todayTarget.focus)}
              </strong>{" "}
              · {targetStats.firstTrySolved}/{targetStats.attempted} first try
            </p>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              5 puzzles per set — unattempted first. Tap again for another set.
            </p>
            <Button
              variant="secondary"
              block
              className="mt-3"
              disabled={!corePack || startingSet}
              onClick={() =>
                void startSet(todayTarget.band, todayTarget.focus, "puzzles")
              }
            >
              {startingSet ? "Loading puzzle set…" : todayTarget.buttonLabel}
            </Button>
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
                      {puzzles.length} loaded · {unattemptedCount} unattempted
                    </span>
                  )}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  aria-expanded={filtersOpen}
                  aria-controls="puzzle-filters"
                  onClick={() => setFiltersOpen((open) => !open)}
                >
                  Filters ({activePuzzleFilterCount(focus)})
                </Button>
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
                      <Eyebrow as="p" id="band-heading">
                        Band
                      </Eyebrow>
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
                      <Eyebrow as="p" id="focus-heading">
                        Focus
                      </Eyebrow>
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
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setRetryNonce((n) => n + 1)}
                    >
                      Retry
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        startPuzzle(selectPuzzleOfDayRecord(corePack, todayISO()), true)
                      }
                    >
                      Play puzzle of the day
                    </Button>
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
                            data-row-key={`puzzle-${puzzle.id}`}
                            className={ROW_BUTTON_CLASS}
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
                    <Button
                      variant="secondary"
                      size="sm"
                      block
                      className="mt-3"
                      onClick={() => setVisibleCount((n) => n + PAGE_STEP_ROWS)}
                    >
                      Show more puzzles
                    </Button>
                  )}
                </>
              )}
            </section>
          )}

          <StickyNext label="Puzzles next step">
            <Button
              variant="primary"
              block
              disabled={!corePack || startingSet}
              onClick={() =>
                void startSet(todayTarget.band, todayTarget.focus, "puzzles")
              }
            >
              {startingSet ? "Loading puzzle set…" : todayTarget.buttonLabel}
            </Button>
          </StickyNext>
        </>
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
              <Eyebrow as="p">Personal puzzles</Eyebrow>
              <ul className="mt-2 space-y-2">
                {mappedPersonal.map(({ puzzle, record }) => {
                  const card = progress.cards[record.id];
                  const due = !card || card.due <= today;
                  return (
                    <li key={record.id}>
                      <button
                        type="button"
                        onClick={() => {
                          listScrollRef.current = {
                            y: window.scrollY,
                            key: `personal-${record.id}`,
                          };
                          setPersonalCardId(record.id);
                        }}
                        aria-label={`Start ${puzzle.title}`}
                        data-row-key={`personal-${record.id}`}
                        className={ROW_BUTTON_CLASS}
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
              <Eyebrow as="p">Opening cards</Eyebrow>
              <ul className="mt-2 space-y-2">
                {openingCards.map((cardDef) => {
                  const card = progress.cards[cardDef.id];
                  const due = !card || card.due <= today;
                  return (
                    <li key={cardDef.id}>
                      <button
                        type="button"
                        onClick={() => {
                          listScrollRef.current = {
                            y: window.scrollY,
                            key: `card-${cardDef.id}`,
                          };
                          setOpeningCardId(cardDef.id);
                        }}
                        data-opening-card-id={cardDef.id}
                        data-row-key={`card-${cardDef.id}`}
                        aria-label={`Start ${cardDef.title}`}
                        className={ROW_BUTTON_CLASS}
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
