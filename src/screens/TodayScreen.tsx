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
import { PlayIcon } from "../components/Icons";
import { InstallAppButton } from "../components/InstallAppButton";
import { ChesscomGames } from "../components/ChesscomGames";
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
  const masteredCount = statuses.filter((status) => status === "mastered").length;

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

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
            Opening Trainer
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">
            Today
          </h1>
          <p className="mt-1 text-sm text-ink-soft">{formatDateLabel(today)}</p>
        </div>
        <div className="rounded-full bg-sage px-3.5 py-1.5 text-sm font-semibold text-pine">
          {introducedToday} new today
        </div>
      </header>

      {badgeAnnouncements.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-sage-deep bg-sage/70 px-4 py-3 text-sm font-semibold text-pine"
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

      {onOpenFocusFlow && (
        <section
          aria-labelledby="focus-flow-heading"
          className="relative overflow-hidden rounded-3xl border border-sage-deep bg-card p-5 shadow-sm"
        >
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-sage/60"
            aria-hidden="true"
          />
          <div className="relative">
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
              Guided path
            </p>
            <h2
              id="focus-flow-heading"
              className="mt-1 font-display text-2xl font-semibold leading-tight text-ink"
            >
              Focus flow
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              Guided lessons, drills and puzzles — keep going like a path.
            </p>
            {focusSummary && (
              <div className="mt-3">
                <p className="text-sm font-semibold text-ink">
                  {focusSummary.title} · {focusSummary.done} of {focusSummary.total}{" "}
                  steps
                </p>
                <div
                  role="progressbar"
                  aria-label={`${focusSummary.title} focus flow progress`}
                  aria-valuemin={0}
                  aria-valuemax={Math.max(1, focusSummary.total)}
                  aria-valuenow={focusSummary.done}
                  className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-sand"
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
              </div>
            )}
            <button
              type="button"
              onClick={onOpenFocusFlow}
              className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-pine px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-pine-light active:scale-[0.99]"
            >
              <PlayIcon className="h-5 w-5" />
              {focusSummary ? "Continue learning" : "Start focus flow"}
            </button>
          </div>
        </section>
      )}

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

      <section className="rounded-2xl border border-paper-deep bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
            Training progress
          </p>
          {onOpenRewards && (
            <button
              type="button"
              onClick={onOpenRewards}
              className="min-h-11 rounded-xl border border-paper-deep bg-paper px-3 text-sm font-semibold text-pine hover:bg-paper-deep"
            >
              Rewards
            </button>
          )}
        </div>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-2xl font-semibold text-ink">
            Level {level.level}
          </span>
          <span className="text-sm text-ink-soft">{level.xp} XP total</span>
        </p>
        <div
          role="progressbar"
          aria-label={`Progress to level ${level.level + 1}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level.fraction * 100)}
          className="mt-2 h-3 overflow-hidden rounded-full bg-sand"
        >
          <div
            className="h-full rounded-full bg-amber transition-[width]"
            style={{ width: `${Math.round(level.fraction * 100)}%` }}
          />
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          {nextLevelXp - level.xp} XP to level {level.level + 1} · training
          progress, not a chess rating
        </p>
      </section>

      <section
        aria-labelledby="potd-heading"
        className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm"
      >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="potd-heading"
              className="font-display text-xl font-semibold text-ink"
            >
              Puzzle of the day
            </h2>
            <span className="rounded-full bg-sand px-3 py-1 text-sm font-semibold text-ink-soft">
              {potdState}
            </span>
          </div>
          {coreError ? (
            <div role="alert" className="mt-2 text-sm text-brick">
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
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                Rating {potdPuzzle.rating} · {potdPuzzle.band} ·{" "}
                {potdPuzzle.focus.replace(/_/g, " ")}
                {potdPuzzle.themes.length > 0
                  ? ` · ${potdPuzzle.themes.join(", ")}`
                  : ""}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                First-try solve earns +5 XP once today. Works offline. Same puzzle
                for everyone all day.
              </p>
              <button
                type="button"
                onClick={() => setShowPotd(true)}
                className="mt-3 min-h-12 w-full rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
              >
                {potdState === "Not started"
                  ? "Start puzzle of the day"
                  : "Try puzzle of the day again"}
              </button>
            </>
          ) : (
            <p className="mt-2 text-sm text-ink-soft">
              Loading puzzle of the day…
            </p>
          )}
      </section>

      <section
        aria-labelledby="puzzle-plan-heading"
        className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm"
      >
        <h2
          id="puzzle-plan-heading"
          className="font-display text-xl font-semibold text-ink"
        >
          Today&apos;s puzzles
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Planned band <strong className="text-ink">{plannedBand}</strong> · focus{" "}
          <strong className="text-ink">{focusLabel}</strong> ·{" "}
          {plannedStats.firstTrySolved}/{plannedStats.attempted} first try
        </p>
        {onStartPuzzleSet && (
          <button
            type="button"
            onClick={onStartPuzzleSet}
            className="mt-3 min-h-12 w-full rounded-2xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
          >
            Start puzzle set
          </button>
        )}
      </section>

      {coachPack && mappedPersonal.length > 0 && (
        <section className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold text-ink">
              Personal puzzles
            </h2>
            <span className="text-sm font-semibold text-ink-soft">
              {duePersonalIds.length} due today
            </span>
          </div>
          {duePersonalIds.length > 0 ? (
            <button
              type="button"
              onClick={() => setPersonalSession({ ids: [...duePersonalIds], index: 0 })}
              className="mt-3 min-h-12 w-full rounded-2xl bg-pine px-4 text-sm font-semibold text-white"
            >
              Practise due personal puzzles ({duePersonalIds.length})
            </button>
          ) : (
            <p className="mt-2 text-sm text-ink-soft">No personal puzzles due today.</p>
          )}
        </section>
      )}

      {coachPack && validOpeningCards.length > 0 && (
        <section className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold text-ink">
              Opening cards due
            </h2>
            <span className="text-sm font-semibold text-ink-soft">
              {dueOpeningIds.length} due today
            </span>
          </div>
          {dueOpeningIds.length > 0 ? (
            <button
              type="button"
              onClick={() => setOpeningSession({ ids: [...dueOpeningIds], index: 0 })}
              className="mt-3 min-h-12 w-full rounded-2xl bg-pine px-4 text-sm font-semibold text-white"
            >
              Practise due opening cards ({dueOpeningIds.length})
            </button>
          ) : (
            <p className="mt-2 text-sm text-ink-soft">No opening cards due today.</p>
          )}
        </section>
      )}

      <section className="relative overflow-hidden rounded-3xl bg-pine p-5 text-paper shadow-[0_12px_32px_rgba(31,58,46,0.22)]">
        <div
          className="pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-pine-light/80"
          aria-hidden="true"
        />
        <div className="relative flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-sage-deep">
              Current streak
            </p>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-5xl font-semibold leading-none tabular-nums">
                {streakDays}
              </span>
              <span className="text-lg text-sage">
                {streakDays === 1 ? "day" : "days"}
              </span>
            </p>
            <p className="mt-2 max-w-[16rem] text-sm leading-relaxed text-sage">
              {streakHeadline}
            </p>
          </div>
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-paper/10 text-amber-soft"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-8 w-8"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12.2 3c1 3-2 4.4-2 7.7a2.1 2.1 0 0 0 4.2.1c0-1 .4-1.9.9-2.5 1.6 1.8 2.7 3.8 2.7 6.1A5.9 5.9 0 0 1 6.2 14c0-4 3.1-6.2 6-11Z" />
            </svg>
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-sage">
          <span>
            Longest {progress.streak.longest}{" "}
            {progress.streak.longest === 1 ? "day" : "days"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {masteredCount} of {totalLines} lines mastered
          </span>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-paper-deep bg-card p-4 shadow-sm">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
            Due today
          </p>
          <p className="mt-1.5 font-display text-4xl font-semibold leading-none tabular-nums text-ink">
            {dueCount}
          </p>
          <p className="mt-2 text-sm leading-snug text-ink-soft">
            {dueCount === 1 ? "line ready for review" : "lines ready for review"}
          </p>
        </div>
        <div className="rounded-2xl border border-paper-deep bg-card p-4 shadow-sm">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
            New in plan
          </p>
          <p className="mt-1.5 font-display text-4xl font-semibold leading-none tabular-nums text-ink">
            {newPlanned}
          </p>
          <p className="mt-2 text-sm leading-snug text-ink-soft">
            {remainingNew === 0
              ? "Daily new-line limit reached"
              : `${remainingNew} of ${NEW_LINES_PER_DAY} ${
                  remainingNew === 1 ? "slot" : "slots"
                } left today`}
          </p>
        </div>
      </div>

      <section className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-ink">Today&apos;s session</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          {queueLength > 0
            ? `${dueCount} due${
                newPlanned > 0 ? ` + ${newPlanned} new` : ""
              } · ${queueLength} ${queueLength === 1 ? "line" : "lines"} in sequence`
            : "Nothing scheduled right now."}
        </p>

        {queueLength > 0 ? (
          <button
            type="button"
            onClick={onStartReview}
            className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-pine px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-pine-light active:scale-[0.99]"
          >
            <PlayIcon className="h-5 w-5" />
            Start review
          </button>
        ) : (
          <div className="mt-4 rounded-2xl bg-sage/70 p-4 text-sm leading-relaxed text-pine">
            All caught up. Pick any line in <strong>Openings</strong> to practise freely.
          </div>
        )}

        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          {remainingNew > 0
            ? `Your daily plan adds up to ${NEW_LINES_PER_DAY} new lines a day. `
            : "Today's new-line allowance is used up; due reviews still run as scheduled. "}
          A clean drill moves a line further into the future. A slip brings it back today.
        </p>

        {lastSummary && (
          <p className="mt-3 rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
            Last session: {lastSummary.passed} passed, {lastSummary.failed} to revisit
            {lastSummary.total === 1 ? " (1 line)" : ` (${lastSummary.total} lines)`}.
          </p>
        )}
      </section>

      {coachPack && onOpenPlan && (
        <button
          type="button"
          onClick={onOpenPlan}
          className="min-h-11 w-full rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-pine hover:bg-paper"
        >
          My plan
        </button>
      )}

      {plan && (
        <section
          aria-labelledby="checkpoints-heading"
          className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="checkpoints-heading"
              className="font-display text-xl font-semibold text-ink"
            >
              Find the plan checkpoints
            </h2>
            {plan.checkpoints.suggestedIds.length > 0 && (
              <span className="rounded-full bg-sage px-3 py-1 text-sm font-semibold text-pine">
                {plan.checkpoints.suggestedIds.length} suggested
              </span>
            )}
          </div>
          {visibleCheckpoints.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {visibleCheckpoints.map((checkpoint) => {
                const log = rewards.checkpointLog[checkpoint.id];
                return (
                  <li
                    key={checkpoint.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3"
                  >
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-ink">
                        {checkpoint.lineName}{" "}
                        <span className="font-normal text-ink-soft">
                          · {checkpoint.eco}
                        </span>
                      </p>
                      <p className="mt-0.5 text-ink-soft">
                        {log
                          ? log.firstTry
                            ? "First try correct"
                            : `Attempted ${log.attempts}×`
                          : plan.checkpoints.suggestedIds.includes(checkpoint.id)
                            ? "Suggested after your recent line"
                            : "Not tried yet"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCheckpointId(checkpoint.id)}
                      className="min-h-11 shrink-0 rounded-xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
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
        </section>
      )}

      {plan && plan.reasons.length > 0 && (
        <section className="rounded-2xl border border-paper-deep bg-card p-4 text-sm leading-relaxed text-ink-soft">
          <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
            Plan notes
          </h2>
          <ul className="mt-1 space-y-1">
            {plan.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-ink">Repertoire</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Two openings, one line at a time. Mastered means a review interval of 21 days
          or more.
        </p>

        <div className="mt-4 space-y-5">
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
            const percent = lines.length === 0 ? 0 : Math.round((mastered / lines.length) * 100);

            return (
              <div key={group.color}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-ink">
                    {group.title}{" "}
                    <span className="font-normal text-ink-soft">· {group.sideLabel}</span>
                  </p>
                  <p className="shrink-0 text-sm font-medium tabular-nums text-ink-soft">
                    {mastered}/{lines.length} mastered
                  </p>
                </div>
                <div
                  className="mt-2 h-2.5 overflow-hidden rounded-full bg-sand"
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
                <p className="mt-1.5 text-sm text-ink-soft">
                  {mastered} mastered · {learning} learning · {fresh} new
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <InstallAppButton />
    </div>
  );
}
