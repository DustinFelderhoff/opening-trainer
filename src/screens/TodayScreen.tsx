import type { OpeningPositionRef } from "../lib/londonOpeningPosition";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { todayProgressCopy } from "../copy/todayProgress";
import { totalCompletion, type OpeningCompletion } from "../lib/openingCompletion";
import type { DecodedPuzzlePack, PuzzleRecord } from "../lib/codec";
import { CHECKPOINT_BY_ID } from "../lib/checkpoints";
import type { DailyPlan } from "../lib/plan";
import {
  plannedSetCapacity,
  selectPuzzleOfDayRecord,
} from "../lib/puzzleContent";
import {
  dueLineIds,
  introducedTodayCount,
  remainingNewAllowance,
  startLearningSession,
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
  tierForLevel,
  xpForLevel,
} from "../lib/rewards";
import { xpCopy } from "../copy/xp";
import type { PuzzleAttemptPayload, PuzzleAttemptReward } from "../lib/puzzle";
import { OpeningCardPlayer } from "./OpeningCardPlayer";
import { activeStreak, emptyStreakMeta, streakStatus } from "../lib/streak";
import type { ProgressData, Repertoire } from "../lib/types";
import { ChevronDownIcon, ChevronRightIcon, PlayIcon } from "../components/Icons";
import { InstallRow } from "../components/InstallRow";
import { ChesscomGames } from "../components/ChesscomGames";
import {
  Alert,
  Button,
  Eyebrow,
  ProgressBar,
  ScreenHeader,
  StickyNext,
} from "../components/ui";
import {
  formatSessionSummary,
  fromGamesSummary,
  moreSummary,
  pickPrimaryAction,
  sessionDoneLine,
  upNextStatusLine,
  type BoardPlayerMode,
  type LastSetSummary,
  type PendingScroll,
  type SessionSummary,
  type ShowLineContext,
} from "../components/todayModel";
import type { NextStep, NextStepAction } from "../lib/nextStep";
import type { CoachOutcome } from "../lib/coachErrors";
import type { MainLinesContent } from "../lib/lessonContent";
import { CheckpointPlayer } from "./CheckpointPlayer";
import { PuzzlePlayer } from "./PuzzlePlayer";

export interface TodaySession {
  ids: string[];
  index: number;
}

export interface TodayUi {
  fromGamesOpen: boolean;
  moreOpen: boolean;
  personalSession: TodaySession | null;
  openingSession: TodaySession | null;
  sessionXp: number;
  sessionFailed: boolean;
  chesscomExpanded: boolean;
  showAllGames: boolean;
}

export const initialTodayUi: TodayUi = {
  fromGamesOpen: false,
  moreOpen: false,
  personalSession: null,
  openingSession: null,
  sessionXp: 0,
  sessionFailed: false,
  chesscomExpanded: false,
  showAllGames: false,
};

interface TodayScreenProps {
  progress: ProgressData;
  repertoire: Repertoire;
  today: string;
  lastSummary: SessionSummary | null;
  lastSet: LastSetSummary | null;
  notice: { tone: "success"; text: string } | null;
  onClearNotice: () => void;
  todayUi: TodayUi;
  onTodayUiChange: Dispatch<SetStateAction<TodayUi>>;
  pendingScrollRef?: MutableRefObject<PendingScroll | null>;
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
  onShowPosition: (position: OpeningPositionRef, context?: ShowLineContext) => void;
  onReviewGame: (gameId: string) => void;
  usernamePromptDismissed?: boolean;
  onSaveUsername?: (username: string) => Promise<void>;
  onDismissUsernamePrompt?: () => void;
  onBoardPlayerChange?: (mode: BoardPlayerMode) => void;
  onOpenPlan?: () => void;
  onOpenFocusFlow?: () => void;
  focusSummary?: { title: string; done: number; total: number } | null;
  newLineLimit: number;
  onLearnMoreNewLines?: () => void;
  onStartPuzzleSet?: () => void;
  plan?: DailyPlan | null;
  mainLines?: MainLinesContent | null;
  /** Node id when today's new London action is offered; "" when due are all London. */
  london?: string | null;
  gateRunning?: boolean;
  onCheckpointAttempt: (checkpointId: string, correct: boolean) => void;
  onStartReview: () => void;
  onStartLearning?: () => void;
  /** One-time "Updated to vN" line after an app update, or null. */
  updatedTo?: string | null;
  /** Per-opening tree completion (learned/solid/total); null while loading. */
  treeCompletion?: OpeningCompletion[] | null;
  /** The coached next step (lazy). While null, Today shows its plain primary button. */
  nextStep?: NextStep | null;
  onNextStepAction?: (action: NextStepAction) => void;
  coachRun?: {
    kind?: CoachOutcome | null;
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
  lastSet,
  notice,
  onClearNotice,
  todayUi,
  onTodayUiChange,
  pendingScrollRef,
  badgeAnnouncements = [],
  onOpenRewards,
  corePack,
  coreError,
  onRetryCore,
  onPuzzleAttempt,
  coachPack = null,
  onOpeningCardAttempt,
  onShowPosition,
  onReviewGame,
  usernamePromptDismissed = false,
  onSaveUsername,
  onDismissUsernamePrompt,
  onBoardPlayerChange,
  onOpenPlan,
  onOpenFocusFlow,
  focusSummary = null,
  newLineLimit,
  onLearnMoreNewLines,
  onStartPuzzleSet,
  plan = null,
  mainLines = null,
  london = null,
  gateRunning = false,
  onCheckpointAttempt,
  onStartReview,
  onStartLearning,
  updatedTo = null,
  treeCompletion = null,
  nextStep = null,
  onNextStepAction,
  coachRun,
  onAnalyseGames,
  onCancelAnalysis,
  onOpenCrush,
  onOpenSettings,
}: TodayScreenProps) {
  const [showPotd, setShowPotd] = useState(false);
  const [showCheckpointId, setShowCheckpointId] = useState<string | null>(null);
  const [sessionSolved, setSessionSolved] = useState(false);
  const setUi = onTodayUiChange;
  const fromGamesOpen = todayUi.fromGamesOpen;
  const moreOpen = todayUi.moreOpen;
  const personalSession = todayUi.personalSession;
  const openingSession = todayUi.openingSession;
  const playerMode: BoardPlayerMode = personalSession
    ? "solver"
    : openingSession
      ? "oneScreen"
      : showCheckpointId
        ? "oneScreen"
        : showPotd
          ? "solver"
          : "none";
  const todayPlayerOpen = playerMode !== "none";

  useEffect(() => {
    onBoardPlayerChange?.(playerMode);
    return () => {
      if (playerMode !== "none") onBoardPlayerChange?.("none");
    };
  }, [playerMode, onBoardPlayerChange]);
  const rewards = progress.rewards ?? emptyRewards();
  const rewardsXp = rewards.xp;
  const level = levelProgress(rewardsXp);
  const nextLevelXp = xpForLevel(level.level + 1);
  const tierName = tierForLevel(level.level).name;
  const plannedBand = plan?.puzzles.band ?? plannedPuzzleBand(progress.profile, rewards);
  const planned = plan?.puzzles.focus ?? plannedFocus(rewards);
  const potdPuzzle = corePack ? selectPuzzleOfDayRecord(corePack, today) : null;
  const plannedStats = puzzleBandStats(rewards, plannedBand, {
    excludePotdId: potdPuzzle?.id,
    potdDate: today,
  });
  const potdEntry = plan?.puzzleOfTheDay ?? rewards.potdLog[today];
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
  const dueIds =
    plan?.lineReview.due ?? dueLineIds(repertoire, progress, today);
  const dueCount = dueIds.length;
  // A pending London new-position sentinel drives status, copy and the London
  // secondary, but only counts toward primary selection when nothing is due
  // (stale sentinels must not turn a due-only Today into a focus-flow action).
  const londonNext = Boolean(london);
  const londonDue = london === "";
  const unintroducedCount = unintroducedLineIds(repertoire, progress).length;
  const hasUnintroduced = unintroducedCount > 0 || londonNext;
  const introducedToday = introducedTodayCount(progress, today);
  // Scheduled reviews done today, counted per position (the saved review log keeps recent days).
  const reviewedToday = new Set(
    progress.reviews
      .filter((entry) => entry.date === today && entry.mode === "session")
      .map((entry) => entry.lineId),
  ).size;
  const remainingNew = remainingNewAllowance(progress, today, newLineLimit);
  const nextStart = startLearningSession(repertoire, progress, mainLines);
  const nextLineName = nextStart
    ? (mainLines &&
        repertoire.openings.find((opening) => opening.id === nextStart.lineId)
          ?.name) ||
      null
    : null;
  const activeCheckpoint = showCheckpointId
    ? CHECKPOINT_BY_ID.get(showCheckpointId)
    : undefined;
  const localScrollRef = useRef<PendingScroll | null>(null);
  const scrollRef = pendingScrollRef ?? localScrollRef;
  const rememberTodayPlace = (rowId: string) => {
    scrollRef.current = { tab: "today", scrollY: window.scrollY, rowId };
  };
  useLayoutEffect(() => {
    if (todayPlayerOpen) return;
    const pending = scrollRef.current;
    if (!pending || pending.tab !== "today") return;
    scrollRef.current = null;
    const saved = pending.scrollY ?? 0;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (saved <= max) {
      window.scrollTo({ top: saved, left: 0, behavior: "auto" });
      return;
    }
    const row = pending.rowId
      ? Array.from(document.querySelectorAll<HTMLElement>("[data-today-row]")).find(
          (element) => element.dataset.todayRow === pending.rowId,
        )
      : null;
    if (row) {
      row.scrollIntoView({ block: "center" });
    } else {
      window.scrollTo({ top: max, left: 0, behavior: "auto" });
    }
  }, [todayPlayerOpen, scrollRef]);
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
  const sessionXp = todayUi.sessionXp;
  const setCount = corePack
    ? plannedSetCapacity(corePack, plannedBand, planned, potdPuzzle)
    : 0;
  const updateSession = (
    key: "personalSession" | "openingSession",
    action: "next" | "close",
  ) => {
    setSessionSolved(false);
    setUi((current) => {
      const active = current[key];
      if (action === "close") {
        return { ...current, [key]: null, sessionXp: 0, sessionFailed: false };
      }
      return active
        ? { ...current, [key]: { ...active, index: active.index + 1 } }
        : current;
    });
  };
  const startSession = (
    key: "personalSession" | "openingSession",
    ids: string[],
  ) => {
    onClearNotice();
    setSessionSolved(false);
    setUi((current) => ({
      ...current,
      [key]: { ids: [...ids], index: 0 },
      sessionXp: 0,
      sessionFailed: false,
    }));
  };
  const recordPersonalAttempt: typeof onPuzzleAttempt = (...args) => {
    const reward = onPuzzleAttempt(...args);
    setUi((current) => ({
      ...current,
      sessionXp: current.sessionXp + reward.xpGained,
      sessionFailed: current.sessionFailed || !args[1].solved,
    }));
    setSessionSolved(args[1].solved);
    return reward;
  };

  if (personalSession) {
    const currentId = personalSession.ids[personalSession.index];
    const activePersonal = currentId ? personalById.get(currentId) : undefined;
    if (activePersonal) {
      const hasNext = personalSession.index + 1 < personalSession.ids.length;
      const total = personalSession.ids.length;
      return (
        <PuzzlePlayer
          key={activePersonal.record.id}
          puzzle={activePersonal.record}
          coachPuzzle={activePersonal.puzzle}
          fromToday
          onRecordAttempt={recordPersonalAttempt}
          onExit={() => updateSession("personalSession", "close")}
          exitLabel="Back to Today"
          onNext={() => updateSession("personalSession", hasNext ? "next" : "close")}
          nextLabel={hasNext ? "Next due puzzle" : "Finish — back to Today"}
          sessionDone={
            hasNext
              ? undefined
              : sessionDoneLine(
                  "puzzle",
                  total,
                  total,
                  sessionXp,
                  sessionSolved,
                  todayUi.sessionFailed,
                )
          }
          sessionInfo={
            total > 1
              ? { index: personalSession.index, total }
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
      const total = openingSession.ids.length;
      return (
        <OpeningCardPlayer
          key={activeCard.id}
          card={activeCard}
          fromToday
          onAttempt={(card, passed, fromToday) => {
            onOpeningCardAttempt(card, passed, fromToday);
            setUi((current) => ({
              ...current,
              sessionFailed: current.sessionFailed || !passed,
            }));
            setSessionSolved(passed);
          }}
          onShowPosition={(position) =>
            onShowPosition(position, {
              returnTo: "today",
              openingSession: todayUi.openingSession,
            })
          }
          onExit={() => updateSession("openingSession", "close")}
          exitLabel="Back to Today"
          onNext={() => updateSession("openingSession", hasNext ? "next" : "close")}
          nextLabel={hasNext ? "Next due card" : "Finish — back to Today"}
          isLast={!hasNext}
          sessionDone={
            hasNext
              ? undefined
              : sessionDoneLine(
                  "card",
                  total,
                  total,
                  sessionXp,
                  sessionSolved,
                  todayUi.sessionFailed,
                )
          }
          sessionInfo={
            total > 1 ? { index: openingSession.index, total } : null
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

  const completionTotals = treeCompletion ? totalCompletion(treeCompletion) : null;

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
    hasFocusFlow: Boolean(onOpenFocusFlow),
    hasFocusSummary: Boolean(focusSummary),
    hasUnintroduced: unintroducedCount > 0 || (londonNext && dueCount === 0),
    hasDue: dueCount > 0,
    londonNext,
    londonDue,
  });
  const upNextLine = upNextStatusLine({
    nextLineName,
    nextLineIsGeneric: Boolean(nextStart) && nextLineName === null,
    nextLondon: londonNext,
    dueCount,
    learnedToday: introducedToday,
    goal: newLineLimit,
    reviewedToday,
  });
  const canPrimary =
    primary.kind === "focus" ||
    primary.kind === "review" ||
    (primary.kind === "learn" && Boolean(onStartLearning));
  const primaryOnClick =
    primary.kind === "learn"
      ? onStartLearning
      : primary.kind === "review"
        ? onStartReview
        : onOpenFocusFlow;
  const stepActive = Boolean(nextStep && onNextStepAction);
  const stepActionType = stepActive ? nextStep!.action.type : null;
  const primaryAction =
    stepActive && nextStep
      ? { label: nextStep.button, onClick: () => onNextStepAction?.(nextStep.action) }
      : { label: primary.label, onClick: primaryOnClick };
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
    <div className="space-y-4 pb-20">
      <ScreenHeader
        eyebrow="Opening Trainer"
        eyebrowRight={
          <p className="text-body text-ink-soft">{formatDateLabel(today)}</p>
        }
        title="Today"
      />

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      {updatedTo && (
        <p role="status" className="text-sm font-medium text-pine">
          {updatedTo}
        </p>
      )}

      <section
        aria-labelledby="up-next-heading"
        className="rounded-2xl bg-sage/60 p-3"
      >
        <Eyebrow as="p" id="up-next-heading">
          Up next
        </Eyebrow>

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

        {stepActive && nextStep && (
          <div className="mt-2" data-testid="next-step">
            <Eyebrow as="p">{nextStep.eyebrow}</Eyebrow>
            <p className="mt-1 text-base font-semibold text-ink">{nextStep.headline}</p>
            <p id="next-step-reason" className="text-sm text-ink-soft">
              {nextStep.reason}
            </p>
            <Button
              variant="primary"
              block
              icon={<PlayIcon className="h-5 w-5" />}
              onClick={primaryAction.onClick}
              aria-describedby="next-step-reason"
              className="mt-2"
              data-sticky-next-anchor=""
            >
              {primaryAction.label}
            </Button>
          </div>
        )}
        {!stepActive && canPrimary && (
          <Button
            variant="primary"
            block
            icon={<PlayIcon className="h-5 w-5" />}
            onClick={primaryAction.onClick}
            className="mt-2"
            data-sticky-next-anchor=""
          >
            {primaryAction.label}
          </Button>
        )}
        {stepActive && primary.kind === "focus" && onOpenFocusFlow && (
          <Button variant="secondary" block onClick={onOpenFocusFlow} className="mt-2">
            {primary.label}
          </Button>
        )}
        {(stepActive
          ? (hasUnintroduced || londonNext) && stepActionType !== "learn"
          : (primary.kind === "focus" && hasUnintroduced) ||
            (primary.kind === "review" && londonNext)) &&
          onStartLearning && (
            <Button
              variant="secondary"
              block
              onClick={onStartLearning}
              className="mt-2"
            >
              {londonNext ? "Next position" : "Learn next line"}
            </Button>
          )}
        {dueCount > 0 && (stepActive ? stepActionType !== "review" : primary.kind !== "review") && (
          <Button
            variant="secondary"
            block
            onClick={onStartReview}
            className="mt-2"
          >
            {londonDue ? "Review due positions" : "Review due lines"}
          </Button>
        )}

        {focusSummary && onOpenFocusFlow && (
          <ProgressBar
            value={focusSummary.done}
            max={Math.max(1, focusSummary.total)}
            label={`${focusSummary.title} focus flow progress`}
            className="mt-1"
          />
        )}

        {hasUnintroduced || dueCount > 0 ? (
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            {londonNext || (londonDue && unintroducedCount === 0)
              ? "One position at a time: walkthrough, then drill. A miss replays the position and you try it again."
              : "One line at a time: walkthrough, then drill. A miss replays the line and you drill the same line again."}
          </p>
        ) : (
          <p className="mt-1 rounded-xl bg-sage/70 px-3 py-2 text-sm leading-relaxed text-pine">
            All caught up. Pick any line in <strong>Openings</strong> to practise
            freely.
          </p>
        )}

        {unintroducedCount === 0 && !londonNext && (
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Every position is already in your rotation.
          </p>
        )}

        {hasUnintroduced && remainingNew === 0 && onLearnMoreNewLines && (
          <Button
            variant="secondary"
            block
            className="mt-2"
            onClick={onLearnMoreNewLines}
          >
            Learn 5 more
          </Button>
        )}

        {lastSummary && (
          <Alert
            tone={lastSummary.failed > 0 || lastSummary.endedEarly ? "info" : "success"}
            title={lastSummary.endedEarly ? "Review paused" : "Review done"}
            className="mt-3"
          >
            {formatSessionSummary(lastSummary)}
          </Alert>
        )}
        {lastSet && (
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            {lastSet.endedEarly
              ? `Last set: ended after ${lastSet.attempted} of ${lastSet.total}`
              : `Last set: solved first try ${lastSet.solvedFirstTry}/${lastSet.total}`}
          </p>
        )}
      </section>

      <section
        aria-labelledby="practice-heading"
        className="rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
      >
        <Eyebrow as="p" id="practice-heading">
          Today&apos;s practice
        </Eyebrow>

        <div className="mt-2">
          <div data-today-row="potd">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <p className="text-base font-semibold text-ink">Puzzle of the day</p>
              {potdPuzzle && (
                <p className="text-sm text-ink-soft">
                  {potdState === "Failed"
                    ? "Failed — +5 XP missed today"
                    : potdState}
                </p>
              )}
            </div>
            {coreError ? (
              <Alert tone="danger" className="mt-1">
                <p>{coreError}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={onRetryCore}
                >
                  Retry
                </Button>
              </Alert>
            ) : potdPuzzle ? (
              <>
                <p className="mt-0.5 text-sm leading-snug text-ink-soft">
                  Rating {potdPuzzle.rating} · {potdPuzzle.band} ·{" "}
                  {potdPuzzle.focus.replace(/_/g, " ")}
                </p>
                <p className="text-sm leading-snug text-ink-soft">
                  First-try solve: +5 XP today · Hint is free.
                </p>
                <span id="potd-help" className="sr-only text-sm">
                  Works offline. Same puzzle for everyone all day.
                  {potdPuzzle.themes.length > 0
                    ? ` Themes: ${potdPuzzle.themes.join(", ")}.`
                    : ""}
                </span>
                <Button
                  variant="secondary"
                  block
                  className="mt-2"
                  onClick={() => {
                    onClearNotice();
                    rememberTodayPlace("potd");
                    setShowPotd(true);
                  }}
                  aria-describedby="potd-help"
                >
                  {potdState === "Not started"
                    ? "Solve puzzle of the day"
                    : "Try puzzle of the day again (no XP)"}
                </Button>
              </>
            ) : (
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                Loading puzzle of the day…
              </p>
            )}
          </div>

          <div className="border-t border-paper-deep pt-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-base font-semibold text-ink">Today&apos;s set</p>
                <p className="mt-0.5 text-sm leading-snug text-ink-soft">
                  {setCount} {setCount === 1 ? "puzzle" : "puzzles"} · {plannedBand} ·{" "}
                  {focusLabel} · {plannedStats.firstTrySolved}/{plannedStats.attempted}{" "}
                  first try
                </p>
                <p className="text-sm leading-snug text-ink-soft">
                  Starts on Puzzles · &quot;Another set&quot; keeps you on the board.
                </p>
              </div>
              {onStartPuzzleSet && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  onClick={onStartPuzzleSet}
                >
                  {lastSet ? "Start another set" : "Start puzzle set"}
                </Button>
              )}
            </div>
          </div>

          {showFromGames && (
            <div data-today-row="from-games" className="border-t border-paper-deep pt-2">
              <button
                type="button"
                onClick={() =>
                  setUi((current) => ({
                    ...current,
                    fromGamesOpen: !current.fromGamesOpen,
                  }))
                }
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
                  <div data-today-row="personal-puzzles" className="rounded-xl bg-paper p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-base font-semibold text-ink">
                        Personal puzzles
                      </p>
                      <p className="text-sm font-semibold text-ink-soft">
                        {duePersonalIds.length} due today
                      </p>
                    </div>
                    {duePersonalIds.length > 0 ? (
                      <Button
                        variant="secondary"
                        block
                        className="mt-2"
                        onClick={() => {
                          rememberTodayPlace("personal-puzzles");
                          startSession("personalSession", duePersonalIds);
                        }}
                      >
                        Practise due personal puzzles ({duePersonalIds.length})
                      </Button>
                    ) : (
                      <p className="mt-1 text-sm text-ink-soft">
                        No personal puzzles due today.
                      </p>
                    )}
                  </div>
                )}
                {validOpeningCards.length > 0 && (
                  <div data-today-row="opening-cards" className="rounded-xl bg-paper p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-base font-semibold text-ink">
                        Opening cards due
                      </p>
                      <p className="text-sm font-semibold text-ink-soft">
                        {dueOpeningIds.length} due today
                      </p>
                    </div>
                    {dueOpeningIds.length > 0 ? (
                      <Button
                        variant="secondary"
                        block
                        className="mt-2"
                        onClick={() => {
                          rememberTodayPlace("opening-cards");
                          startSession("openingSession", dueOpeningIds);
                        }}
                      >
                        Practise due opening cards ({dueOpeningIds.length})
                      </Button>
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
              usernamePromptDismissed={usernamePromptDismissed}
              onSaveUsername={onSaveUsername}
              onDismissUsernamePrompt={onDismissUsernamePrompt}
              onAnalyseGames={onAnalyseGames}
              onCancelAnalysis={onCancelAnalysis}
              onOpenSettings={onOpenSettings}
              onOpenCrush={onOpenCrush}
              crushCount={crushCount}
              onReviewGame={(gameId) => {
                onClearNotice();
                onReviewGame(gameId);
              }}
              expanded={todayUi.chesscomExpanded}
              showAll={todayUi.showAllGames}
              onExpandedChange={(next) =>
                setUi((current) =>
                  current.chesscomExpanded === next
                    ? current
                    : { ...current, chesscomExpanded: next },
                )
              }
              onShowAllChange={(next) =>
                setUi((current) =>
                  current.showAllGames === next
                    ? current
                    : { ...current, showAllGames: next },
                )
              }
            />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="progress-heading"
        className="rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <Eyebrow as="p" id="progress-heading">
            Progress
          </Eyebrow>
          {onOpenRewards && (
            <Button
              variant="secondary"
              size="sm"
              iconRight={<ChevronRightIcon className="h-4 w-4" />}
              aria-label="Open Settings"
              onClick={onOpenRewards}
            >
              Settings
            </Button>
          )}
        </div>
        <p className="text-base font-semibold text-ink">
          {streakDays}-day streak · {xpCopy.tierLevel(tierName, level.level)}
          {completionTotals
            ? ` · ${todayProgressCopy.overall(
                completionTotals.learned,
                completionTotals.solid,
                completionTotals.total,
              )}`
            : ""}
        </p>
        <ProgressBar
          value={Math.round(level.fraction * 100)}
          max={100}
          label={xpCopy.tierProgressLabel(level.level + 1)}
          className="mt-1.5"
        />
        <p className="mt-1 text-sm leading-snug text-ink-soft">{streakHeadline}</p>
        <p className="mt-1 text-sm leading-snug text-ink-soft">
          Longest {progress.streak.longest}{" "}
          {progress.streak.longest === 1 ? "day" : "days"} · {level.xp} XP ·{" "}
          {xpCopy.toNextLevel(nextLevelXp - level.xp, level.level + 1)} ·{" "}
          {introducedToday} new today
        </p>
        <p className="mt-1 text-sm leading-snug text-ink-soft">
          {xpCopy.tierDisclaimer}
        </p>
      </section>

      <section
        aria-labelledby="more-heading"
        className="rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
      >
        <Eyebrow as="p" id="more-heading">
          More for today
        </Eyebrow>
        <button
          type="button"
          onClick={() =>
            setUi((current) => ({ ...current, moreOpen: !current.moreOpen }))
          }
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
                <h3 className="font-display text-section font-semibold leading-snug text-ink">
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
                        data-today-row={`checkpoint-${checkpoint.id}`}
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
                        <Button
                          variant="secondary"
                          size="sm"
                          className="shrink-0"
                          onClick={() => {
                            onClearNotice();
                            rememberTodayPlace(`checkpoint-${checkpoint.id}`);
                            setShowCheckpointId(checkpoint.id);
                          }}
                        >
                          {log ? "Review" : "Start"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  {gateRunning
                    ? "Checking your checkpoints…"
                    : "Checked checkpoints will appear here once the check finishes."}
                </p>
              )}
            </div>
          )}

          {coachPack && onOpenPlan && (
            <Button
              variant="secondary"
              size="sm"
              block
              iconRight={<ChevronRightIcon className="h-4 w-4" />}
              onClick={onOpenPlan}
            >
              My plan
            </Button>
          )}

          {plan && plan.reasons.length > 0 && (
            <div>
              <Eyebrow as="p">Plan notes</Eyebrow>
              <ul className="mt-1 space-y-0.5 text-sm leading-snug text-ink-soft">
                {plan.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="font-display text-section font-semibold leading-snug text-ink">
              Repertoire
            </h3>
            <p className="mt-0.5 text-sm leading-snug text-ink-soft">
              {todayProgressCopy.legend}
            </p>
            {treeCompletion && treeCompletion.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {treeCompletion.map((row) => (
                  <li key={row.id} data-opening-progress={row.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold leading-snug text-ink">
                        {row.title}{" "}
                        <span className="font-normal text-ink-soft">
                          · {row.side === "white" ? "White" : "Black"}
                        </span>
                      </p>
                      <p className="shrink-0 text-sm font-medium leading-snug tabular-nums text-ink-soft">
                        {todayProgressCopy.opening(row.learned, row.solid, row.total)}
                      </p>
                    </div>
                    {row.total > 0 && (
                      <div className="mt-1">
                        <ProgressBar
                          label={`${row.title} solid positions`}
                          value={row.solid}
                          max={row.total}
                          tone="success"
                          size="sm"
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm leading-snug text-ink-soft">
                {treeCompletion
                  ? todayProgressCopy.unavailable
                  : todayProgressCopy.loading}
              </p>
            )}
          </div>
        </div>
      </section>

      <InstallRow />

      {(stepActive || canPrimary) && (
        <StickyNext label="Today next step">
          <Button
            variant="primary"
            block
            icon={<PlayIcon className="h-5 w-5" />}
            onClick={primaryAction.onClick}
          >
            {primaryAction.label}
          </Button>
        </StickyNext>
      )}
    </div>
  );
}
