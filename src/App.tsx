import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { BottomTabs, type Tab } from "./components/BottomTabs";
import { LazyScreen } from "./components/LazyScreen";
import { Alert, Button } from "./components/ui";
import { installPendingUpdate } from "./lib/swRegistration";
import {
  BACK_TO_PATH,
  initialOpeningsUi,
  initialPuzzlesUi,
  learnBackLabel,
  recordSessionGrade,
  sessionExitOutcome,
  summarizeSession,
  tabForView,
  type BoardPlayerMode,
  type LastSetSummary,
  type LearnReturnTo,
  type OpeningsUiState,
  type PendingScroll,
  type PuzzlesUiState,
  type ReviewSessionState,
  type SessionSummary,
  type ShowLineContext,
} from "./components/todayModel";
import { findLine, repertoire } from "./data";
import type { DecodedPuzzlePack, PuzzleRecord } from "./lib/codec";
import type { CoachOpeningCard, CoachPack } from "./lib/coachPack";
import { dueCoachOpeningCardIds, dueCoachPuzzleIds } from "./lib/coachPack";
import {
  cancelledMessage,
  CoachCancelledError,
  CoachRunError,
  coachOutcomeTone,
  workerFailedMessage,
  type CoachOutcome,
} from "./lib/coachErrors";
import { CHECKPOINTS } from "./lib/checkpoints";
import {
  emptyGateCache,
  gateResultReusable,
  type CheckpointGateCache,
} from "./lib/checkpointGate";
import {
  buildFocusPaths,
  emptyFocusFlowState,
  focusPathProgress,
  pickCurrentFocus,
  type FocusFlowState,
} from "./lib/focusFlow";
import { loadFocusFlowState } from "./lib/focusFlowStorage";
import {
  createLearningStartController,
  learningStartCancelKey,
} from "./lib/learningStart";
import type { MainLinesContent } from "./lib/lessonContent";
import { buildDailyPlan } from "./lib/plan";
import {
  applyRestDayIfNeeded,
  buildReviewQueue,
  commitCheckpointAttempt,
  commitCoachOpeningCardAttempt,
  commitCoachPuzzleAttempt,
  commitGrade,
  commitPotdAttempt,
  commitPuzzleAttempt,
  effectiveNewLineLimit,
  emptyProgress,
  markLineLearned,
  NEW_LINES_PER_DAY,
  nextNewLinesBoost,
  progressImportSummary,
  PROGRESS_RESET_SUMMARY,
  readNewLinesBoost,
  readNewLinesPerDay,
  startLearningSession,
  unintroducedLineIds,
  type LearningSessionStart,
} from "./lib/progress";
import { specById, specForCard } from "./lib/openingSpec";
import type { OpeningPositionRef } from "./lib/openingPosition";
import {
  emptyProfile,
  mergeImportedUsername,
  normalizeStoredChesscomUsername,
} from "./lib/profile";
import {
  dismissUsernamePrompt,
  loadUsernamePromptDismissed,
} from "./lib/usernamePrompt";
import { ensurePersisted } from "./lib/persist";
import type { PuzzleAttemptPayload, PuzzleAttemptReward } from "./lib/puzzle";
import { loadCorePack } from "./lib/puzzleContent";
import { ensurePuzzleOfDay, emptyRewards, plannedPuzzleBand } from "./lib/rewards";
import { todayISO } from "./lib/srs";
import type { BandId, PuzzleFocus, PuzzleSourceId, ReviewMode } from "./lib/types";
import {
  clearProgress,
  getMetaValue,
  isNewerDatabaseError,
  loadCheckpointGateCache,
  loadProgress,
  saveCheckpointGateCache,
  saveProgress,
  setMetaValue,
} from "./lib/storage";
import type { ProgressData } from "./lib/types";
import type { GradeOutcome } from "./screens/DrillScreen";
import {
  initialTodayUi,
  TodayScreen,
  type TodayUi,
} from "./screens/TodayScreen";

const loadOpeningsScreen = () =>
  import("./screens/OpeningsScreen").then((module) => ({
    default: module.OpeningsScreen,
  }));

const loadDrillScreen = () =>
  import("./screens/DrillScreen").then((module) => ({
    default: module.DrillScreen,
  }));

const loadLearnScreen = () =>
  import("./screens/LearnScreen").then((module) => ({
    default: module.LearnScreen,
  }));

const loadPlanScreen = () =>
  import("./screens/PlanScreen").then((module) => ({
    default: module.PlanScreen,
  }));

const loadFocusFlowScreen = () =>
  import("./screens/FocusFlowScreen").then((module) => ({
    default: module.FocusFlowScreen,
  }));

const loadCrushScreen = () =>
  import("./screens/CrushScreen").then((module) => ({
    default: module.CrushScreen,
  }));

const loadSettingsScreen = () =>
  import("./screens/SettingsScreen").then((module) => ({
    default: module.SettingsScreen,
  }));

const loadPuzzlesScreen = () =>
  import("./screens/PuzzlesScreen").then((module) => ({
    default: module.PuzzlesScreen,
  }));

const loadGameReview = () =>
  import("./components/GameReview").then((module) => ({
    default: module.GameReview,
  }));

const loadLondonTrainerScreen = () =>
  import("./screens/LondonTrainerScreen").then((module) => ({
    default: module.LondonTrainerScreen,
  }));

let mainLinesPromise: Promise<MainLinesContent | null> | undefined;
function loadMainLines(): Promise<MainLinesContent | null> {
  return (mainLinesPromise ??= import("./lib/lessonContent")
    .then((module) => module.mainLines)
    .catch(() => null));
}

function learningView(start: LearningSessionStart): View {
  return start.openLearn
    ? { kind: "learn", lineId: start.lineId, returnTo: "today" }
    : { kind: "drill", lineId: start.lineId, returnTo: "today" };
}

function loadLearningStart(ref: {
  current: ProgressData | null;
}): Promise<LearningSessionStart | null> {
  return loadMainLines().then((mainLines) => {
    const current = ref.current;
    return current
      ? startLearningSession(repertoire, current, mainLines)
      : null;
  });
}


type View =
  | { kind: "tabs"; tab: Tab }
  | { kind: "learn"; lineId: string; returnTo: LearnReturnTo }
  | { kind: "drill"; lineId: string; returnTo: LearnReturnTo }
  | {
      kind: "london";
      /** Which opening the trainer is for; London when absent. */
      openingId?: string;
      nodeId?: string;
      patternId?: string;
      scheduled: boolean;
      returnTo: "today" | "openings" | "puzzles";
    }
  | { kind: "review"; gameId: string }
  | { kind: "plan"; returnTab: Tab }
  | { kind: "focus"; returnTab: Tab };

export interface CoachRunView {
  running: boolean;
  text: string;
  percent: number;
  result: string | null;
  error: string | null;
  kind: CoachOutcome | null;
}

type ReviewSession = ReviewSessionState;

interface PendingCardReturn {
  returnTo: LearnReturnTo;
  openingSession: { ids: string[]; index: number } | null;
  cardId: string | null;
}

const STORAGE_FALLBACK_MESSAGE =
  "Local storage is unavailable, so progress will only last for this tab.";
const SAVE_ERROR_MESSAGE =
  "Could not save progress on this device. Export a backup from Settings before closing the app.";

export default function App() {
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const progressRef = useRef<ProgressData | null>(null);
  const [mainLines, setMainLines] = useState<MainLinesContent | null>(null);
  const [view, setView] = useState<View>({ kind: "tabs", tab: "today" });
  const previousTabRef = useRef<Tab>("today");
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [lastSummary, setLastSummary] = useState<SessionSummary | null>(null);
  const [lastSet, setLastSet] = useState<LastSetSummary | null>(null);
  const [notice, setNotice] = useState<{ tone: "success"; text: string } | null>(
    null,
  );
  const [todayUi, setTodayUi] = useState<TodayUi>(initialTodayUi);
  const [puzzlesUi, setPuzzlesUi] = useState<PuzzlesUiState>(initialPuzzlesUi);
  const [openingsUi, setOpeningsUi] = useState<OpeningsUiState>(initialOpeningsUi);
  const [setOrigin, setSetOrigin] = useState<"today" | "puzzles">("puzzles");
  const [pendingCardReturn, setPendingCardReturn] =
    useState<PendingCardReturn | null>(null);
  const [revealCardId, setRevealCardId] = useState<string | null>(null);
  const [boardPlayer, setBoardPlayer] = useState<BoardPlayerMode>("none");
  const handleCrushPlayerChange = useCallback((active: boolean) => {
    setBoardPlayer(active ? "solver" : "none");
  }, []);
  const pendingScrollRef = useRef<PendingScroll | null>(null);
  const skipScrollResetRef = useRef(false);
  const sessionRef = useRef<ReviewSession | null>(null);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  const learningStart = useState(createLearningStartController)[0];
  useEffect(
    () => () => {
      learningStart.cancel();
    },
    [learningStart, learningStartCancelKey({ view, session, boardPlayer })],
  );
  useEffect(() => {
    let active = true;
    void loadMainLines().then((loaded) => {
      if (active) setMainLines(loaded);
    });
    return () => {
      active = false;
    };
  }, []);
  const [updateAvailable, setUpdateAvailable] = useState(() =>
    Boolean((window as Window & { __openingTrainerUpdate?: boolean }).__openingTrainerUpdate),
  );
  const [badgeAnnouncements, setBadgeAnnouncements] = useState<string[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [blockingStorageError, setBlockingStorageError] = useState<string | null>(null);
  const [corePack, setCorePack] = useState<DecodedPuzzlePack | null>(null);
  const [coreError, setCoreError] = useState<string | null>(null);
  const [coreRetryNonce, setCoreRetryNonce] = useState(0);
  const [autoStartPuzzleSet, setAutoStartPuzzleSet] = useState(false);
  const [gateCache, setGateCache] = useState<CheckpointGateCache | null>(null);
  const [gateRunning, setGateRunning] = useState(false);
  const [focusFlowState, setFocusFlowState] = useState<FocusFlowState | null>(null);
  const [newLinesPerDay, setNewLinesPerDay] = useState(NEW_LINES_PER_DAY);
  const [newLinesBoost, setNewLinesBoost] = useState<{
    date: string;
    extra: number;
  } | null>(null);
  const [usernamePromptDismissed, setUsernamePromptDismissed] = useState(false);
  // Node id for today's new London position; "" when only London due positions are due.
  const [londonToday, setLondonToday] = useState<string | null>(null);
  const [londonEpoch, setLondonEpoch] = useState(0);
  const now = todayISO();
  const limitToday = effectiveNewLineLimit(
    newLinesPerDay,
    newLinesBoost?.extra ?? 0,
    newLinesBoost?.date ?? null,
    now,
  );

  useEffect(() => {
    let cancelled = false;
    loadFocusFlowState()
      .then((loaded) => {
        // Never overwrite newer state that FocusFlowScreen already pushed.
        if (!cancelled) setFocusFlowState((current) => current ?? loaded);
      })
      .catch(() => {
        if (!cancelled) setFocusFlowState((current) => current ?? emptyFocusFlowState());
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    const showUpdate = () => setUpdateAvailable(true);
    window.addEventListener("opening-trainer:update-available", showUpdate);
    if (
      (window as Window & { __openingTrainerUpdate?: boolean })
        .__openingTrainerUpdate
    ) {
      showUpdate();
    }
    return () =>
      window.removeEventListener("opening-trainer:update-available", showUpdate);
  }, []);
  const [coachPack, setCoachPack] = useState<CoachPack | null>(null);
  const [coachRun, setCoachRun] = useState<CoachRunView>({
    running: false,
    text: "",
    percent: 0,
    result: null,
    error: null,
    kind: null,
  });
  const coachAbortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      coachAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    let idleHandle: number | undefined;
    let timeoutHandle: number | undefined;
    const schedule = (fn: () => void) => {
      if (typeof requestIdleCallback === "function") {
        idleHandle = requestIdleCallback(() => fn(), { timeout: 500 });
      } else {
        timeoutHandle = window.setTimeout(fn, 0);
      }
    };
    loadCheckpointGateCache()
      .then((cached) => {
        if (cancelled) return;
        setGateCache(cached);
        const needsRun = CHECKPOINTS.some(
          (checkpoint) => !gateResultReusable(checkpoint, cached),
        );
        if (!needsRun) return;
        schedule(() => {
          if (cancelled) return;
          setGateRunning(true);
          void import("./lib/gateRunner")
            .then(({ runCheckpointGate }) =>
              runCheckpointGate(CHECKPOINTS, cached, {
                onUpdate: (next) => {
                  if (cancelled) return;
                  setGateCache(next);
                  void saveCheckpointGateCache(next).catch(() => undefined);
                },
              }),
            )
            .then((result) => {
              if (cancelled) return;
              setGateCache(result.cache);
              void saveCheckpointGateCache(result.cache).catch(() => undefined);
            })
            .catch(() => undefined)
            .finally(() => {
              if (!cancelled) setGateRunning(false);
            });
        });
      })
      .catch(() => {
        if (!cancelled) setGateCache(emptyGateCache());
      });
    return () => {
      cancelled = true;
      if (idleHandle !== undefined && typeof cancelIdleCallback === "function") {
        cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle !== undefined) {
        window.clearTimeout(timeoutHandle);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setCoreError(null);
    loadCorePack()
      .then((pack) => {
        if (!cancelled) setCorePack(pack);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setCoreError(
            error instanceof Error && error.message
              ? error.message
              : "Couldn't load the puzzle core pack. Check your connection and try again.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [coreRetryNonce]);

  useEffect(() => {
    if (!corePack || !progress) return;
    const today = todayISO();
    if (progress.rewards?.potdLog?.[today]) return;
    const current = progressRef.current;
    if (!current) return;
    const baseRewards = current.rewards ?? emptyRewards();
    if (baseRewards.potdLog[today]) return;
    const ensured = ensurePuzzleOfDay(baseRewards, current.profile, corePack, today);
    const next: ProgressData = { ...current, rewards: ensured.rewards };
    void saveProgress(next).catch(() => {
      setStorageError(
        "Could not save progress on this device. Export a backup from Settings before closing the app.",
      );
    });
  }, [corePack, progress]);

  useEffect(() => {
    void ensurePersisted();
    let cancelled = false;
    Promise.all([
      loadProgress(),
      import("./lib/coachHistory")
        .then((module) => module.loadStoredCoachPack())
        .catch(() => null),
      getMetaValue("newLinesPerDay").catch(() => undefined),
      getMetaValue("newLinesBoost").catch(() => undefined),
      loadUsernamePromptDismissed(),
    ])
      .then(([data, storedPack, rawPerDay, rawBoost, promptDismissed]) => {
        if (cancelled) {
          return;
        }
        const today = todayISO();
        const perDay = readNewLinesPerDay(rawPerDay);
        const boostExtra = readNewLinesBoost(rawBoost, today);
        setNewLinesPerDay(perDay);
        setNewLinesBoost(boostExtra > 0 ? { date: today, extra: boostExtra } : null);
        setUsernamePromptDismissed(promptDismissed);
        const hasDuePersonal = storedPack
          ? dueCoachPuzzleIds(storedPack, data, today).length +
              dueCoachOpeningCardIds(storedPack, data, today).length >
            0
          : false;
        const adjusted = applyRestDayIfNeeded(
          data,
          repertoire,
          today,
          hasDuePersonal,
          perDay + boostExtra,
        );
        setCoachPack(storedPack);
        progressRef.current = adjusted;
        setProgress(adjusted);
        if (adjusted !== data) {
          void saveProgress(adjusted).catch(() => undefined);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (isNewerDatabaseError(error)) {
          setBlockingStorageError(
            error instanceof Error && error.message
              ? error.message
              : "Your saved progress was created by a newer version of Opening Trainer. Update the app to open it.",
          );
          return;
        }
        const fallback = emptyProgress();
        progressRef.current = fallback;
        setProgress(fallback);
        setStorageError(
          error instanceof Error && error.message
            ? `Local storage could not be opened (${error.message}). ${STORAGE_FALLBACK_MESSAGE}`
            : STORAGE_FALLBACK_MESSAGE,
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLondonContent = useCallback(
    () => setLondonEpoch((n) => n + 1),
    [],
  );
  useEffect(() => {
    if (!progress) return;
    let active = true;
    void import("./lib/londonOpeningsSync")
      .then((module) =>
        module.syncOpenings(progress, todayISO(), {
          getCurrent: () => progressRef.current ?? progress,
        }),
      )
      .then((result) => {
        if (!active) return;
        if (result.error) {
          setStorageError(SAVE_ERROR_MESSAGE);
          return;
        }
        if (progressRef.current !== result.base) return;
        if (result.progress !== progress) {
          progressRef.current = result.progress;
          setProgress(result.progress);
        }
        setLondonToday(result.next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [progress, londonEpoch]);

  useEffect(() => {
    if (skipScrollResetRef.current) {
      skipScrollResetRef.current = false;
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [view]);

  const persist = (next: ProgressData) => {
    void saveProgress(next).catch(() => {
      setStorageError(SAVE_ERROR_MESSAGE);
    });
  };
  const openToday = () => {
    setView({ kind: "tabs", tab: "today" });
  };
  const applyResult = (result: {
    progress: ProgressData;
    unlockedBadgeIds: string[];
  }) => {
    progressRef.current = result.progress;
    setProgress(result.progress);
    persist(result.progress);
    if (result.unlockedBadgeIds.length > 0) {
      setBadgeAnnouncements((previous) => [
        ...previous,
        ...result.unlockedBadgeIds.filter((id) => !previous.includes(id)),
      ]);
    }
  };
  const saveMeta = (key: string, value: unknown) => {
    void setMetaValue(key, value).catch(() => {
      setStorageError(
        "Could not save settings on this device. Export a backup from Settings before closing the app.",
      );
    });
  };

  const handleNewLinesPerDayChange = (limit: number) => {
    const next = readNewLinesPerDay(limit);
    setNewLinesPerDay(next);
    saveMeta("newLinesPerDay", next);
  };

  const handleLearnMoreNewLines = () => {
    const today = todayISO();
    const current = progressRef.current;
    const pool = current
      ? unintroducedLineIds(repertoire, current).length + (londonToday ? 1 : 0)
      : 0;
    const next = nextNewLinesBoost(newLinesBoost, today, pool);
    if (next.extra <= readNewLinesBoost(newLinesBoost, today)) return;
    setNewLinesBoost(next);
    saveMeta("newLinesBoost", next);
  };

  const updateProgress = (
    updater: (current: ProgressData) => ProgressData,
  ): ProgressData | null => {
    const current = progressRef.current;
    if (!current) {
      return null;
    }
    const next = updater(current);
    if (next === current) {
      return current;
    }
    progressRef.current = next;
    setProgress(next);
    persist(next);
    return next;
  };

  const runLearningStart = (
    apply: (start: LearningSessionStart | null) => void,
  ) => {
    learningStart.start(() => loadLearningStart(progressRef), apply);
  };

  const londonScheduled = (lineId: string) => {
    const due = progressRef.current?.cards[lineId]?.due;
    return Boolean(due && due <= now);
  };

  const handleStartLearning = () => {
    setNotice(null);
    setPendingCardReturn(null);
    const nextSpec = londonToday ? specForCard(londonToday) : null;
    if (londonToday && nextSpec) {
      setSession(null);
      setView({
        kind: "london",
        openingId: nextSpec.id,
        nodeId: londonToday.slice(nextSpec.cardPrefix.length + 1),
        scheduled: false,
        returnTo: "today",
      });
      return;
    }
    runLearningStart((start) => {
      if (!start) return;
      setSession({
        kind: "learn",
        queue: start.queue,
        index: 0,
        passed: 0,
        failed: 0,
        xp: 0,
      });
      setView(learningView(start));
    });
  };

  const queueView = (
    lineId: string,
    returnTo: "today" | "openings" | "puzzles",
  ): View => {
    const spec = specForCard(lineId);
    return spec
      ? {
          kind: "london",
          openingId: spec.id,
          nodeId: lineId.slice(spec.cardPrefix.length + 1),
          scheduled: returnTo === "today" && londonScheduled(lineId),
          returnTo,
        }
      : { kind: "drill", lineId, returnTo };
  };

  const handleReviewDue = () => {
    const current = progressRef.current;
    if (!current) {
      return;
    }
    const queue = buildReviewQueue(repertoire, current, todayISO());
    const firstLineId = queue[0];
    if (!firstLineId) {
      return;
    }
    setNotice(null);
    setPendingCardReturn(null);
    setSession({ kind: "review", queue, index: 0, passed: 0, failed: 0, xp: 0 });
    setView(queueView(firstLineId, "today"));
  };

  const handleLearn = (lineId: string) => {
    setNotice(null);
    setPendingCardReturn(null);
    pendingScrollRef.current = {
      tab: "openings",
      sourceLineId: lineId,
      scrollY: window.scrollY,
    };
    setView({ kind: "learn", lineId, returnTo: "openings" });
  };

  const handleDrillFromOpenings = (lineId: string) => {
    setNotice(null);
    setPendingCardReturn(null);
    pendingScrollRef.current = {
      tab: "openings",
      sourceLineId: lineId,
      scrollY: window.scrollY,
    };
    setSession(null);
    setView({ kind: "drill", lineId, returnTo: "openings" });
  };

  const handleOpenLondon = (nodeId?: string, openingId?: string) => {
    setNotice(null);
    setPendingCardReturn(null);
    setSession(null);
    setView({
      kind: "london",
      openingId,
      nodeId,
      scheduled: false,
      returnTo: "openings",
    });
  };

  const handleLearned = (lineId: string) => {
    updateProgress((current) => markLineLearned(current, lineId, todayISO()));
  };

  const lineIdsByColor = {
    white: repertoire.openings
      .filter((opening) => opening.color === "white")
      .map((opening) => opening.id),
    black: repertoire.openings
      .filter((opening) => opening.color === "black")
      .map((opening) => opening.id),
  };

  const gradeLine = (
    lineId: string,
    passed: boolean,
    mode: ReviewMode,
  ): GradeOutcome | null => {
    const current = progressRef.current;
    if (!current) {
      return null;
    }
    const result = commitGrade(
      current,
      lineId,
      passed,
      todayISO(),
      mode,
      undefined,
      lineIdsByColor,
    );
    applyResult(result);
    return {
      xpGained: result.xpGained,
      masteryBonus: result.masteryBonus,
      bestInterval: result.bestInterval,
      intervalAfterDays: result.intervalAfterDays,
      unlockedBadgeIds: result.unlockedBadgeIds,
    };
  };

  // Focus flow drills intentionally grade as "session" so they earn the existing
  // session-review XP and streak path.
  const handleGradeLine = (lineId: string, passed: boolean): GradeOutcome =>
    gradeLine(lineId, passed, "session") ?? {
      xpGained: 0,
      masteryBonus: false,
      bestInterval: null,
      intervalAfterDays: 0,
      unlockedBadgeIds: [],
    };

  const applyGrade = (
    lineId: string,
    passed: boolean,
    mode: ReviewMode,
    advance = false,
  ): GradeOutcome | null => {
    const outcome = gradeLine(lineId, passed, mode);
    const active = sessionRef.current;
    if (outcome && active) {
      const next = recordSessionGrade(
        active,
        lineId,
        passed,
        outcome.xpGained,
        advance,
      );
      if (next !== active) setSession(next);
    }
    return outcome;
  };

  const handleGrade = (passed: boolean): GradeOutcome | null =>
    view.kind === "drill"
      ? applyGrade(
          view.lineId,
          passed,
          session ? "session" : "practice",
        )
      : null;

  const endReview = (endedEarly: boolean) => {
    if (!session) return;
    setLastSummary(summarizeSession(session, endedEarly));
    setSession(null);
  };

  const handleContinueSession = () => {
    if (!session) {
      return;
    }
    if (session.kind === "learn") {
      runLearningStart((start) => {
        const current = sessionRef.current ?? session;
        if (!start) {
          if (current) setLastSummary(summarizeSession(current, false));
          setSession(null);
          openToday();
          return;
        }
        if (!current) return;
        setSession({ ...current, queue: start.queue, index: 0 });
        setView(learningView(start));
      });
      return;
    }
    const nextIndex = session.index + 1;
    const nextLineId = session.queue[nextIndex];
    if (nextLineId) {
      setSession({ ...session, index: nextIndex });
      setView(queueView(nextLineId, "today"));
      return;
    }
    setLastSummary(summarizeSession(session, false));
    setSession(null);
    openToday();
  };

  const finishLearnOrDrill = (returnTo: LearnReturnTo) => {
    const pending = pendingCardReturn;
    const targetTab: Tab | null =
      returnTo === "today"
        ? "today"
        : returnTo === "puzzles"
          ? "puzzles"
          : returnTo === "openings"
            ? "openings"
            : null;
    if (targetTab && pendingScrollRef.current?.tab === targetTab) {
      skipScrollResetRef.current = true;
    }
    if (returnTo === "today") {
      if (pending?.returnTo === "today") {
        setTodayUi((current) => ({
          ...current,
          fromGamesOpen: true,
          openingSession: pending.openingSession ?? current.openingSession,
        }));
      }
      setPendingCardReturn(null);
      openToday();
      return;
    }
    if (returnTo === "puzzles") {
      setPuzzlesUi((current) => ({ ...current, mode: "my-games" }));
      if (pending?.returnTo === "puzzles" && pending.cardId) {
        setRevealCardId(pending.cardId);
        skipScrollResetRef.current = true;
      }
      setPendingCardReturn(null);
      setView({ kind: "tabs", tab: "puzzles" });
      return;
    }
    setPendingCardReturn(null);
    if (returnTo === "path") {
      setView({ kind: "focus", returnTab: "today" });
      return;
    }
    setView({ kind: "tabs", tab: "openings" });
  };

  const handleLearnExit = () => {
    if (session) endReview(true);
    if (view.kind === "learn") {
      finishLearnOrDrill(view.returnTo);
    } else {
      setView({ kind: "tabs", tab: "openings" });
    }
  };

  const handleLearnDrill = (lineId?: string) => {
    if (view.kind !== "learn") {
      return;
    }
    const targetId = lineId ?? view.lineId;
    if (session && !(session.kind === "learn" && session.queue[0] === targetId)) {
      endReview(true);
    }
    setView({
      kind: "drill",
      lineId: targetId,
      returnTo: view.returnTo,
    });
  };

  const handleDrillExit = () => {
    if (session) {
      const exit = sessionExitOutcome(
        session,
        view.kind,
        view.kind === "london" ? view.nodeId : undefined,
        view.kind === "london" ? specById(view.openingId).cardPrefix : undefined,
      );
      if ("nextLineId" in exit) {
        setView(
          queueView(
            exit.nextLineId,
            view.kind === "london" ? view.returnTo : "today",
          ),
        );
        return;
      }
      setLastSummary(summarizeSession(session, exit.endedEarly));
      setSession(null);
      finishLearnOrDrill(view.kind === "london" ? view.returnTo : "today");
      return;
    }
    if (view.kind === "drill") {
      finishLearnOrDrill(view.returnTo);
    } else if (view.kind === "london") {
      finishLearnOrDrill(view.returnTo);
    } else {
      setView({ kind: "tabs", tab: "openings" });
    }
  };

  const handleDrillDone = () => {
    setSession(null);
    if (view.kind === "drill") {
      finishLearnOrDrill(view.returnTo);
    } else {
      setView({ kind: "tabs", tab: "openings" });
    }
  };

  const handleToggleFamily = (familyId: string, nextOpen: boolean) => {
    setOpeningsUi((current) => ({
      ...current,
      expandedFamilies: { ...current.expandedFamilies, [familyId]: nextOpen },
    }));
  };

  const resetPlayState = () => {
    setSession(null);
    setLastSummary(null);
    setLastSet(null);
    setTodayUi(initialTodayUi);
    setPuzzlesUi(initialPuzzlesUi);
    setOpeningsUi(initialOpeningsUi);
    setSetOrigin("puzzles");
    setAutoStartPuzzleSet(false);
    setPendingCardReturn(null);
    setRevealCardId(null);
    setBoardPlayer("none");
    pendingScrollRef.current = null;
    skipScrollResetRef.current = false;
  };

  const handleReplaceProgress = async (data: ProgressData) => {
    // A v1 export carries no profile; keep the username already saved locally.
    const merged: ProgressData =
      data.profile === undefined
        ? {
            ...data,
            profile: progressRef.current?.profile ?? emptyProfile(),
          }
        : data;
    await saveProgress(merged);
    progressRef.current = merged;
    setProgress(merged);
    resetPlayState();
    setStorageError(null);
    setNotice({ tone: "success", text: progressImportSummary(merged) });
    openToday();
  };

  const handlePuzzleAttempt = (
    puzzle: PuzzleRecord,
    payload: PuzzleAttemptPayload,
    isPotd: boolean,
    potdDate?: string,
    fromToday?: boolean,
  ): PuzzleAttemptReward => {
    const current = progressRef.current;
    if (!current) return { xpGained: 0, unlockedBadgeIds: [] };
    const today = todayISO();
    if (puzzle.id.startsWith("pz-") || puzzle.source === "coach-pack") {
      const result = commitCoachPuzzleAttempt(
        current,
        puzzle.id,
        payload,
        Boolean(fromToday),
        today,
        lineIdsByColor,
      );
      applyResult(result);
      return {
        xpGained: result.xpGained,
        unlockedBadgeIds: result.unlockedBadgeIds,
      };
    }
    const source: PuzzleSourceId = puzzle.id.startsWith("lx-")
      ? "lichess-open-masters"
      : "lichess-puzzle-db";
    const band = (
      ["800-999", "1000-1199", "1200-1399", "1400-1599", "1600-1800"].includes(
        puzzle.band ?? "",
      )
        ? puzzle.band
        : "800-999"
    ) as BandId;
    const focus = (
      ["london", "caro-kann", "middlegame-tactics", "own-game"].includes(
        puzzle.focus,
      )
        ? puzzle.focus
        : "middlegame-tactics"
    ) as PuzzleFocus;
    let result;
    let potdBonus = false;
    if (isPotd) {
      const date = potdDate ?? today;
      const potdKey = `potd:${date}`;
      const hadPotd = Boolean(current.rewards?.granted[potdKey]);
      result = commitPotdAttempt(
        current,
        {
          puzzleId: puzzle.id,
          source: source === "lichess-open-masters"
            ? "lichess-open-masters"
            : "lichess-puzzle-db",
          band,
          rating: puzzle.rating ?? 0,
          focus,
          date,
          solved: payload.solved,
          firstTrySolved: payload.firstTrySolved,
          attempts: payload.attempts,
        },
        today,
        lineIdsByColor,
      );
      potdBonus = !hadPotd && Boolean(result.progress.rewards?.granted[potdKey]);
    } else {
      result = commitPuzzleAttempt(
        current,
        {
          puzzleId: puzzle.id,
          source,
          rating: puzzle.rating ?? 0,
          band,
          focus,
          date: today,
          solved: payload.solved,
          firstTrySolved: payload.firstTrySolved,
          attempts: payload.attempts,
        },
        today,
        lineIdsByColor,
      );
    }
    applyResult(result);
    return {
      xpGained: result.xpGained,
      unlockedBadgeIds: result.unlockedBadgeIds,
      potdBonus,
    };
  };

  const handleCheckpointAttempt = (checkpointId: string, correct: boolean) => {
    const current = progressRef.current;
    if (!current) return;
    const next = commitCheckpointAttempt(current, checkpointId, correct, todayISO());
    progressRef.current = next;
    setProgress(next);
    persist(next);
  };

  const handleOpeningCardAttempt = (
    card: CoachOpeningCard,
    passed: boolean,
    fromToday: boolean,
  ) => {
    const current = progressRef.current;
    if (!current) return;
    const next = commitCoachOpeningCardAttempt(
      current,
      card.id,
      passed,
      fromToday,
      todayISO(),
    );
    progressRef.current = next;
    setProgress(next);
    persist(next);
  };

  const handleReviewGame = (gameId: string) => {
    setNotice(null);
    setBoardPlayer("none");
    pendingScrollRef.current = { tab: "today", scrollY: window.scrollY };
    setView({ kind: "review", gameId });
  };

  const handleOpenReviewGame = (gameId: string) => {
    setNotice(null);
    setView({ kind: "review", gameId });
  };

  // A game card's "show the line" opens the opening trainer on the same position.
  const handleShowPosition = (
    position: OpeningPositionRef,
    context?: ShowLineContext,
  ) => {
    const currentTab = tabForView(view);
    const returnTo: "today" | "puzzles" | "openings" =
      context?.returnTo === "today" || context?.returnTo === "puzzles" || context?.returnTo === "openings"
        ? context.returnTo
        : currentTab === "today" || currentTab === "puzzles"
          ? currentTab
          : "openings";
    setNotice(null);
    if (returnTo === "today" && pendingScrollRef.current?.tab !== "today") {
      pendingScrollRef.current = { tab: "today", scrollY: window.scrollY };
    }
    setPendingCardReturn({
      returnTo,
      openingSession: context?.openingSession ?? null,
      cardId: context?.cardId ?? null,
    });
    setSession(null);
    setView({
      kind: "london",
      openingId: position.openingId,
      nodeId: position.nodeId,
      scheduled: false,
      returnTo,
    });
  };

  const finishCoachRun = (
    kind: CoachOutcome | null,
    result: string | null = null,
    error: string | null = null,
  ) =>
    setCoachRun({
      running: false,
      text: result ?? "",
      percent: result ? 100 : 0,
      result,
      error,
      kind,
    });

  const handleAnalyseGames = async () => {
    if (coachAbortRef.current) return;
    const current = progressRef.current;
    const username =
      current?.profile?.username ?? normalizeStoredChesscomUsername(coachPack?.username);
    if (!username) {
      finishCoachRun("error", null, "Enter a Chess.com username in Settings first.");
      return;
    }
    const controller = new AbortController();
    coachAbortRef.current = controller;
    setCoachRun({
      running: true,
      text: "Checking Chess.com…",
      percent: 0,
      result: null,
      error: null,
      kind: null,
    });
    try {
      const { runCoachAnalysis } = await import("./lib/coachRun");
      const { loadStoredAnalyses, saveStoredAnalyses } = await import("./lib/coachAnalyses");
      const storedAnalyses = await loadStoredAnalyses();
      const result = (await runCoachAnalysis({
        username,
        repertoire,
        storedPack: coachPack,
        storedAnalyses,
        signal: controller.signal,
        onProgress: (progress: { text?: string; percent?: number }) => {
          if (controller.signal.aborted) return;
          setCoachRun((previous) =>
            previous.running
              ? {
                  ...previous,
                  text: progress.text ?? previous.text,
                  percent:
                    typeof progress.percent === "number"
                      ? progress.percent
                      : previous.percent,
                }
              : previous,
          );
        },
      })) as {
        upToDate: boolean;
        added: number;
        analyses: unknown[];
        pack: CoachPack;
        summary: {
          generatedAt?: string;
          totals?: unknown;
          byMotif?: unknown;
          repertoire?: unknown;
        } | null;
      };
      if (controller.signal.aborted) {
        throw new CoachCancelledError();
      }
      if (result.upToDate || !result.summary) {
        finishCoachRun("success", "You already have your latest games. Nothing new to add.");
        return;
      }
      const { pack, summary } = result;
      const { saveStoredCoachPack, appendCoachHistory, buildCoachHistoryEntry } =
        await import("./lib/coachHistory");
      // Pack first: if saving the analyses fails, the next update just re-analyses those games.
      await saveStoredCoachPack(pack);
      try {
        await saveStoredAnalyses(result.analyses);
      } catch {
        // Totals can be rebuilt on the next update; the pack itself is saved.
      }
      try {
        await appendCoachHistory(buildCoachHistoryEntry(pack, summary));
      } catch {
        // The pack itself is saved; history is best-effort bookkeeping.
      }
      setCoachPack(pack);
      const total = pack.games.length;
      const message = `Added ${result.added} new ${result.added === 1 ? "game" : "games"} (${total} saved): ${pack.puzzles.length} puzzles, ${pack.crushPuzzles?.length ?? 0} crush puzzles, ${pack.openingCards.length} opening cards.`;
      finishCoachRun("success", message);
    } catch (error: unknown) {
      if (error instanceof CoachCancelledError || controller.signal.aborted) {
        finishCoachRun("cancelled", cancelledMessage());
      } else if (error instanceof CoachRunError) {
        finishCoachRun("error", null, error.message);
      } else {
        finishCoachRun("error", null, workerFailedMessage());
      }
    } finally {
      if (coachAbortRef.current === controller) {
        coachAbortRef.current = null;
      }
    }
  };

  const handleCancelAnalysis = () => {
    coachAbortRef.current?.abort();
  };

  const handleCoachPackImported = async (pack: CoachPack) => {
    const current = progressRef.current;
    if (!current) return;
    const profile = current.profile ?? emptyProfile();
    const merged = mergeImportedUsername(profile, pack);
    const next = merged === profile ? current : { ...current, profile: merged };
    const { saveCoachPackWithProgress } = await import("./lib/coachHistory");
    await saveCoachPackWithProgress(pack, next);
    setCoachPack(pack);
    if (next !== current) {
      progressRef.current = next;
      setProgress(next);
    }
    finishCoachRun(null);
  };

  const handleSaveUsername = async (username: string | null) => {
    const current = progressRef.current;
    if (!current) return;
    const profile = current.profile ?? emptyProfile();
    const next: ProgressData = {
      ...current,
      profile: { ...profile, username },
    };
    await saveProgress(next);
    progressRef.current = next;
    setProgress(next);
    setStorageError(null);
  };

  const handleDismissUsernamePrompt = () => {
    void dismissUsernamePrompt()
      .then(() => setUsernamePromptDismissed(true))
      .catch(() => {
        setStorageError(
          "Could not remember Not now on this device. The username prompt will return next time.",
        );
      });
  };

  const handleResetProgress = async () => {
    coachAbortRef.current?.abort();
    coachAbortRef.current = null;
    await clearProgress();
    const fresh = emptyProgress();
    progressRef.current = fresh;
    setProgress(fresh);
    setCoachPack(null);
    setFocusFlowState(emptyFocusFlowState());
    setNewLinesPerDay(NEW_LINES_PER_DAY);
    setNewLinesBoost(null);
    setUsernamePromptDismissed(false);
    finishCoachRun(null);
    resetPlayState();
    setStorageError(null);
    setNotice({ tone: "success", text: PROGRESS_RESET_SUMMARY });
    openToday();
  };

  const handleSetFinished = (summary: LastSetSummary) => {
    if (setOrigin !== "today") return;
    setLastSet(summary);
    setSetOrigin("puzzles");
    openToday();
  };

  const handleTabChange = (tab: Tab) => {
    const currentTab = tabForView(view);
    if (currentTab !== tab) {
      previousTabRef.current = currentTab;
    }
    if (session) {
      setLastSummary(summarizeSession(session, true));
    }
    pendingScrollRef.current = null;
    skipScrollResetRef.current = false;
    setNotice(null);
    setSession(null);
    setView({ kind: "tabs", tab });
  };

  const dailyPlan =
    progress && corePack
      ? buildDailyPlan({
          today: now,
          progress,
          profile: progress.profile ?? null,
          repertoire,
          corePack,
          checkpoints: CHECKPOINTS,
          gateCache: gateCache ?? emptyGateCache(),
          coachPack,
          newLineLimit: limitToday,
        })
      : null;
  const focusBand: BandId =
    dailyPlan?.puzzles.band ??
    plannedPuzzleBand(progress?.profile ?? null, progress?.rewards ?? emptyRewards());
  const focusPaths = useMemo(
    () => buildFocusPaths({ repertoire, band: focusBand, coachPack }),
    [repertoire, focusBand, coachPack],
  );

  if (blockingStorageError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-paper px-6">
        <div role="alert" className="max-w-md rounded-3xl border border-amber/25 bg-amber-soft p-6 text-center">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
            Opening Trainer
          </p>
          <h1 className="mt-2 font-display text-2xl font-semibold text-ink">
            Update the app to open your progress
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink">
            {blockingStorageError}
          </p>
        </div>
      </div>
    );
  }

  if (!progress) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-paper px-6">
        <div className="text-center">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
            Opening Trainer
          </p>
          <p className="mt-3 font-display text-2xl font-semibold text-ink">
            Loading your repertoire…
          </p>
        </div>
      </div>
    );
  }

  const focusCurrent = focusFlowState
    ? pickCurrentFocus(focusFlowState, focusPaths)
    : null;
  const focusSummary =
    focusFlowState && focusCurrent
      ? {
          title: focusCurrent.title,
          ...focusPathProgress(focusCurrent, focusFlowState),
        }
      : null;
  let content: ReactNode;

  if (view.kind === "tabs") {
    if (view.tab === "today") {
      content = (
        <TodayScreen
          progress={progress}
          repertoire={repertoire}
          today={now}
          lastSummary={lastSummary}
          lastSet={lastSet}
          notice={notice}
          onClearNotice={() => setNotice(null)}
          todayUi={todayUi}
          onTodayUiChange={setTodayUi}
          pendingScrollRef={pendingScrollRef}
          badgeAnnouncements={badgeAnnouncements}
          onOpenRewards={() => {
            setNotice(null);
            setView({ kind: "tabs", tab: "settings" });
          }}
          corePack={corePack}
          coreError={coreError}
          onRetryCore={() => setCoreRetryNonce((n) => n + 1)}
          onPuzzleAttempt={handlePuzzleAttempt}
          coachPack={coachPack}
          onOpeningCardAttempt={handleOpeningCardAttempt}
          onShowPosition={handleShowPosition}
          onReviewGame={handleReviewGame}
          usernamePromptDismissed={usernamePromptDismissed}
          onSaveUsername={handleSaveUsername}
          onDismissUsernamePrompt={handleDismissUsernamePrompt}
          onBoardPlayerChange={setBoardPlayer}
          onOpenPlan={() => {
            setNotice(null);
            setView({ kind: "plan", returnTab: "today" });
          }}
          onOpenFocusFlow={() => {
            setNotice(null);
            setView({ kind: "focus", returnTab: "today" });
          }}
          focusSummary={focusSummary}
          newLineLimit={limitToday}
          onLearnMoreNewLines={handleLearnMoreNewLines}
          onStartPuzzleSet={() => {
            setNotice(null);
            setSetOrigin("today");
            setAutoStartPuzzleSet(true);
            setView({ kind: "tabs", tab: "puzzles" });
          }}
          plan={dailyPlan}
          mainLines={mainLines}
          london={londonToday}
          gateRunning={gateRunning}
          onCheckpointAttempt={handleCheckpointAttempt}
          onStartReview={handleReviewDue}
          onStartLearning={handleStartLearning}
          coachRun={coachRun}
          onAnalyseGames={() => {
            void handleAnalyseGames();
          }}
          onCancelAnalysis={handleCancelAnalysis}
          onOpenCrush={() => {
            setNotice(null);
            previousTabRef.current = view.kind === "tabs" ? view.tab : "today";
            setView({ kind: "tabs", tab: "crush" });
          }}
          onOpenSettings={() => {
            setNotice(null);
            setView({ kind: "tabs", tab: "settings" });
          }}
        />
      );
    } else if (view.tab === "openings") {
      content = (
        <LazyScreen
          load={loadOpeningsScreen}
          fallback={
            <p role="status" className="text-sm text-ink-soft">
              Loading openings…
            </p>
          }
          onBack={openToday}
          render={(Screen) => (
            <Screen
              progress={progress}
              mainLines={mainLines}
              expandedFamilies={openingsUi.expandedFamilies}
              onToggleFamily={handleToggleFamily}
              onLearn={handleLearn}
              onDrill={handleDrillFromOpenings}
              onOpenLondon={handleOpenLondon}
              onLondonContent={handleLondonContent}
              query={openingsUi.query}
              onQueryChange={(query) =>
                setOpeningsUi((current) =>
                  current.query === query ? current : { ...current, query },
                )
              }
              selectedColor={openingsUi.selectedColor}
              onSelectedColorChange={(color) =>
                setOpeningsUi((current) =>
                  current.selectedColor === color
                    ? current
                    : { ...current, selectedColor: color },
                )
              }
              pendingScrollRef={pendingScrollRef}
            />
          )}
        />
      );
    } else if (view.tab === "puzzles") {
      content = (
        <LazyScreen
          load={loadPuzzlesScreen}
          fallback={
            <p role="status" className="text-sm text-ink-soft">
              Loading puzzles…
            </p>
          }
          onBack={openToday}
          render={(Screen) => (
            <Screen
              progress={progress}
              corePack={corePack}
              coreError={coreError}
              onRetryCore={() => setCoreRetryNonce((n) => n + 1)}
              onPuzzleAttempt={handlePuzzleAttempt}
              coachPack={coachPack}
              onOpeningCardAttempt={handleOpeningCardAttempt}
              onShowPosition={handleShowPosition}
              puzzlesUi={puzzlesUi}
              onPuzzlesUiChange={setPuzzlesUi}
              setOrigin={setOrigin}
              onSetOriginChange={setSetOrigin}
              onSetFinished={handleSetFinished}
              revealCardId={revealCardId}
              onRevealHandled={() => setRevealCardId(null)}
              autoStartSet={autoStartPuzzleSet}
              onAutoStartHandled={() => setAutoStartPuzzleSet(false)}
              onBoardPlayerChange={setBoardPlayer}
            />
          )}
        />
      );
    } else if (view.tab === "crush") {
      content = (
        <LazyScreen
          load={loadCrushScreen}
          fallback={
            <p role="status" className="text-sm text-ink-soft">
              Loading Crush…
            </p>
          }
          onBack={() => {
            const tab = previousTabRef.current;
            setView({ kind: "tabs", tab: tab === "crush" ? "today" : tab });
          }}
          render={(Screen) => (
            <Screen
              progress={progress}
              coachPack={coachPack}
              coachRun={coachRun}
              onAnalyseGames={() => {
                void handleAnalyseGames();
              }}
              onCancelAnalysis={handleCancelAnalysis}
              onOpenSettings={() => setView({ kind: "tabs", tab: "settings" })}
              onPuzzleAttempt={handlePuzzleAttempt}
              onSolverActiveChange={handleCrushPlayerChange}
            />
          )}
        />
      );
    } else {
      content = (
        <LazyScreen
          load={loadSettingsScreen}
          fallback={
            <p role="status" className="text-sm text-ink-soft">
              Loading Settings…
            </p>
          }
          onBack={() => handleTabChange("today")}
          render={(Screen) => (
            <Screen
              progress={progress}
              coachPack={coachPack}
              coachRun={coachRun}
              onAnalyseGames={() => {
                void handleAnalyseGames();
              }}
              onCancelAnalysis={handleCancelAnalysis}
              onImportCoachPack={handleCoachPackImported}
              onDecodeCoachPackFile={async (bytes) => {
                const { decodeCoachPackBytes } = await import("./lib/coachHistory");
                const decoded = decodeCoachPackBytes(bytes);
                return decoded.ok
                  ? { ok: true, pack: decoded.pack }
                  : { ok: false, message: decoded.message };
              }}
              onReplaceProgress={handleReplaceProgress}
              onResetProgress={handleResetProgress}
              onSaveUsername={handleSaveUsername}
              onOpenToday={() => handleTabChange("today")}
              onOpenCrush={() => {
                previousTabRef.current = "settings";
                setView({ kind: "tabs", tab: "crush" });
              }}
              newLinesPerDay={newLinesPerDay}
              onNewLinesPerDayChange={handleNewLinesPerDayChange}
              onDone={() => handleTabChange("today")}
            />
          )}
        />
      );
    }
  } else if (view.kind === "review") {
    const reviewGame =
      coachPack?.games.find(
        (game) => game.id === view.gameId && game.review,
      ) ?? null;
    const reviewGames = coachPack?.games ?? [];
    const reviewIndex = reviewGame
      ? reviewGames.findIndex((game) => game.id === reviewGame.id)
      : -1;
    const nextReviewed =
      reviewIndex >= 0
        ? reviewGames.slice(reviewIndex + 1).find((game) => game.review)
        : undefined;
    const reviewNextGame = nextReviewed
      ? { id: nextReviewed.id, opponent: nextReviewed.opponent.username }
      : null;
    const reviewPuzzles = reviewGame
      ? (coachPack?.puzzles ?? []).filter(
          (puzzle) => puzzle.source.gameUrl === reviewGame.url,
        )
      : [];
    const exitReview = () => {
      if (pendingScrollRef.current?.tab === "today") {
        skipScrollResetRef.current = true;
      }
      openToday();
    };
    content = reviewGame ? (
      <LazyScreen
        load={loadGameReview}
        fallback={
          <p role="status" className="text-sm text-ink-soft">
            Loading game review…
          </p>
        }
        onBack={exitReview}
        render={(Screen) => (
          <Screen
            key={reviewGame.id}
            game={reviewGame}
            puzzles={reviewPuzzles}
            nextGame={reviewNextGame}
            onOpenGame={handleOpenReviewGame}
            onExit={exitReview}
          />
        )}
      />
    ) : (
      <div className="rounded-3xl border border-paper-deep bg-card p-6 text-center shadow-sm">
        <h1 className="font-display text-section font-semibold text-ink">
          Review not found
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          That game review is not stored in your saved coach pack.
        </p>
        <Button variant="primary" className="mt-4" onClick={exitReview}>
          Back to Today
        </Button>
      </div>
    );
  } else if (view.kind === "focus") {
    content = (
      <LazyScreen
        load={loadFocusFlowScreen}
        fallback={
          <p role="status" className="text-sm text-ink-soft">
            Loading focus flow…
          </p>
        }
        onBack={() => setView({ kind: "tabs", tab: view.returnTab })}
        render={(Screen) => (
          <Screen
            progress={progress}
            repertoire={repertoire}
            corePack={corePack}
            coachPack={coachPack}
            today={now}
            band={focusBand}
            onPuzzleAttempt={handlePuzzleAttempt}
            onGradeLine={handleGradeLine}
            onLineLearned={handleLearned}
            onOpeningGrade={(cardId, passed, mode) => {
              gradeLine(cardId, passed, mode);
            }}
            onExit={() => setView({ kind: "tabs", tab: view.returnTab })}
            onStateChange={setFocusFlowState}
            initialState={focusFlowState}
            onBoardPlayerChange={setBoardPlayer}
          />
        )}
      />
    );
  } else if (view.kind === "plan") {
    content = coachPack ? (
      <LazyScreen
        load={loadPlanScreen}
        fallback={
          <p role="status" className="text-sm text-ink-soft">
            Loading your plan…
          </p>
        }
        onBack={() => setView({ kind: "tabs", tab: view.returnTab })}
        render={(Screen) => (
          <Screen
            pack={coachPack}
            onExit={() => setView({ kind: "tabs", tab: view.returnTab })}
          />
        )}
      />
    ) : (
      <div className="rounded-3xl border border-paper-deep bg-card p-6 text-center shadow-sm">
        <h1 className="font-display text-2xl font-semibold text-ink">
          No personal plan yet
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          Save your Chess.com username and analyse your latest games in Settings, or
          import a coach pack there.
        </p>
        <Button
          variant="primary"
          className="mt-4"
          onClick={() => setView({ kind: "tabs", tab: view.returnTab })}
        >
          Back
        </Button>
      </div>
    );
  } else if (view.kind === "london") {
    content = (
      <LazyScreen
        load={loadLondonTrainerScreen}
        fallback={
          <p role="status" className="text-sm text-ink-soft">
            Loading {specById(view.openingId).title}…
          </p>
        }
        onBack={() => setView({ kind: "tabs", tab: view.returnTo })}
        render={(Screen) => (
          <Screen
            spec={specById(view.openingId)}
            nodeId={view.nodeId}
            patternId={view.patternId}
            progress={progress}
            onIntroduce={handleLearned}
            scheduled={view.scheduled}
            onGrade={applyGrade}
            onContentLoaded={handleLondonContent}
            onExit={handleDrillExit}
          />
        )}
      />
    );
  } else {
    const line = findLine(view.lineId);
    if (!line) {
      content = (
        <div className="rounded-3xl border border-paper-deep bg-card p-6 text-center shadow-sm">
          <h1 className="font-display text-2xl font-semibold text-ink">Line not found</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            That line is not part of the bundled repertoire.
          </p>
          <Button
            variant="primary"
            className="mt-4"
            onClick={() => setView({ kind: "tabs", tab: "openings" })}
          >
            Back to Openings
          </Button>
        </div>
      );
    } else if (view.kind === "learn") {
      content = (
        <LazyScreen
          load={loadLearnScreen}
          fallback={
            <p role="status" className="text-sm text-ink-soft">
              Loading lesson…
            </p>
          }
          onBack={handleLearnExit}
          render={(Screen) => (
            <Screen
              key={line.id}
              line={line}
              lineIntroduced={Boolean(
                progress.introduced[line.id] || progress.cards[line.id],
              )}
              backLabel={learnBackLabel(view.returnTo)}
              onExit={handleLearnExit}
              onDrill={handleLearnDrill}
              onLearned={handleLearned}
            />
          )}
        />
      );
    } else {
      content = (
        <LazyScreen
          load={loadDrillScreen}
          fallback={
            <p role="status" className="text-sm text-ink-soft">
              Loading drill…
            </p>
          }
          onBack={handleDrillExit}
          render={(Screen) => (
            <Screen
              key={`${line.id}-${session ? session.index : "solo"}`}
              line={line}
              session={
                session
                  ? {
                      index: session.index,
                      total: session.queue.length,
                      hasNext:
                        session.kind === "learn"
                          ? unintroducedLineIds(repertoire, progress).some(
                              (id) => id !== line.id,
                            )
                          : undefined,
                    }
                  : null
              }
              backLabel={view.returnTo === "path" ? BACK_TO_PATH : undefined}
              onExit={handleDrillExit}
              onGrade={handleGrade}
              onContinue={handleContinueSession}
              onDone={handleDrillDone}
            />
          )}
        />
      );
    }
  }

  const activeTab: Tab = tabForView(view);

  const showTabs = !(view.kind === "drill" && session !== null);
  const focusPlayerActive = view.kind === "focus" && boardPlayer !== "none";
  const isOneScreenView =
    view.kind === "drill" ||
    view.kind === "london" ||
    view.kind === "review" ||
    view.kind === "learn" ||
    focusPlayerActive ||
    (view.kind === "tabs" && boardPlayer === "oneScreen");
  const playerActive =
    isOneScreenView ||
    focusPlayerActive ||
    (view.kind === "tabs" && boardPlayer !== "none");
  const hideCoachBanners =
    playerActive ||
    (view.kind === "tabs" &&
      (view.tab === "settings" || view.tab === "today"));
  const showUpdateBanner = updateAvailable && !playerActive;

  return (
    <div
      className={`flex min-h-dvh flex-col bg-paper${showUpdateBanner ? " has-update-banner" : ""}`}
    >
      <main
        className={`pt-safe mx-auto min-h-0 w-full max-w-xl flex-1 px-4 ${
          isOneScreenView ? "pb-0" : "pb-6"
        }`}
      >
        {!playerActive && storageError && (
          <Alert tone="warning" className="mb-4">
            {storageError}
          </Alert>
        )}
        {playerActive && storageError && (
          <p role="alert" className="sr-only">
            {storageError}
          </p>
        )}
        {!hideCoachBanners && coachRun.running && (
          <Alert tone="info" title="Analysis running" className="mb-4">
            <span className="text-ink-soft">
              {coachRun.text} ({Math.round(coachRun.percent)}%)
            </span>
          </Alert>
        )}
        {!hideCoachBanners && (coachRun.error || coachRun.result) && (
            <Alert
              tone={coachOutcomeTone(coachRun.kind, coachRun.error)}
              className="mb-4"
            >
              {coachRun.error ?? coachRun.result}
            </Alert>
          )}
        {content}
      </main>
      <div className="sticky bottom-0 z-40 w-full shrink-0">
        {showUpdateBanner && (
          <div
            role="status"
            aria-live="polite"
            className="border-t border-amber/30 bg-amber-soft"
          >
            <Button
              variant="secondary"
              block
              onClick={installPendingUpdate}
            >
              Update to the latest version
            </Button>
          </div>
        )}
        {showTabs && <BottomTabs active={activeTab} onChange={handleTabChange} />}
      </div>
    </div>
  );
}
