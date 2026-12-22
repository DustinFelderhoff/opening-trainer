import { lazy, Suspense, useState } from "react";
import { OPENING_GROUPS } from "../data";
import type { DecodedPuzzlePack, PuzzleRecord } from "../lib/codec";
import { CHECKPOINT_BY_ID } from "../lib/checkpoints";
import type { DailyPlan } from "../lib/plan";
import { selectPuzzleOfDayRecord } from "../lib/puzzleContent";
import {
  dueLineIds,
  introducedTodayCount,
  lineStatus,
  NEW_LINES_PER_DAY,
  remainingNewAllowance,
  unintroducedLineIds,
} from "../lib/progress";
import type { CoachOpeningCard, CoachPack } from "../lib/coachPack";
import { dueCoachOpeningCardIds, dueCoachPuzzleIds } from "../lib/coachPack";
import { mapCoachPackPuzzles, mapOpeningCards } from "../lib/coachPack";
import {
  BADGE_DEFINITIONS,
  emptyRewards,
  levelProgress,
  plannedFocus,
  plannedPuzzleBand,
  puzzleBandStats,
  xpForLevel,
} from "../lib/rewards";
import type { PuzzleAttemptPayload, PuzzleAttemptReward } from "../lib/puzzle";
import { OpeningCardPlayer } from "./OpeningCardPlayer";
import { activeStreak, emptyStreakMeta, streakStatus } from "../lib/streak";
import type { ProgressData, Repertoire } from "../lib/types";
import { ChevronDownIcon, ChevronRightIcon, PlayIcon } from "../components/Icons";
import { InstallRow } from "../components/InstallRow";
import { ChesscomGames } from "../components/ChesscomGames";
import {
  fromGamesSummary,
  moreSummary,
  pickPrimaryAction,
  upNextStatusLine,
} from "../components/todayModel";
import { CheckpointPlayer } from "./CheckpointPlayer";
import { PuzzlePlayer } from "./PuzzlePlayer";

const LazyGameReview = lazy(() =>
  import("../components/GameReview").then((module) => ({
    default: module.GameReview,
  })),
);

export interface SessionSummary {
  total: number;
  passed: number;
  failed: number;
}

interface TodayScreenProps {
  progress: ProgressData;
  repertoire: Repertoire;
  today: string;
  lastSummary: SessionSummary | null;
  badgeAnnouncements?: string[];
  onOpenRewards?: () => void;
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
  onShowLine: (lineId: string) => void;
  onOpenPlan?: () => void;
  onOpenFocusFlow?: () => void;
  focusSummary?: { title: string; done: number; total: number } | null;
  onStartPuzzleSet?: () => void;
  plan?: DailyPlan | null;
  gateRunning?: boolean;
  onCheckpointAttempt: (checkpointId: string, correct: boolean) => void;
  onStartReview: () => void;
  coachRun?: {
    running: boolean;
    text: string;
    percent: number;
    result: string | null;
    error: string | null;
  };
  onAnalyseGames?: () => void;
  onCancelAnalysis?: () => void;
  onOpenCrush?: () => void;
  onOpenSettings?: () => void;
}

function formatDateLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

const EYEBROW_CLASS =
  "text-sm font-bold uppercase tracking-[0.14em] text-ink-soft";
const OUTLINE_BUTTON_CLASS =
  "min-h-11 rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep";
const FILLED_PRIMARY_CLASS =
  "mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-pine px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-pine-light active:scale-[0.99]";

export function TodayScreen({
  progress,
  repertoire,
  today,
  lastSummary,
  badgeAnnouncements = [],
  onOpenRewards,
  corePack,
  coreError,
  onRetryCore,
  onPuzzleAttempt,
  coachPack = null,
  onOpeningCardAttempt,
  onShowLine,
  onOpenPlan,
  onOpenFocusFlow,
  focusSummary = null,
  onStartPuzzleSet,
  plan = null,
  gateRunning = false,
  onCheckpointAttempt,
  onStartReview,
  coachRun,
  onAnalyseGames,
  onCancelAnalysis,
  onOpenCrush,
  onOpenSettings,
}: TodayScreenProps) {
  const [showPotd, setShowPotd] = useState(false);
  const [reviewGameId, setReviewGameId] = useState<string | null>(null);
  const [showCheckpointId, setShowCheckpointId] = useState<string | null>(null);
  const [fromGamesOpen, setFromGamesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [personalSession, setPersonalSession] = useState<{
    ids: string[];
    index: number;
  } | null>(null);
  const [openingSession, setOpeningSession] = useState<{
    ids: string[];
    index: number;
  } | null>(null);
  const rewards = progress.rewards ?? emptyRewards();
  const rewardsXp = rewards.xp;
  const level = levelProgress(rewardsXp);
  const nextLevelXp = xpForLevel(level.level + 1);
  const plannedBand = plan?.puzzles.band ?? plannedPuzzleBand(progress.profile, rewards);
  const planned = plan?.puzzles.focus ?? plannedFocus(rewards);
  const plannedStats = puzzleBandStats(rewards, plannedBand);
  const potdEntry = plan?.puzzleOfTheDay ?? rewards.potdLog[today];
  const potdPuzzle = corePack ? selectPuzzleOfDayRecord(corePack, today) : null;
  const potdState =
    potdEntry && potdEntry.solved && potdEntry.firstTrySolved
      ? "Solved"
      : potdEntry && (potdEntry.attempts > 0 || potdEntry.solved)
        ? "Failed"
        : "Not started";
  const focusLabel =
    planned === "all"
      ? "All"
      : planned === "caro-kann"
        ? "Caro-Kann"
        : planned === "middlegame-tactics"
          ? "Middlegame tactics"
          : "London";
  const dueCount = plan?.lineReview.due.length ?? dueLineIds(repertoire, progress, today).length;
  const remainingNew = remainingNewAllowance(progress, today);
  const unintroducedCount = unintroducedLineIds(repertoire, progress).length;
  const newPlanned =
    plan?.lineReview.newLines.length ?? Math.min(remainingNew, unintroducedCount);
  const queueLength = plan?.lineReview.queue.length ?? dueCount + newPlanned;
  const introducedToday = introducedTodayCount(progress, today);
  const activeCheckpoint = showCheckpointId
    ? CHECKPOINT_BY_ID.get(showCheckpointId)
    : undefined;
  const mappedPersonal = coachPack ? mapCoachPackPuzzles(coachPack) : [];
  const validOpeningCards = coachPack
    ? mapOpeningCards(coachPack)
        .filter((entry) => entry.valid)
        .map((entry) => entry.card)
    : [];
  const personalById = new Map(
    mappedPersonal.map((entry) => [entry.puzzle.id, entry] as const),
  );
  const openingById = new Map(
    validOpeningCards.map((card) => [card.id, card] as const),
  );
  const duePersonalIds = (
    plan?.personal.duePuzzleIds ?? dueCoachPuzzleIds(coachPack, progress, today)
  ).filter((id) => personalById.has(id));
  const dueOpeningIds = (
    plan?.personal.dueOpeningCardIds ??
    dueCoachOpeningCardIds(coachPack, progress, today)
  ).filter((id) => openingById.has(id));
  const crushCount = coachPack?.crushPuzzles?.length ?? 0;
  const reviewGame = reviewGameId
    ? coachPack?.games.find((game) => game.id === reviewGameId && game.review) ?? null
    : null;

  if (reviewGame) {
    return (
      <Suspense
        fallback={
          <p role="status" className="text-sm text-ink-soft">
            Loading game review…
          </p>
        }
      >
        <LazyGameReview
          game={reviewGame}
          onExit={() => setReviewGameId(null)}
        />
      </Suspense>
    );
  }

  if (personalSession) {
    const currentId = personalSession.ids[personalSession.index];
    const activePersonal = currentId ? personalById.get(currentId) : undefined;
    if (activePersonal) {
      const hasNext = personalSession.index + 1 < personalSession.ids.length;
      return (
        <PuzzlePlayer
          key={activePersonal.record.id}
          puzzle={activePersonal.record}
          coachPuzzle={activePersonal.puzzle}
          fromToday
          onRecordAttempt={onPuzzleAttempt}
          onExit={() => setPersonalSession(null)}
          exitLabel="Back to Today"
          onNext={
            hasNext
              ? () =>
                  setPersonalSession((current) =>
                    current ? { ...current, index: current.index + 1 } : current,
                  )
              : undefined
          }
          nextLabel="Next due puzzle"
          sessionInfo={
            personalSession.ids.length > 1
              ? {
                  index: personalSession.index,
                  total: personalSession.ids.length,
                }
              : null
          }
        />
      );
    }
  }
  if (openingSession) {
    const currentId = openingSession.ids[openingSession.index];
    const activeCard = currentId ? openingById.get(currentId) : undefined;
    if (activeCard) {
      const hasNext = openingSession.index + 1 < openingSession.ids.length;
      return (
        <OpeningCardPlayer
          key={activeCard.id}
          card={activeCard}
          fromToday
          onAttempt={onOpeningCardAttempt}
          onShowLine={onShowLine}
          onExit={() => setOpeningSession(null)}
          exitLabel="Back to Today"
          onNext={
            hasNext
              ? () =>
                  setOpeningSession((current) =>
                    current ? { ...current, index: current.index + 1 } : current,
                  )
              : undefined
          }
          nextLabel="Next due card"
          sessionInfo={
            openingSession.ids.length > 1
              ? { index: openingSession.index, total: openingSession.ids.length }
              : null
          }
        />
      );
    }
  }
  if (activeCheckpoint) {
    return (
      <CheckpointPlayer
        key={activeCheckpoint.id}
        checkpoint={activeCheckpoint}
        firstTryState={rewards.checkpointLog[activeCheckpoint.id] ?? null}
        onAttempt={onCheckpointAttempt}
        onExit={() => setShowCheckpointId(null)}
      />
    );
  }
  if (showPotd && potdPuzzle) {
    return (
      <PuzzlePlayer
        key={potdPuzzle.id}
        puzzle={potdPuzzle}
        isPotd
        potdDate={today}
        onRecordAttempt={onPuzzleAttempt}
        onExit={() => setShowPotd(false)}
        exitLabel="Back to Today"
      />
    );
  }
  const visibleCheckpoints = plan
    ? [
        ...plan.checkpoints.suggestedIds,
        ...plan.checkpoints.visibleIds.filter(
          (id) => !plan.checkpoints.suggestedIds.includes(id),
        ),
      ]
        .map((id) => CHECKPOINT_BY_ID.get(id))
        .filter((checkpoint): checkpoint is NonNullable<typeof checkpoint> =>
          Boolean(checkpoint),
        )
    : [];
  const streakMeta = progress.streakMeta ?? emptyStreakMeta();
  const status = streakStatus(progress.streak, streakMeta, today);
  const streakDays = activeStreak(progress.streak, streakMeta, today);
  const isRestToday = streakMeta.autoRestDates.includes(today);

  const statuses = repertoire.openings.map((opening) => lineStatus(progress, opening.id));
  const totalLines = repertoire.openings.length;
  const masteredCount = statuses.filter((lineState) => lineState === "mastered").length;

  const streakHeadline = isRestToday
    ? "Nothing is due today — rest day, your streak is safe."
    : status.state === "grace"
      ? `Grace day used — ${status.graceRemaining} grace ${
          status.graceRemaining === 1 ? "day" : "days"
        } left. Do one item from Today to keep your ${streakDays}-day streak.`
      : status.state === "none" || status.state === "broken"
        ? "Clear one due item from Today to start a streak."
        : streakDays === 1
          ? "One day in. One due item from Today keeps it going."
          : "Keep the habit alive with one due item from Today.";

  const primary = pickPrimaryAction({
    queueLength,
    hasFocusFlow: Boolean(onOpenFocusFlow),
    hasFocusSummary: Boolean(focusSummary),
  });
  const upNextLine = upNextStatusLine({
    queueLength,
    dueCount,
    newPlanned,
    remainingNew,
    newLinesPerDay: NEW_LINES_PER_DAY,
  });
  const showFromGames = Boolean(
    coachPack && (mappedPersonal.length > 0 || validOpeningCards.length > 0),
  );
  const moreSummaryText = moreSummary({
    hasPlan: Boolean(plan),
    checkpointCount: visibleCheckpoints.length,
    hasMyPlan: Boolean(coachPack && onOpenPlan),
    hasPlanNotes: Boolean(plan && plan.reasons.length > 0),
  });

  return (
    <div className="space-y-4">
      <header>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
            Opening Trainer
          </p>
          <p className="text-sm text-ink-soft">{formatDateLabel(today)}</p>
        </div>
        <h1 className="mt-0.5 font-display text-3xl font-semibold leading-tight text-ink">
          Today
        </h1>
      </header>

      <section
        aria-labelledby="up-next-heading"
        className="rounded-2xl bg-sage/60 p-3"
      >
        <h2 id="up-next-heading" className={EYEBROW_CLASS}>
          Up next
        </h2>

        {badgeAnnouncements.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="mt-2 rounded-xl bg-sage/70 px-3 py-2 text-sm font-semibold text-pine"
          >
            {badgeAnnouncements
              .map(
                (id) =>
                  `Badge unlocked: ${
                    BADGE_DEFINITIONS.find((badge) => badge.id === id)?.name ?? id
                  }`,
              )
              .join(" · ")}
          </div>
        )}

        <p className="mt-1 text-base font-semibold text-ink">{upNextLine}</p>

        {primary.kind === "review" && (
          <button
            type="button"
            onClick={onStartReview}
            className={FILLED_PRIMARY_CLASS}
          >
            <PlayIcon className="h-5 w-5" />
            Start review
          </button>
        )}
        {primary.kind === "focus" && onOpenFocusFlow && (
          <button
            type="button"
            onClick={onOpenFocusFlow}
            className={FILLED_PRIMARY_CLASS}
          >
            <PlayIcon className="h-5 w-5" />
            {primary.label}
          </button>
        )}

        {queueLength > 0 && onOpenFocusFlow && (
          <button
            type="button"
            onClick={onOpenFocusFlow}
            className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-1 text-left text-sm font-semibold text-pine hover:underline"
          >
            <span className="min-w-0">
              {focusSummary ? "Continue learning" : "Start focus flow"}
              <span className="font-normal text-ink-soft">
                {" "}
                ·{" "}
                {focusSummary
                  ? `${focusSummary.title} · ${focusSummary.done} of ${focusSummary.total} steps`
                  : "guided lessons, drills and puzzles"}
              </span>
            </span>
            <ChevronRightIcon className="h-5 w-5 shrink-0" />
          </button>
        )}

        {focusSummary && onOpenFocusFlow && (
          <div
            role="progressbar"
            aria-label={`${focusSummary.title} focus flow progress`}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, focusSummary.total)}
            aria-valuenow={focusSummary.done}
            className="mt-1 h-1 overflow-hidden rounded-full bg-sand"
          >
            <div
              className="h-full rounded-full bg-amber transition-[width]"
              style={{
                width: `${
                  focusSummary.total > 0
                    ? Math.round((focusSummary.done / focusSummary.total) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        )}

        {queueLength > 0 ? (
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Clean drill = longer interval; slip = due today.
          </p>
        ) : (
          <p className="mt-1 rounded-xl bg-sage/70 px-3 py-2 text-sm leading-relaxed text-pine">
            All caught up. Pick any line in <strong>Openings</strong> to practise
            freely.
          </p>
        )}

        {lastSummary && (
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Last session: {lastSummary.passed} passed, {lastSummary.failed} to
            revisit
            {lastSummary.total === 1
              ? " (1 line)"
              : ` (${lastSummary.total} lines)`}
            .
          </p>
        )}
      </section>

      <section
        aria-labelledby="practice-heading"
        className="rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
      >
        <h2 id="practice-heading" className={EYEBROW_CLASS}>
          Today&apos;s practice
        </h2>

        <div className="mt-2">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <p className="text-base font-semibold text-ink">Puzzle of the day</p>
              {potdPuzzle && (
                <p className="text-sm text-ink-soft">{potdState}</p>
              )}
            </div>
            {coreError ? (
              <div role="alert" className="mt-1 text-sm text-brick">
                <p>{coreError}</p>
                <button
                  type="button"
                  onClick={onRetryCore}
                  className="mt-2 min-h-11 rounded-xl border border-brick/30 bg-card px-4 text-sm font-semibold text-ink"
                >
                  Retry
                </button>
              </div>
            ) : potdPuzzle ? (
              <>
                <p className="mt-0.5 text-sm leading-snug text-ink-soft">
                  Rating {potdPuzzle.rating} · {potdPuzzle.band} ·{" "}
                  {potdPuzzle.focus.replace(/_/g, " ")}
                </p>
                <span id="potd-help" className="sr-only text-sm">
                  First-try solve earns +5 XP once today. Works offline. Same
                  puzzle for everyone all day.
                  {potdPuzzle.themes.length > 0
                    ? ` Themes: ${potdPuzzle.themes.join(", ")}.`
                    : ""}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPotd(true)}
                  aria-describedby="potd-help"
                  className={`mt-2 w-full ${OUTLINE_BUTTON_CLASS}`}
                >
                  {potdState === "Not started"
                    ? "Solve puzzle of the day"
                    : "Try puzzle of the day again"}
                </button>
              </>
            ) : (
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                Loading puzzle of the day…
              </p>
            )}
          </div>

          <div className="border-t border-paper-deep pt-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-base font-semibold text-ink">Today&apos;s set</p>
                <p className="mt-0.5 text-sm leading-snug text-ink-soft">
                  {plannedBand} · {focusLabel} ·{" "}
                  {plannedStats.firstTrySolved}/{plannedStats.attempted} first try
                </p>
              </div>
              {onStartPuzzleSet && (
                <button
                  type="button"
                  onClick={onStartPuzzleSet}
                  className="min-h-11 shrink-0 rounded-xl border border-paper-deep bg-paper px-3 text-sm font-semibold text-ink hover:bg-paper-deep"
                >
                  Start puzzle set
                </button>
              )}
            </div>
          </div>

          {showFromGames && (
            <div className="border-t border-paper-deep pt-2">
              <button
                type="button"
                onClick={() => setFromGamesOpen((value) => !value)}
                aria-expanded={fromGamesOpen}
                aria-controls="from-games-body"
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-1 py-0.5 text-left hover:bg-paper"
              >
                <span className="min-w-0">
                  <span className="block text-base font-semibold text-ink">
                    From your games
                  </span>
                  <span className="block text-sm text-ink-soft">
                    {fromGamesSummary(
                      duePersonalIds.length,
                      dueOpeningIds.length,
                    )}
                  </span>
                </span>
                <ChevronDownIcon
                  className={`h-5 w-5 shrink-0 text-ink-soft transition-transform ${
                    fromGamesOpen ? "rotate-180" : "-rotate-90"
                  }`}
                />
              </button>
              <div
                id="from-games-body"
                hidden={!fromGamesOpen}
                className="mt-2 space-y-2"
              >
                {mappedPersonal.length > 0 && (
                  <div className="rounded-xl bg-paper p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-base font-semibold text-ink">
                        Personal puzzles
                      </p>
                      <p className="text-sm font-semibold text-ink-soft">
                        {duePersonalIds.length} due today
                      </p>
                    </div>
                    {duePersonalIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPersonalSession({
                            ids: [...duePersonalIds],
                            index: 0,
                          })
                        }
                        className={`mt-2 w-full ${OUTLINE_BUTTON_CLASS}`}
                      >
                        Practise due personal puzzles ({duePersonalIds.length})
                      </button>
                    ) : (
                      <p className="mt-1 text-sm text-ink-soft">
                        No personal puzzles due today.
                      </p>
                    )}
                  </div>
                )}
                {validOpeningCards.length > 0 && (
                  <div className="rounded-xl bg-paper p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-base font-semibold text-ink">
                        Opening cards due
                      </p>
                      <p className="text-sm font-semibold text-ink-soft">
                        {dueOpeningIds.length} due today
                      </p>
                    </div>
                    {dueOpeningIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setOpeningSession({
                            ids: [...dueOpeningIds],
                            index: 0,
                          })
                        }
                        className={`mt-2 w-full ${OUTLINE_BUTTON_CLASS}`}
                      >
                        Practise due opening cards ({dueOpeningIds.length})
                      </button>
                    ) : (
                      <p className="mt-1 text-sm text-ink-soft">
                        No opening cards due today.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="border-t border-paper-deep pt-2">
            <ChesscomGames
              coachPack={coachPack}
              coachRun={coachRun}
              username={progress.profile?.username ?? null}
              onAnalyseGames={onAnalyseGames}
              onCancelAnalysis={onCancelAnalysis}
              onOpenSettings={onOpenSettings}
              onOpenCrush={onOpenCrush}
              crushCount={crushCount}
              onReviewGame={setReviewGameId}
            />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="progress-heading"
        className="rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="progress-heading" className={EYEBROW_CLASS}>
            Progress
          </h2>
          {onOpenRewards && (
            <button
              type="button"
              onClick={onOpenRewards}
              className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-paper-deep bg-paper px-3 text-sm font-semibold text-pine hover:bg-paper-deep"
            >
              Details
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="text-base font-semibold text-ink">
          {streakDays}-day streak · Level {level.level} · {masteredCount} of{" "}
          {totalLines} lines mastered
        </p>
        <div
          role="progressbar"
          aria-label={`Progress to level ${level.level + 1} (training progress, not a chess rating)`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level.fraction * 100)}
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-sand"
        >
          <div
            className="h-full rounded-full bg-amber transition-[width]"
            style={{ width: `${Math.round(level.fraction * 100)}%` }}
          />
        </div>
        <p className="mt-1 text-sm leading-snug text-ink-soft">{streakHeadline}</p>
        <p className="mt-1 text-sm leading-snug text-ink-soft">
          Longest {progress.streak.longest}{" "}
          {progress.streak.longest === 1 ? "day" : "days"} · {level.xp} XP ·{" "}
          {nextLevelXp - level.xp} XP to level {level.level + 1} ·{" "}
          {introducedToday} new today
        </p>
      </section>

      <section
        aria-labelledby="more-heading"
        className="rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
      >
        <h2 id="more-heading" className={EYEBROW_CLASS}>
          More for today
        </h2>
        <button
          type="button"
          onClick={() => setMoreOpen((value) => !value)}
          aria-expanded={moreOpen}
          aria-controls="today-more-body"
          className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-1 py-0.5 text-left text-sm font-semibold text-ink hover:bg-paper"
        >
          <span className="min-w-0">{moreSummaryText}</span>
          <ChevronDownIcon
            className={`h-5 w-5 shrink-0 text-ink-soft transition-transform ${
              moreOpen ? "rotate-180" : "-rotate-90"
            }`}
          />
        </button>

        <div
          id="today-more-body"
          hidden={!moreOpen}
          className="mt-2 space-y-2 border-t border-paper-deep pt-2"
        >
          {plan && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-ink">
                  Find the plan checkpoints
                </h3>
                {plan.checkpoints.suggestedIds.length > 0 && (
                  <span className="rounded-full bg-sage px-3 py-1 text-sm font-semibold text-pine">
                    {plan.checkpoints.suggestedIds.length} suggested
                  </span>
                )}
              </div>
              {visibleCheckpoints.length > 0 ? (
                <ul className="mt-1.5 space-y-0.5">
                  {visibleCheckpoints.map((checkpoint) => {
                    const log = rewards.checkpointLog[checkpoint.id];
                    const checkpointStatus = log
                      ? log.firstTry
                        ? "First try correct"
                        : `Attempted ${log.attempts}×`
                      : plan.checkpoints.suggestedIds.includes(checkpoint.id)
                        ? "Suggested after your recent line"
                        : "Not tried yet";
                    return (
                      <li
                        key={checkpoint.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-paper py-1 pl-3 pr-1 text-sm"
                      >
                        <div className="min-w-0">
                          <p
                            className="truncate font-semibold text-ink"
                            title={checkpoint.lineName}
                          >
                            {checkpoint.lineName}{" "}
                            <span className="font-normal text-ink-soft">
                              · {checkpoint.eco}
                            </span>
                          </p>
                          <p className="truncate text-ink-soft">
                            {checkpointStatus}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowCheckpointId(checkpoint.id)}
                          className="min-h-11 shrink-0 rounded-xl border border-paper-deep bg-card px-3 text-sm font-semibold text-ink hover:bg-paper-deep"
                        >
                          {log ? "Review" : "Start"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  {gateRunning
                    ? "Verifying checkpoints with the on-device engine…"
                    : "Verified checkpoints will appear here once the on-device engine has checked them."}
                </p>
              )}
            </div>
          )}

          {coachPack && onOpenPlan && (
            <button
              type="button"
              onClick={onOpenPlan}
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-pine hover:bg-paper-deep"
            >
              My plan
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          )}

          {plan && plan.reasons.length > 0 && (
            <div>
              <h3 className={EYEBROW_CLASS}>Plan notes</h3>
              <ul className="mt-1 space-y-0.5 text-sm leading-snug text-ink-soft">
                {plan.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="text-base font-semibold text-ink">Repertoire</h3>
            <p className="mt-0.5 text-sm leading-snug text-ink-soft">
              Mastered = review interval of 21 days or more.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {OPENING_GROUPS.map((group) => {
                const lines = repertoire.openings.filter(
                  (opening) => opening.color === group.color,
                );
                const mastered = lines.filter(
                  (opening) => lineStatus(progress, opening.id) === "mastered",
                ).length;
                const learning = lines.filter(
                  (opening) => lineStatus(progress, opening.id) === "learning",
                ).length;
                const fresh = lines.length - mastered - learning;
                const percent =
                  lines.length === 0
                    ? 0
                    : Math.round((mastered / lines.length) * 100);

                return (
                  <div key={group.color}>
                    <p className="text-sm font-semibold leading-snug text-ink">
                      {group.title}{" "}
                      <span className="font-normal text-ink-soft">
                        · {group.sideLabel}
                      </span>
                    </p>
                    <p className="shrink-0 text-sm font-medium leading-snug tabular-nums text-ink-soft">
                      {mastered}/{lines.length} mastered
                    </p>
                    <div
                      className="mt-1 h-2 overflow-hidden rounded-full bg-sand"
                      role="progressbar"
                      aria-label={`${group.title} mastery`}
                      aria-valuemin={0}
                      aria-valuemax={lines.length}
                      aria-valuenow={mastered}
                    >
                      <div
                        className="h-full rounded-full bg-pine transition-[width]"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <p className="mt-1 text-sm leading-snug text-ink-soft">
                      {mastered} mastered · {learning} learning · {fresh} new
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <InstallRow />
    </div>
  );
}
