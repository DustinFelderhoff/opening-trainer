import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { BookIcon, CheckIcon, PlayIcon, PuzzleIcon } from "../components/Icons";
import {
  Button,
  Eyebrow,
  Pill,
  ProgressBar,
  ScreenHeader,
  StickyNext,
} from "../components/ui";
import { FOCUS_PUZZLES_PER_SET } from "../data/focusPaths";
import type { DecodedPuzzlePack, PuzzleRecord } from "../lib/codec";
import {
  mapCoachPackCrushPuzzles,
  mapCoachPackPuzzles,
  type CoachPack,
  type MappedCoachPuzzle,
} from "../lib/coachPack";
import {
  buildFocusPaths,
  type BuildFocusPathsInput,
  completeFocusNode,
  emptyFocusFlowState,
  focusPathNodes,
  focusPathProgress,
  focusSetProgressFor,
  focusSubtitle,
  isNodeComplete,
  nextFocusNode,
  nextFocusNodeAfter,
  pickCurrentFocus,
  saveFocusSetProgress,
  selectFocus,
  slicePuzzlesForUnit,
  type FocusFlowState,
  type FocusId,
  type FocusNode,
} from "../lib/focusFlow";
import { loadFocusFlowState, saveFocusFlowState } from "../lib/focusFlowStorage";
import { mainLines } from "../lib/lessonContent";
import type { PuzzleAttemptPayload, PuzzleAttemptReward } from "../lib/puzzle";
import { loadPuzzlesForFilter } from "../lib/puzzleContent";
import { emptyRewards, pickPuzzleSet } from "../lib/rewards";
import { specById } from "../lib/openingSpec";
import type { BandId, ProgressData, Repertoire, ReviewMode } from "../lib/types";
import type { LondonTrainerScreenProps } from "./LondonTrainerScreen";
import {
  BACK_TO_PATH,
  CONTINUE_NEXT_STEP,
  type BoardPlayerMode,
} from "../components/todayModel";
import { DrillScreen, type GradeOutcome } from "./DrillScreen";
import { LearnScreen } from "./LearnScreen";
import { PuzzlePlayer } from "./PuzzlePlayer";

export interface FocusFlowScreenProps {
  progress: ProgressData;
  repertoire: Repertoire;
  corePack: DecodedPuzzlePack | null;
  coachPack: CoachPack | null;
  today: string;
  band: BandId;
  onPuzzleAttempt: (
    puzzle: PuzzleRecord,
    payload: PuzzleAttemptPayload,
    isPotd: boolean,
    potdDate?: string,
    fromToday?: boolean,
  ) => PuzzleAttemptReward;
  onGradeLine: (lineId: string, passed: boolean) => GradeOutcome;
  onLineLearned: (lineId: string) => void;
  /** Opening positions (card ids) learned or graded inside a focus opening path. */
  onOpeningGrade?: (cardId: string, passed: boolean, mode: ReviewMode) => void;
  onExit: () => void;
  onStateChange?: (state: FocusFlowState) => void;
  initialState?: FocusFlowState | null;
  onBoardPlayerChange?: (mode: BoardPlayerMode) => void;
}

type PuzzleStepState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "ready"; puzzles: PuzzleRecord[]; index: number };

function NodeKindIcon({ kind }: { kind: FocusNode["kind"] }) {
  if (kind === "learn") return <BookIcon className="h-7 w-7" />;
  if (kind === "drill") return <PlayIcon className="h-7 w-7" />;
  if (kind === "opening") return <BookIcon className="h-7 w-7" />;
  return <PuzzleIcon className="h-7 w-7" />;
}

function StepMessage({
  title,
  body,
  onBack,
}: {
  title: string;
  body: string;
  onBack: () => void;
}) {
  return (
    <div className="rounded-3xl border border-paper-deep bg-card p-6 text-center shadow-sm">
      <h1 className="font-display text-2xl font-semibold text-ink">{title}</h1>
      <p role="alert" className="mt-2 text-sm leading-relaxed text-ink-soft">
        {body}
      </p>
      <Button variant="primary" className="mt-4" onClick={onBack}>
        {BACK_TO_PATH}
      </Button>
    </div>
  );
}

export function FocusFlowScreen({
  progress,
  repertoire,
  corePack,
  coachPack,
  band,
  onPuzzleAttempt,
  onGradeLine,
  onLineLearned,
  onOpeningGrade,
  onExit,
  onStateChange,
  initialState,
  onBoardPlayerChange,
}: FocusFlowScreenProps) {
  // The opening trees (built from the Lichess lines) and the trainer that plays them load lazily.
  const [trees, setTrees] = useState<NonNullable<BuildFocusPathsInput["trees"]>>({});
  const [Trainer, setTrainer] = useState<
    ((props: LondonTrainerScreenProps) => ReactElement) | null
  >(null);
  useEffect(() => {
    let cancelled = false;
    void import("../lib/londonContent")
      .then(async (module) => {
        for (const id of ["london", "caro-kann"] as const) {
          const result = await module.loadLondonContent(undefined, specById(id));
          if (cancelled || !result.ok) continue;
          setTrees((current) => ({ ...current, [id]: result.content.tree }));
        }
      })
      .catch(() => undefined);
    void import("./LondonTrainerScreen")
      .then((module) => {
        if (!cancelled) setTrainer(() => module.LondonTrainerScreen);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const initialStateRef = useRef<FocusFlowState | null | undefined>(initialState);
  const [flowState, setFlowState] = useState<FocusFlowState | null>(
    () => initialStateRef.current ?? null,
  );
  const flowStateRef = useRef<FocusFlowState | null>(initialStateRef.current ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerFrom, setPickerFrom] = useState<"today" | "path">("today");
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [puzzleStep, setPuzzleStep] = useState<PuzzleStepState | null>(null);
  const [puzzleReload, setPuzzleReload] = useState(0);
  const pathScrollRef = useRef(0);
  const pathRestoreRef = useRef<number | null>(null);
  const pathJustOpenedRef = useRef(true);
  const lastFocusRef = useRef<string | null>(null);
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const progressRef = useRef(progress);
  progressRef.current = progress;

  useEffect(() => {
    // App owns the initial load when it already has the state; only fall back to
    // loading here when opened before App's read resolved.
    if (initialStateRef.current) return;
    let cancelled = false;
    loadFocusFlowState()
      .then((loaded) => {
        if (cancelled) return;
        flowStateRef.current = loaded;
        setFlowState(loaded);
      })
      .catch(() => {
        if (cancelled) return;
        const fallback = emptyFocusFlowState();
        flowStateRef.current = fallback;
        setFlowState(fallback);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const paths = useMemo(
    () => buildFocusPaths({ repertoire, band, coachPack, mainLines, trees }),
    [repertoire, band, coachPack, trees],
  );
  const currentFocus = flowState ? pickCurrentFocus(flowState, paths) : null;

  const mappedCoach = useMemo<MappedCoachPuzzle[]>(
    () => [
      ...mapCoachPackPuzzles(coachPack),
      ...mapCoachPackCrushPuzzles(coachPack),
    ],
    [coachPack],
  );

  const activeNode = useMemo<FocusNode | null>(() => {
    if (!activeNodeId || !currentFocus) return null;
    return focusPathNodes(currentFocus).find((node) => node.id === activeNodeId) ?? null;
  }, [activeNodeId, currentFocus]);

  const pathNodes = useMemo(
    () => (currentFocus ? focusPathNodes(currentFocus) : []),
    [currentFocus],
  );
  const pathNextNode = useMemo(
    () => (currentFocus && flowState ? nextFocusNode(currentFocus, flowState) : null),
    [currentFocus, flowState],
  );
  const pathCurrentNode = pathNextNode ?? pathNodes[0] ?? null;

  const solverVisible = Boolean(
    activeNode &&
      (activeNode.kind !== "puzzles" || puzzleStep?.status === "ready"),
  );
  const playerMode: BoardPlayerMode = solverVisible ? "oneScreen" : "none";
  useEffect(() => {
    onBoardPlayerChange?.(playerMode);
    return () => {
      if (playerMode !== "none") onBoardPlayerChange?.("none");
    };
  }, [playerMode, onBoardPlayerChange]);

  useLayoutEffect(() => {
    if (!flowState || pickerOpen || !currentFocus || activeNode) return;
    if (pathRestoreRef.current !== null) {
      const saved = pathRestoreRef.current;
      pathRestoreRef.current = null;
      lastFocusRef.current = currentFocus.id;
      window.scrollTo({ top: saved, left: 0, behavior: "auto" });
      return;
    }
    const focusChanged = lastFocusRef.current !== currentFocus.id;
    lastFocusRef.current = currentFocus.id;
    if (focusChanged || pathJustOpenedRef.current) {
      pathJustOpenedRef.current = false;
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    }
    if (pathCurrentNode) {
      const node = Array.from(
        document.querySelectorAll<HTMLElement>("[data-focus-node]"),
      ).find((element) => element.dataset.focusNode === pathCurrentNode.id);
      node?.scrollIntoView({ block: "center" });
    }
  }, [
    flowState,
    pickerOpen,
    currentFocus?.id,
    activeNode?.id,
    pathCurrentNode?.id,
  ]);

  const applyFlowState = useCallback((next: FocusFlowState) => {
    const current = flowStateRef.current;
    if (current === next) return;
    flowStateRef.current = next;
    setFlowState(next);
    void saveFocusFlowState(next).catch(() => undefined);
    onStateChangeRef.current?.(next);
  }, []);

  const markComplete = useCallback(
    (focusId: FocusId, nodeId: string) => {
      const current = flowStateRef.current;
      if (!current) return;
      applyFlowState(completeFocusNode(current, focusId, nodeId));
    },
    [applyFlowState],
  );

  const clearSetProgress = useCallback(
    (focusId: FocusId, nodeId: string) => {
      const current = flowStateRef.current;
      const entry = current?.focuses[focusId];
      if (!current || !entry?.setProgress || entry.setProgress.nodeId !== nodeId) {
        return;
      }
      const nextEntry = { ...entry };
      delete nextEntry.setProgress;
      applyFlowState({
        ...current,
        focuses: { ...current.focuses, [focusId]: nextEntry },
      });
    },
    [applyFlowState],
  );

  const backToPath = () => {
    setActiveNodeId(null);
    setPuzzleStep(null);
  };

  const openPicker = () => {
    if (currentFocus) {
      pathScrollRef.current = window.scrollY;
      setPickerFrom("path");
    } else {
      setPickerFrom("today");
    }
    setActiveNodeId(null);
    setPuzzleStep(null);
    setPickerOpen(true);
  };

  const closePicker = () => {
    if (pickerFrom === "path" && currentFocus) {
      pathRestoreRef.current = pathScrollRef.current;
      setPickerOpen(false);
      setPickerFrom("today");
      return;
    }
    onExit();
  };

  const handleSelectFocus = (focusId: FocusId) => {
    const current = flowStateRef.current;
    if (!current) return;
    applyFlowState(selectFocus(current, focusId));
    setPickerOpen(false);
    setPickerFrom("today");
    setActiveNodeId(null);
    setPuzzleStep(null);
    pathJustOpenedRef.current = true;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  };

  const activeNodeKey = activeNode?.id ?? null;
  const activeNodeKind = activeNode?.kind ?? null;
  const activePuzzleFocus = activeNode?.puzzleFocus ?? null;
  const activeUnitCount =
    activeNode?.kind === "puzzles" ? 1 : (currentFocus?.units.length ?? 1);
  const activeFocusId = currentFocus?.id ?? null;

  useEffect(() => {
    if (!activeNodeKey || activeNodeKind !== "puzzles") {
      setPuzzleStep(null);
      return;
    }
    if (!corePack) {
      setPuzzleStep({ status: "loading" });
      return;
    }
    let cancelled = false;
    setPuzzleStep({ status: "loading" });
    const focus = activePuzzleFocus ?? "middlegame-tactics";
    loadPuzzlesForFilter(corePack, band, focus)
      .then((loaded) => {
        if (cancelled) return;
        const rewards = progressRef.current.rewards ?? emptyRewards();
        const saved =
          activeFocusId && flowStateRef.current
            ? focusSetProgressFor(
                flowStateRef.current,
                activeFocusId,
                activeNodeKey,
              )
            : undefined;
        let picked: PuzzleRecord[] | null = null;
        let resumeIndex = 0;
        if (
          saved &&
          saved.ids.length > 0 &&
          saved.index >= 0 &&
          saved.index < saved.ids.length
        ) {
          const byId = new Map(loaded.map((puzzle) => [puzzle.id, puzzle] as const));
          const savedPuzzles = saved.ids
            .map((id) => byId.get(id))
            .filter((puzzle): puzzle is PuzzleRecord => Boolean(puzzle));
          if (savedPuzzles.length === saved.ids.length) {
            picked = savedPuzzles;
            resumeIndex = saved.index;
          }
        }
        if (!picked) {
          const sliced = slicePuzzlesForUnit(
            loaded,
            activeNodeKey,
            activeUnitCount,
          );
          picked = pickPuzzleSet(
            sliced,
            rewards,
            band,
            focus,
            FOCUS_PUZZLES_PER_SET,
            [],
          );
          if (picked.length === 0) {
            picked = pickPuzzleSet(
              loaded,
              rewards,
              band,
              focus,
              FOCUS_PUZZLES_PER_SET,
              [],
            );
          }
        }
        if (picked.length === 0) {
          setPuzzleStep({ status: "empty" });
          return;
        }
        const ready = picked;
        setPuzzleStep({ status: "ready", puzzles: ready, index: resumeIndex });
        const currentFlow = flowStateRef.current;
        if (activeFocusId && currentFlow) {
          const existing = currentFlow.focuses[activeFocusId]?.setProgress;
          const ids = ready.map((puzzle) => puzzle.id);
          const unchanged =
            existing &&
            existing.nodeId === activeNodeKey &&
            existing.index === resumeIndex &&
            existing.ids.length === ids.length &&
            existing.ids.every((id, i) => id === ids[i]);
          if (!unchanged) {
            applyFlowState(
              saveFocusSetProgress(currentFlow, activeFocusId, {
                nodeId: activeNodeKey,
                ids,
                index: resumeIndex,
              }),
            );
          }
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPuzzleStep({
          status: "error",
          message:
            error instanceof Error && error.message
              ? error.message
              : "Couldn't load this puzzle set. Check your connection and try again.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [
    corePack,
    band,
    activeNodeKey,
    activeNodeKind,
    activePuzzleFocus,
    activeUnitCount,
    activeFocusId,
    applyFlowState,
    puzzleReload,
  ]);

  if (!flowState) {
    return (
      <p role="status" className="text-sm text-ink-soft">
        Loading focus flow…
      </p>
    );
  }

  if (pickerOpen || !currentFocus) {
    return (
      <div className="space-y-5">
        <ScreenHeader
          back={{ label: "Back", onClick: closePicker }}
          eyebrow="Focus flow"
          title="Choose a focus"
          subtitle="Pick a guided path. Lessons, drills and puzzles unlock in order."
        />

        <ul className="space-y-3">
          {paths.map((path) => {
            const { done, total } = focusPathProgress(path, flowState);
            const isLast = flowState.lastFocus === path.id;
            const actionLabel = done > 0 ? "Continue" : "Start";
            return (
              <li
                key={path.id}
                className={`rounded-3xl border border-paper-deep bg-card p-4 shadow-sm ${
                  path.available ? "" : "opacity-80"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl font-semibold leading-tight text-ink">
                      {path.title}
                    </h2>
                    <p className="mt-1 text-sm leading-snug text-ink-soft">
                      {focusSubtitle(path, band, corePack)}
                    </p>
                  </div>
                  {isLast && path.available && (
                    <span className="shrink-0 rounded-full bg-sage px-2.5 py-1 text-body font-semibold text-pine">
                      Current
                    </span>
                  )}
                </div>
                {total > 0 && (
                  <div className="mt-3 flex items-center gap-2">
                    <ProgressBar
                      value={done}
                      max={Math.max(1, total)}
                      label={`${path.title} progress`}
                      className="flex-1"
                    />
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-soft">
                      {done}/{total}
                    </span>
                  </div>
                )}
                {path.available ? (
                  <Button
                    variant="primary"
                    block
                    className="mt-3"
                    aria-label={`${actionLabel} ${path.title}`}
                    onClick={() => handleSelectFocus(path.id)}
                  >
                    {actionLabel}
                  </Button>
                ) : (
                  <>
                    <Button variant="secondary" block disabled className="mt-3">
                      Unavailable
                    </Button>
                    <p
                      role="note"
                      className="mt-2 rounded-2xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft"
                    >
                      {path.unavailableReason ?? "This focus is not available yet."}
                    </p>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  const startDrillStepFor = (lineId?: string) => {
    const nodes = focusPathNodes(currentFocus);
    const drills = nodes.filter((node) => node.kind === "drill" && node.lineId);
    const currentLineId = activeNode?.lineId;
    const preferredLineId =
      activeNode?.kind === "learn" ? currentLineId : lineId ?? currentLineId;
    const match =
      drills.find((node) => node.lineId === preferredLineId) ??
      drills.find((node) => node.lineId === lineId) ??
      drills.find((node) => node.lineId === currentLineId);
    if (match) {
      setPuzzleStep(null);
      setActiveNodeId(match.id);
    }
  };

  if (activeNode) {
    if (activeNode.kind === "opening") {
      if (!Trainer || !activeNode.openingId) {
        return (
          <div className="rounded-3xl border border-paper-deep bg-card p-6 text-center shadow-sm">
            <p role="status" className="text-sm text-ink-soft">
              Loading the trainer…
            </p>
            <Button variant="secondary" className="mt-4" onClick={backToPath}>
              {BACK_TO_PATH}
            </Button>
          </div>
        );
      }
      const focusId = currentFocus.id;
      const nodeId = activeNode.id;
      return (
        <Trainer
          key={nodeId}
          spec={specById(activeNode.openingId)}
          nodeId={activeNode.positionId}
          progress={progress}
          onIntroduce={onLineLearned}
          onGrade={(lineId, passed, mode) => {
            onOpeningGrade?.(lineId, passed, mode);
            if (passed) markComplete(focusId, nodeId);
          }}
          onExit={backToPath}
        />
      );
    }
    if (activeNode.kind === "learn" || activeNode.kind === "drill") {
      const line = activeNode.lineId
        ? repertoire.openings.find((opening) => opening.id === activeNode.lineId)
        : undefined;
      if (!line) {
        return (
          <StepMessage
            title="Line not found"
            body="That line is not part of the bundled repertoire."
            onBack={backToPath}
          />
        );
      }
      if (activeNode.kind === "learn") {
        return (
          <LearnScreen
            key={`${activeNode.id}-${line.id}`}
            line={line}
            lineIntroduced={Boolean(
              progress.introduced[line.id] || progress.cards[line.id],
            )}
            backLabel={BACK_TO_PATH}
            onExit={backToPath}
            onDrill={(lineId) => startDrillStepFor(lineId)}
            onLearned={(lineId) => {
              onLineLearned(lineId);
              markComplete(currentFocus.id, activeNode.id);
            }}
          />
        );
      }
      const nextAfter = nextFocusNodeAfter(flowState, currentFocus, activeNode.id);
      const nextStep =
        nextAfter && nextAfter.id !== activeNode.id ? nextAfter : null;
      return (
        <DrillScreen
          key={`${activeNode.id}-${line.id}`}
          line={line}
          session={null}
          backLabel={BACK_TO_PATH}
          exitLabel={BACK_TO_PATH}
          doneLabel={nextStep ? CONTINUE_NEXT_STEP : BACK_TO_PATH}
          onExit={backToPath}
          onGrade={(passed) => {
            const outcome = onGradeLine(line.id, passed);
            if (passed) markComplete(currentFocus.id, activeNode.id);
            return outcome;
          }}
          onContinue={backToPath}
          onDone={() => {
            if (nextStep) {
              markComplete(currentFocus.id, activeNode.id);
              setPuzzleStep(null);
              setActiveNodeId(nextStep.id);
            } else {
              backToPath();
            }
          }}
        />
      );
    }

    if (activeNode.kind === "puzzles") {
      if (!puzzleStep || puzzleStep.status === "loading") {
        return (
          <div className="rounded-3xl border border-paper-deep bg-card p-6 text-center shadow-sm">
            <p role="status" className="text-sm text-ink-soft">
              Loading puzzles…
            </p>
            <Button variant="secondary" className="mt-4" onClick={backToPath}>
              {BACK_TO_PATH}
            </Button>
          </div>
        );
      }
      if (puzzleStep.status === "error") {
        return (
          <StepMessage
            title="Couldn't load puzzles"
            body={puzzleStep.message}
            onBack={backToPath}
          />
        );
      }
      const noPuzzles = (
        <StepMessage
          title="No puzzles available"
          body="There are no puzzles for this step in your planned band right now."
          onBack={backToPath}
        />
      );
      if (puzzleStep.status === "empty") return noPuzzles;
      const { puzzles, index } = puzzleStep;
      const currentPuzzle = puzzles[index];
      if (!currentPuzzle) return noPuzzles;
      const hasNext = index + 1 < puzzles.length;
      const isTactics = currentFocus.id === "tactics";
      const nextAfter = nextFocusNodeAfter(flowState, currentFocus, activeNode.id);
      const nextUnit =
        nextAfter && nextAfter.id !== activeNode.id ? nextAfter : null;
      return (
        <PuzzlePlayer
          key={currentPuzzle.id}
          puzzle={currentPuzzle}
          onRecordAttempt={onPuzzleAttempt}
          onExit={backToPath}
          exitLabel={BACK_TO_PATH}
          sessionInfo={{ index, total: puzzles.length }}
          nextLabel={
            hasNext
              ? "Next"
              : nextUnit
                ? "Next unit"
                : isTactics
                  ? "Another set"
                  : "Finish"
          }
          onNext={() => {
            if (hasNext) {
              const nextIndex = index + 1;
              setPuzzleStep({ ...puzzleStep, index: nextIndex });
              const currentFlow = flowStateRef.current;
              if (currentFlow) {
                applyFlowState(
                  saveFocusSetProgress(currentFlow, currentFocus.id, {
                    nodeId: activeNode.id,
                    ids: puzzles.map((puzzle) => puzzle.id),
                    index: nextIndex,
                  }),
                );
              }
            } else if (nextUnit) {
              markComplete(currentFocus.id, activeNode.id);
              setPuzzleStep(null);
              setActiveNodeId(nextUnit.id);
            } else if (isTactics) {
              clearSetProgress(currentFocus.id, activeNode.id);
              markComplete(currentFocus.id, activeNode.id);
              setPuzzleStep({ status: "loading" });
              setPuzzleReload((n) => n + 1);
            } else {
              markComplete(currentFocus.id, activeNode.id);
              backToPath();
            }
          }}
        />
      );
    }

    const mapped = activeNode.coachPuzzleId
      ? mappedCoach.find((entry) => entry.puzzle.id === activeNode.coachPuzzleId)
      : undefined;
    if (!mapped) {
      return (
        <StepMessage
          title="Puzzle not found"
          body="This puzzle is no longer in your saved game analysis."
          onBack={backToPath}
        />
      );
    }
    return (
      <PuzzlePlayer
        key={mapped.record.id}
        puzzle={mapped.record}
        coachPuzzle={mapped.puzzle}
        onRecordAttempt={onPuzzleAttempt}
        onExit={backToPath}
        exitLabel={BACK_TO_PATH}
        sessionInfo={null}
        nextLabel="Finish"
        onNext={() => {
          markComplete(currentFocus.id, activeNode.id);
          backToPath();
        }}
      />
    );
  }

  const nodes = pathNodes;
  const nextNode = pathNextNode;
  const { done, total } = focusPathProgress(currentFocus, flowState);
  const continueNode = nextNode ?? nodes[0] ?? null;
  const nodeIndexById = new Map(nodes.map((node, index) => [node.id, index] as const));

  return (
    <div className="space-y-6 pb-20">
      <div>
        <ScreenHeader
          back={{ label: "Back", onClick: onExit }}
          topRight={
            <Button variant="secondary" size="sm" onClick={openPicker}>
              Change focus
            </Button>
          }
          eyebrow="Focus flow"
          title={currentFocus.title}
          subtitle={currentFocus.subtitle}
        />
        <div className="mt-3 flex items-center gap-2">
          <ProgressBar
            value={done}
            max={Math.max(1, total)}
            label={`${currentFocus.title} focus flow progress`}
            className="flex-1"
          />
          <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-soft">
            {done}/{total}
          </span>
        </div>
      </div>

      {nextNode === null && nodes.length > 0 && (
        <div
          role="status"
          className="rounded-2xl border border-sage-deep bg-sage/70 px-4 py-3 text-sm font-semibold text-pine"
        >
          {currentFocus.id === "tactics"
            ? "Tactics set complete — another 5 unattempted puzzles are ready."
            : "Focus complete — every step in this path is done."}
        </div>
      )}

      <div className="space-y-6">
        {currentFocus.units.map((unit) => (
          <section key={unit.id} aria-labelledby={`${unit.id}-heading`}>
            <div className="mb-3 flex items-center justify-center gap-2">
              <Eyebrow as="p" id={`${unit.id}-heading`} className="text-center">
                {unit.title}
              </Eyebrow>
              {unit.mainLine && (
                <Pill tone="accent" uppercase>
                  Main line
                </Pill>
              )}
            </div>
            <ol className="flex flex-col gap-4">
              {unit.nodes.map((node) => {
                const index = nodeIndexById.get(node.id) ?? 0;
                const completed = isNodeComplete(flowState, currentFocus.id, node.id);
                const isCurrent = !completed && nextNode?.id === node.id;
                const locked = !completed && !isCurrent;
                const stateLabel = completed
                  ? "completed"
                  : isCurrent
                    ? "current"
                    : "locked";
                const alignClass =
                  index % 2 === 0
                    ? "items-start pl-4 sm:pl-10"
                    : "items-end pr-4 sm:pr-10";
                return (
                  <li key={node.id} className={`flex flex-col ${alignClass}`}>
                    {isCurrent && (
                      <span className="mb-1 rounded-full bg-amber px-2.5 py-0.5 text-body font-bold uppercase tracking-[0.12em] text-white">
                        Start
                      </span>
                    )}
                    <button
                      type="button"
                      data-focus-node={node.id}
                      disabled={locked}
                      onClick={() => {
                        if (locked) return;
                        pathJustOpenedRef.current = false;
                        setPuzzleStep(null);
                        setActiveNodeId(node.id);
                      }}
                      aria-label={`${node.title} — ${stateLabel}${
                        completed ? ". Replay" : isCurrent ? ". Start" : ""
                      }`}
                      className={`relative flex h-16 w-16 items-center justify-center rounded-full border-2 transition-transform active:scale-95 disabled:cursor-not-allowed ${
                        completed
                          ? "border-sage-deep bg-sage text-pine"
                          : isCurrent
                            ? "border-amber bg-pine text-white shadow-lg ring-4 ring-amber/40"
                            : "border-paper-deep bg-sand text-ink-soft opacity-45"
                      }`}
                    >
                      {completed ? (
                        <CheckIcon className="h-7 w-7" />
                      ) : (
                        <NodeKindIcon kind={node.kind} />
                      )}
                    </button>
                    <p
                      className={`mt-1.5 max-w-[12rem] text-center text-sm font-semibold leading-snug ${
                        locked ? "text-ink-soft/60" : "text-ink"
                      } ${index % 2 === 0 ? "text-left" : "text-right"}`}
                    >
                      {node.title}
                    </p>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>

      <StickyNext label="Focus path next step">
        {continueNode ? (
          <Button
            variant="primary"
            block
            icon={<PlayIcon className="h-5 w-5 shrink-0" />}
            onClick={() => {
              if (currentFocus.id === "tactics" && nextNode === null) {
                clearSetProgress(currentFocus.id, continueNode.id);
              }
              setPuzzleStep(null);
              setActiveNodeId(continueNode.id);
            }}
          >
            {nextNode
              ? `Continue · ${nextNode.title}`
              : currentFocus.id === "tactics"
                ? "Another set"
                : "Replay from start"}
          </Button>
        ) : (
          <p className="px-3 py-2 text-center text-sm text-ink-soft">
            This focus has no steps yet.
          </p>
        )}
      </StickyNext>
    </div>
  );
}
