import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookIcon,
  CheckIcon,
  ChevronLeftIcon,
  PlayIcon,
  PuzzleIcon,
} from "../components/Icons";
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
  completeFocusNode,
  emptyFocusFlowState,
  focusPathNodes,
  focusPathProgress,
  isNodeComplete,
  nextFocusNode,
  pickCurrentFocus,
  selectFocus,
  slicePuzzlesForUnit,
  type FocusFlowState,
  type FocusId,
  type FocusNode,
} from "../lib/focusFlow";
import { loadFocusFlowState, saveFocusFlowState } from "../lib/focusFlowStorage";
import type { PuzzleAttemptPayload, PuzzleAttemptReward } from "../lib/puzzle";
import { loadPuzzlesForFilter } from "../lib/puzzleContent";
import { emptyRewards, pickPuzzleSet } from "../lib/rewards";
import type { BandId, ProgressData, Repertoire } from "../lib/types";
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
  onExit: () => void;
  onStateChange?: (state: FocusFlowState) => void;
  initialState?: FocusFlowState | null;
}

type PuzzleStepState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "ready"; puzzles: PuzzleRecord[]; index: number };

function NodeKindIcon({ kind }: { kind: FocusNode["kind"] }) {
  if (kind === "learn") return <BookIcon className="h-7 w-7" />;
  if (kind === "drill") return <PlayIcon className="h-7 w-7" />;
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
      <button
        type="button"
        onClick={onBack}
        className="mt-4 min-h-12 rounded-2xl bg-pine px-5 text-sm font-semibold text-white hover:bg-pine-light"
      >
        Back to path
      </button>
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
  onExit,
  onStateChange,
  initialState,
}: FocusFlowScreenProps) {
  const initialStateRef = useRef<FocusFlowState | null | undefined>(initialState);
  const [flowState, setFlowState] = useState<FocusFlowState | null>(
    () => initialStateRef.current ?? null,
  );
  const flowStateRef = useRef<FocusFlowState | null>(initialStateRef.current ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [puzzleStep, setPuzzleStep] = useState<PuzzleStepState | null>(null);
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
    () => buildFocusPaths({ repertoire, band, coachPack }),
    [repertoire, band, coachPack],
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

  const backToPath = () => {
    setActiveNodeId(null);
    setPuzzleStep(null);
  };

  const handleSelectFocus = (focusId: FocusId) => {
    const current = flowStateRef.current;
    if (!current) return;
    applyFlowState(selectFocus(current, focusId));
    setPickerOpen(false);
    setActiveNodeId(null);
    setPuzzleStep(null);
  };

  const activeNodeKey = activeNode?.id ?? null;
  const activeNodeKind = activeNode?.kind ?? null;
  const activePuzzleFocus = activeNode?.puzzleFocus ?? null;
  const activeUnitCount = currentFocus?.units.length ?? 1;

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
        const unitCount = activeUnitCount > 0 ? activeUnitCount : 1;
        const sliced = slicePuzzlesForUnit(loaded, activeNodeKey, unitCount);
        let picked = pickPuzzleSet(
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
        if (picked.length === 0) {
          setPuzzleStep({ status: "empty" });
        } else {
          setPuzzleStep({ status: "ready", puzzles: picked, index: 0 });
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
        <header>
          <button
            type="button"
            onClick={onExit}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <ChevronLeftIcon className="h-5 w-5" />
            Back
          </button>
          <p className="mt-2 text-sm font-bold uppercase tracking-[0.2em] text-amber">
            Focus flow
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">
            Choose a focus
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Pick a guided path. Lessons, drills and puzzles unlock one step at a time.
          </p>
        </header>

        <ul className="space-y-3">
          {paths.map((path) => {
            const { done, total } = focusPathProgress(path, flowState);
            const percent = total > 0 ? Math.round((done / total) * 100) : 0;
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
                      {path.subtitle}
                    </p>
                  </div>
                  {isLast && path.available && (
                    <span className="shrink-0 rounded-full bg-sage px-2.5 py-1 text-xs font-semibold text-pine">
                      Current
                    </span>
                  )}
                </div>
                {total > 0 && (
                  <div className="mt-3 flex items-center gap-2">
                    <div
                      role="progressbar"
                      aria-label={`${path.title} progress`}
                      aria-valuemin={0}
                      aria-valuemax={Math.max(1, total)}
                      aria-valuenow={done}
                      className="h-2.5 flex-1 overflow-hidden rounded-full bg-sand"
                    >
                      <div
                        className="h-full rounded-full bg-amber transition-[width]"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-soft">
                      {done}/{total}
                    </span>
                  </div>
                )}
                {path.available ? (
                  <button
                    type="button"
                    onClick={() => handleSelectFocus(path.id)}
                    aria-label={`${actionLabel} ${path.title}`}
                    className="mt-3 flex min-h-12 w-full items-center justify-center rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
                  >
                    {actionLabel}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled
                      className="mt-3 flex min-h-12 w-full cursor-not-allowed items-center justify-center rounded-2xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink-soft opacity-60"
                    >
                      Unavailable
                    </button>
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
            onExit={backToPath}
            onDrill={(lineId) => startDrillStepFor(lineId)}
            onLearned={(lineId) => {
              onLineLearned(lineId);
              markComplete(currentFocus.id, activeNode.id);
            }}
          />
        );
      }
      return (
        <DrillScreen
          key={`${activeNode.id}-${line.id}`}
          line={line}
          session={{ index: 0, total: 1 }}
          onExit={backToPath}
          onGrade={(passed) => {
            const outcome = onGradeLine(line.id, passed);
            if (passed) markComplete(currentFocus.id, activeNode.id);
            return outcome;
          }}
          onContinue={backToPath}
          onDone={backToPath}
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
            <button
              type="button"
              onClick={backToPath}
              className="mt-4 min-h-12 rounded-2xl border border-paper-deep bg-paper px-5 text-sm font-semibold text-ink hover:bg-paper-deep"
            >
              Back to path
            </button>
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
      if (puzzleStep.status === "empty") {
        return (
          <StepMessage
            title="No puzzles available"
            body="There are no puzzles for this step in your planned band right now."
            onBack={backToPath}
          />
        );
      }
      const { puzzles, index } = puzzleStep;
      const currentPuzzle = puzzles[index];
      if (!currentPuzzle) {
        return (
          <StepMessage
            title="No puzzles available"
            body="There are no puzzles for this step in your planned band right now."
            onBack={backToPath}
          />
        );
      }
      const hasNext = index + 1 < puzzles.length;
      return (
        <PuzzlePlayer
          key={currentPuzzle.id}
          puzzle={currentPuzzle}
          onRecordAttempt={onPuzzleAttempt}
          onExit={backToPath}
          exitLabel="Back to path"
          sessionInfo={{ index, total: puzzles.length }}
          nextLabel={hasNext ? "Next" : "Finish"}
          onNext={() => {
            if (hasNext) {
              setPuzzleStep({ ...puzzleStep, index: index + 1 });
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
        exitLabel="Back to path"
        sessionInfo={null}
        nextLabel="Finish"
        onNext={() => {
          markComplete(currentFocus.id, activeNode.id);
          backToPath();
        }}
      />
    );
  }

  const nodes = focusPathNodes(currentFocus);
  const nextNode = nextFocusNode(currentFocus, flowState);
  const { done, total } = focusPathProgress(currentFocus, flowState);
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const continueNode = nextNode ?? nodes[0] ?? null;
  const nodeIndexById = new Map(nodes.map((node, index) => [node.id, index] as const));

  return (
    <div className="space-y-6 pb-28">
      <header>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <ChevronLeftIcon className="h-5 w-5" />
            Back
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveNodeId(null);
              setPuzzleStep(null);
              setPickerOpen(true);
            }}
            className="min-h-11 rounded-xl border border-paper-deep bg-card px-3 text-sm font-semibold text-pine hover:bg-paper"
          >
            Change focus
          </button>
        </div>
        <p className="mt-2 text-sm font-bold uppercase tracking-[0.2em] text-amber">
          Focus flow
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">
          {currentFocus.title}
        </h1>
        <p className="mt-1 text-sm text-ink-soft">{currentFocus.subtitle}</p>
        <div className="mt-3 flex items-center gap-2">
          <div
            role="progressbar"
            aria-label={`${currentFocus.title} focus flow progress`}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, total)}
            aria-valuenow={done}
            className="h-2.5 flex-1 overflow-hidden rounded-full bg-sand"
          >
            <div
              className="h-full rounded-full bg-amber transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-soft">
            {done}/{total}
          </span>
        </div>
      </header>

      {nextNode === null && nodes.length > 0 && (
        <div
          role="status"
          className="rounded-2xl border border-sage-deep bg-sage/70 px-4 py-3 text-sm font-semibold text-pine"
        >
          Focus complete — every step in this path is done.
        </div>
      )}

      <div className="space-y-6">
        {currentFocus.units.map((unit) => (
          <section key={unit.id} aria-labelledby={`${unit.id}-heading`}>
            <h2
              id={`${unit.id}-heading`}
              className="mb-3 text-center text-sm font-bold uppercase tracking-[0.14em] text-ink-soft"
            >
              {unit.title}
            </h2>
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
                      <span className="mb-1 rounded-full bg-amber px-2.5 py-0.5 text-xs font-bold uppercase tracking-[0.12em] text-white">
                        Start
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        if (locked) return;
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

      <div
        className="sticky z-30 -mx-4 px-4 pt-2"
        style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom, 0px))" }}
      >
        <div className="mx-auto max-w-xl rounded-2xl border border-paper-deep bg-card/95 p-2 shadow-[0_-6px_24px_rgba(0,0,0,0.3)] backdrop-blur">
          {continueNode ? (
            <button
              type="button"
              onClick={() => {
                setPuzzleStep(null);
                setActiveNodeId(continueNode.id);
              }}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-pine px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-pine-light active:scale-[0.99]"
            >
              <PlayIcon className="h-5 w-5 shrink-0" />
              {nextNode ? `Continue · ${nextNode.title}` : "Replay from start"}
            </button>
          ) : (
            <p className="px-3 py-2 text-center text-sm text-ink-soft">
              This focus has no steps yet.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
