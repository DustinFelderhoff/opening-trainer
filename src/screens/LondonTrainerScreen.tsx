import { useEffect, useRef, useState } from "react";
import { ChessBoard, type AttemptOutcome } from "../components/ChessBoard";
import { Card } from "../components/Card";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  HintIcon,
} from "../components/Icons";
import {
  Alert,
  Button,
  Pill,
  PracticeShell,
  ScreenHeader,
  Toggle,
  type CoachBubbleProps,
} from "../components/ui";
import { fenAfterMoves } from "../lib/drill";
import {
  LONDON_OFFLINE_MESSAGE,
  loadLondonContent,
  type LondonContent,
  type LondonNode,
  type LondonTree,
} from "../lib/londonContent";
import {
  correctMove,
  familyForNode,
  fenAfterMove,
  isEngineSays,
  judgeMove,
  judgeMoveAt,
  middlegamePlanForNode,
  missMessage,
  missNote,
  nextFamily,
  nextPosition,
  patternById,
  patternNameForNode,
  sideFamiliesForBranch,
  sideFamilyById,
  sideLessonById,
  sideLessonsForBranch,
  teachingSequence,
} from "../lib/londonTree";
import { resolveLondonNodeId } from "../lib/londonAliases";
import { formatMoveLabel } from "../lib/moveText";
import type { ProgressData, ReviewMode } from "../lib/types";

export type TrainerMode = "walkthrough" | "recall" | "miss" | "leaf";

export function londonGradeTarget(
  id: string,
  passed: boolean,
  scheduled = false,
): { lineId: string; passed: boolean; mode: ReviewMode; advance: boolean } {
  const side = id.startsWith("side:");
  return {
    lineId: `london:${id}`,
    passed,
    mode: side ? "practice" : scheduled ? "session" : "practice",
    advance: !side,
  };
}

export type SideDrill =
  | { kind: "lesson"; id: string; done: boolean; missed: string | null }
  | { kind: "family"; familyId: string; nodeId: string; done: boolean; missed: string | null };

export interface TrainerState {
  nodeId: string;
  mode: TrainerMode;
  explain: boolean;
  hintShown: boolean;
  hintUsed: boolean;
  browsePly: number | null;
  missPlayed: string | null;
  visited: string[];
  finalFen: string | null;
  failed: boolean;
  graded: boolean;
  side?: SideDrill | null;
}

export interface LondonTrainerScreenProps {
  nodeId?: string;
  familyId?: string;
  patternId?: string;
  progress?: ProgressData;
  scheduled?: boolean;
  onIntroduce?: (lineId: string) => void;
  onGrade?: (
    lineId: string,
    passed: boolean,
    mode: ReviewMode,
    advance?: boolean,
  ) => void;
  onContentLoaded?: () => void;
  onExit: () => void;
}

export interface LondonTrainerViewProps {
  content: LondonContent;
  nodeId?: string;
  progress?: ProgressData;
  initialState?: TrainerState;
  onIntroduce?: (nodeId: string) => void;
  onGrade?: (nodeId: string, passed: boolean) => void;
  onExit: () => void;
}

function nodeKnown(nodeId: string, progress?: ProgressData): boolean {
  if (!progress) return false;
  const cardId = `london:${nodeId}`;
  return Boolean(progress.cards?.[cardId] || progress.introduced?.[cardId]);
}

function startNodeId(tree: LondonTree, nodeId?: string): string {
  const resolved = nodeId ? resolveLondonNodeId(nodeId) : undefined;
  if (resolved && tree.nodes[resolved]) return resolved;
  return tree.root;
}

export function initialTrainerState(
  tree: LondonTree,
  nodeId?: string,
  progress?: ProgressData,
): TrainerState {
  const start = startNodeId(tree, nodeId);
  return {
    nodeId: start,
    mode: nodeKnown(start, progress) ? "recall" : "walkthrough",
    explain: true,
    hintShown: false,
    hintUsed: false,
    browsePly: null,
    missPlayed: null,
    visited: [start],
    finalFen: null,
    failed: false,
    graded: false,
    side: null,
  };
}

export function openTrainerNode(
  tree: LondonTree,
  state: TrainerState,
  nodeId: string,
  progress?: ProgressData,
): TrainerState {
  if (!tree.nodes[nodeId]) return state;
  const seen = state.visited.includes(nodeId) || nodeKnown(nodeId, progress);
  return {
    nodeId,
    mode: seen ? "recall" : "walkthrough",
    explain: true,
    hintShown: false,
    hintUsed: false,
    browsePly: null,
    missPlayed: null,
    visited: seen ? state.visited : [...state.visited, nodeId],
    finalFen: null,
    failed: false,
    graded: false,
    side: null,
  };
}

export function applyTrainerCorrect(
  tree: LondonTree,
  state: TrainerState,
  progress?: ProgressData,
): TrainerState {
  const node = tree.nodes[state.nodeId];
  if (!node) return state;
  const reply = node.replies[0];
  if (reply) return openTrainerNode(tree, state, reply.child, progress);
  return {
    ...state,
    mode: "leaf",
    hintShown: false,
    hintUsed: false,
    browsePly: null,
    missPlayed: null,
    finalFen: fenAfterMove(node.fen, node.correct),
    graded: true,
  };
}

export function applyTrainerMiss(state: TrainerState, played: string): TrainerState {
  return {
    ...state,
    mode: "miss",
    hintShown: false,
    browsePly: null,
    missPlayed: played,
    failed: true,
    graded: true,
  };
}

export function applyTrainerHint(state: TrainerState): TrainerState {
  return {
    ...state,
    hintShown: true,
    hintUsed: true,
    failed: true,
    graded: true,
  };
}

export function applyTrainerRetry(state: TrainerState): TrainerState {
  return {
    ...state,
    mode: "recall",
    hintShown: false,
    hintUsed: false,
    browsePly: null,
    missPlayed: null,
  };
}

export function applyTrainerTryIt(state: TrainerState): TrainerState {
  return {
    ...state,
    mode: "recall",
    hintShown: false,
    hintUsed: false,
    browsePly: null,
    missPlayed: null,
  };
}

export function applyTrainerBack(
  state: TrainerState,
  tree: LondonTree,
): TrainerState {
  if (state.mode === "leaf") return state;
  const node = tree.nodes[state.nodeId];
  if (!node || node.path.length === 0) return state;
  const live = state.browsePly ?? node.path.length;
  if (live <= 0) return state;
  return { ...state, browsePly: live - 1 };
}

export function applyTrainerForward(
  state: TrainerState,
  tree: LondonTree,
): TrainerState {
  if (state.mode === "leaf" || state.browsePly === null) return state;
  const node = tree.nodes[state.nodeId];
  if (!node) return state;
  const next = state.browsePly + 1;
  return { ...state, browsePly: next >= node.path.length ? null : next };
}

function browseTextFor(node: LondonNode, browsePly: number): string {
  if (browsePly <= 0) return "Starting position.";
  const san = node.path[browsePly - 1];
  return `Reviewing ${formatMoveLabel(browsePly - 1, san)}.`;
}

function correctMarkers(node: LondonNode) {
  const move = correctMove(node);
  return {
    markers: [
      { square: move.from, kind: "danger" as const },
      { square: move.to, kind: "target" as const },
    ],
    arrows: [{ from: move.from, to: move.to, kind: "warning" as const }],
  };
}

/** Presentational trainer view; exported for unit tests with injected state. */
export function LondonTrainerView({
  content,
  nodeId,
  progress,
  initialState,
  onIntroduce,
  onGrade,
  onExit,
}: LondonTrainerViewProps) {
  const { tree } = content;
  const [state, setState] = useState<TrainerState>(() =>
    initialState ?? initialTrainerState(tree, nodeId, progress),
  );
  const gradedRef = useRef(state.graded);
  const gradedNodeRef = useRef(state.nodeId);
  if (gradedNodeRef.current !== state.nodeId) {
    gradedNodeRef.current = state.nodeId;
    gradedRef.current = state.graded;
  }
  const gradeOnce = (passed: boolean) => {
    if (gradedRef.current) return;
    gradedRef.current = true;
    onGrade?.(state.nodeId, passed);
  };
  const node = tree.nodes[state.nodeId] ?? tree.nodes[tree.root];
  const side = state.side ?? null;
  const sideLesson =
    side?.kind === "lesson" ? sideLessonById(tree, side.id) : null;
  const sideFamily =
    side?.kind === "family" ? sideFamilyById(tree, side.familyId) : null;
  const sideNode =
    side?.kind === "family" && sideFamily ? sideFamily.nodes[side.nodeId] : null;
  const sideActive = Boolean(sideLesson || sideNode);
  const plan =
    state.mode === "leaf" ? middlegamePlanForNode(tree, node) : null;
  const branchLessons =
    state.mode === "leaf" ? sideLessonsForBranch(tree, node) : [];
  const branchFamilies =
    state.mode === "leaf" ? sideFamiliesForBranch(tree, node) : [];
  const browsing = state.browsePly !== null && !sideActive;
  const patternName = patternNameForNode(content, node);
  const move = correctMove(node);
  const engineSays = isEngineSays(node);
  const engineLabel = node.engine.label ?? null;
  const badge = engineLabel ? (
    <Pill tone={node.engine.exception ? "danger" : "warning"}>
      {engineLabel}
    </Pill>
  ) : engineSays ? (
    <Pill tone="accent" uppercase>
      Engine says
    </Pill>
  ) : undefined;

  const liveHeading = node.lastBlackMove
    ? `Black played ${node.lastBlackMove}`
    : "White to move";

  const displayFen = sideActive
    ? (sideLesson?.sharedPosition ?? sideNode?.fen ?? node.fen)
    : browsing
      ? fenAfterMoves(node.path, state.browsePly ?? 0)
      : state.mode === "leaf"
        ? (state.finalFen ?? fenAfterMove(node.fen, node.correct))
        : node.fen;

  const browseText = browsing ? browseTextFor(node, state.browsePly ?? 0) : null;

  const showCorrect =
    !sideActive &&
    !browsing &&
    (state.mode === "walkthrough" ||
      state.mode === "miss" ||
      (state.mode === "recall" && state.hintShown));
  const guide = showCorrect ? correctMarkers(node) : { markers: [], arrows: [] };
  const interactiveColor =
    !browsing && (sideActive || state.mode === "recall")
      ? ("white" as const)
      : undefined;

  const sequence = teachingSequence(tree);
  const sequenceIndex = Math.max(
    0,
    sequence.findIndex((item) => item.id === node.id),
  );
  const total = Math.max(1, sequence.length);

  const canBack =
    state.mode !== "leaf" &&
    node.path.length > 0 &&
    (state.browsePly ?? node.path.length) > 0;
  const canForward = state.mode !== "leaf" && state.browsePly !== null;
  const canHint =
    state.mode === "recall" && !browsing && !state.hintUsed;

  let coach: CoachBubbleProps;
  if (sideActive) {
    const sideDone = Boolean(side?.done);
    const sideEngineLabel =
      typeof sideLesson?.engine?.label === "string"
        ? sideLesson.engine.label
        : null;
    const sideEngineBadge = sideEngineLabel ? (
      <Pill tone={sideEngineLabel.includes("[CONFIRM]") ? "danger" : "warning"}>
        {sideEngineLabel}
      </Pill>
    ) : undefined;
    const sideHeading = sideLesson
      ? "Another way players handle this"
      : (sideFamily?.name ?? "Jobava London side family");
    if (sideDone) {
      const tail = (sideLesson?.tailAfterAlternative ?? []).join(" ");
      coach = {
        heading: sideHeading,
        tone: "success",
        badge: sideEngineBadge,
        children: sideLesson ? sideLesson.why : (sideNode?.why ?? ""),
        note:
          sideLesson && tail
            ? { text: `After ${sideLesson.alternativeMove}: ${tail}` }
            : undefined,
      };
    } else {
      coach = {
        heading: sideHeading,
        tone: "muted",
        badge: sideEngineBadge,
        children: sideLesson
          ? `Play the alternative move ${sideLesson.alternativeMove} from the shared position.`
          : (sideNode?.prompt ?? "Play the side-family move."),
      };
    }
  } else if (browsing && state.mode !== "leaf") {
    coach = {
      heading: liveHeading,
      side: "white",
      tone: "muted",
      children: browseText,
    };
  } else if (state.mode === "walkthrough") {
    coach = {
      heading: liveHeading,
      side: "white",
      tone: engineLabel ? "warning" : "muted",
      badge,
      children: node.prompt,
      note: {
        text: `${state.explain || node.engine.exception ? `${node.why} ` : ""}Pattern: ${patternName}. Play ${move.san} (${move.from} → ${move.to}).`,
      },
    };
  } else if (state.mode === "miss") {
    coach = {
      heading: `Miss — ${state.missPlayed ?? "not the best"}`,
      side: "white",
      tone: "warning",
      badge,
      children: missMessage(node, state.missPlayed),
      note: { text: missNote(node) },
    };
  } else if (state.mode === "leaf") {
    coach = {
      heading: "Branch complete",
      tone: "success",
      badge,
      children: "Line complete. Next position is ready.",
      note: { text: `${node.why} Pattern: ${patternName}.` },
    };
  } else if (state.hintShown) {
    coach = {
      heading: liveHeading,
      side: "white",
      tone: "warning",
      badge,
      children: `Play ${move.san} (${move.from} → ${move.to})`,
    };
  } else {
    coach = {
      heading: liveHeading,
      side: "white",
      tone: "muted",
      badge,
      children: node.prompt,
    };
  }

  let announcement =
    coach.heading === undefined ? "" : String(coach.heading);
  if (sideActive) {
    announcement = sideActive
      ? `Side drill. ${coach.children ?? ""} ${coach.note?.text ?? ""}`
      : "";
  } else if (browsing && browseText) {
    announcement = browseText;
  } else if (state.mode === "leaf") {
    announcement = "Branch complete. Line complete. Next position is ready.";
  } else if (state.mode === "miss") {
    announcement = `Miss. ${missMessage(node, state.missPlayed)} ${missNote(node)}`;
  } else if (state.mode === "walkthrough") {
    announcement = `${liveHeading}. ${node.prompt} ${state.explain ? `${node.why} ` : ""}Pattern: ${patternName}. Play ${move.san} from ${move.from} to ${move.to}.`;
  } else if (state.hintShown) {
    announcement = `${liveHeading}. Hint. Play ${move.san} from ${move.from} to ${move.to}.`;
  } else {
    announcement = `${liveHeading}. ${node.prompt}`;
  }

  const boardLabel = `${sideActive ? "Side lesson board" : `Chessboard for ${node.id}`}. ${displayFen.split(" ")[1] === "b" ? "Black" : "White"} to move.`;
  const boardDescription = sideActive
    ? "London side lesson. Play White. Accepted only inside this side drill."
    : `London trainer. You play White. ${
    browsing && browseText
      ? browseText
      : state.mode === "walkthrough"
        ? `Walkthrough. Best move ${move.san} from ${move.from} to ${move.to}.`
        : state.mode === "miss"
          ? `Miss. Best move ${move.san} from ${move.from} to ${move.to}.`
          : state.mode === "leaf"
            ? "Branch complete."
            : state.hintShown
              ? `Hint. Play ${move.san} from ${move.from} to ${move.to}.`
              : "Find the best move for White."
  }`;

  const handleAttempt = (from: string, to: string): AttemptOutcome => {
    if (sideActive) {
      const sideFen =
        sideLesson?.sharedPosition ?? sideNode?.fen ?? node.fen;
      const sideCorrect = sideLesson?.alternativeMove ?? sideNode?.correct ?? "";
      const result = judgeMoveAt(sideFen, sideCorrect, from, to);
      if (result.outcome === "correct") {
        if (sideLesson) {
          onGrade?.(`side:${sideLesson.id}`, true);
          setState((current) =>
            current.side?.kind === "lesson"
              ? { ...current, side: { ...current.side, done: true, missed: null } }
              : current,
          );
        } else if (sideFamily && sideNode) {
          onGrade?.(`side:${sideFamily.id}:${sideNode.id}`, true);
          const child = sideNode.replies?.[0]?.child;
          setState((current) => {
            if (current.side?.kind !== "family") return current;
            return child && sideFamily.nodes[child]
              ? {
                  ...current,
                  side: { ...current.side, nodeId: child, done: false, missed: null },
                }
              : { ...current, side: { ...current.side, done: true, missed: null } };
          });
        }
        return "correct";
      }
      if (result.outcome === "wrong") {
        setState((current) =>
          current.side
            ? {
                ...current,
                side: { ...current.side, missed: result.san ?? "not the best" },
              }
            : current,
        );
        setState((current) => ({
          ...current,
          missPlayed: result.san ?? "not the best",
        }));
        return "wrong";
      }
      return "ignored";
    }
    if (state.mode !== "recall" || state.browsePly !== null) return "ignored";
    const result = judgeMove(node, from, to);
    if (result.outcome === "correct") {
      gradeOnce(!state.failed);
      setState((current) =>
        applyTrainerCorrect(tree, { ...current, graded: true }, progress),
      );
      return "correct";
    }
    if (result.outcome === "wrong") {
      gradeOnce(false);
      setState((current) =>
        applyTrainerMiss(current, result.san ?? "not the best"),
      );
      return "wrong";
    }
    return "ignored";
  };

  const handleBack = () =>
    setState((current) => applyTrainerBack(current, tree));
  const handleForward = () =>
    setState((current) => applyTrainerForward(current, tree));
  const handleHint = () => {
    if (!canHint) return;
    gradeOnce(false);
    setState((current) => applyTrainerHint(current));
  };
  const handleTryIt = () => {
    if (state.mode === "walkthrough") onIntroduce?.(state.nodeId);
    setState((current) => applyTrainerTryIt(current));
  };
  const handleTryAgain = () =>
    setState((current) => applyTrainerRetry(current));
  const handleNextPosition = () =>
    setState((current) => {
      const next = nextPosition(tree, current.nodeId);
      return next ? openTrainerNode(tree, current, next.id, progress) : current;
    });
  const handleNextFamily = () =>
    setState((current) => {
      const family = familyForNode(
        tree,
        tree.nodes[current.nodeId] ?? node,
      );
      const next = nextFamily(tree, family?.id);
      return next
        ? openTrainerNode(tree, current, next.rootNode, progress)
        : current;
    });

  const activeButton = (
    label: string,
    Icon: typeof HintIcon | null,
    disabled: boolean,
    onClick: () => void,
  ) => (
    <Button
      key={label}
      variant="secondary"
      size="sm"
      stacked
      block
      icon={Icon ? <Icon className="h-5 w-5" /> : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </Button>
  );

  const actions = sideActive ? (
    <Button
      variant="secondary"
      size="md"
      block
      className="col-span-2 px-2!"
      onClick={() => setState((current) => ({ ...current, side: null }))}
    >
      Back to branch
    </Button>
  ) : state.mode === "walkthrough" ? (
      <>
        {activeButton("Back", ChevronLeftIcon, !canBack, handleBack)}
        <Button variant="primary" size="sm" stacked block onClick={handleTryIt}>
          Try it
        </Button>
      </>
    ) : state.mode === "recall" ? (
      <>
        {activeButton("Hint", HintIcon, !canHint, handleHint)}
        {activeButton("Back", ChevronLeftIcon, !canBack, handleBack)}
        {activeButton("Forward", ChevronRightIcon, !canForward, handleForward)}
      </>
    ) : state.mode === "miss" ? (
      <>
        {activeButton("Back", ChevronLeftIcon, !canBack, handleBack)}
        <Button variant="primary" size="sm" stacked block onClick={handleTryAgain}>
          Try again
        </Button>
      </>
    ) : (
      <>
        <Button
          variant="primary"
          size="md"
          block
          className="px-2!"
          onClick={handleNextPosition}
        >
          Next position
        </Button>
        <Button
          variant="secondary"
          size="md"
          block
          className="px-2!"
          onClick={handleNextFamily}
        >
          Next family
        </Button>
      </>
    );

  return (
    <div className="player-screen">
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>
      <PracticeShell
        back={{ label: "Openings", onClick: onExit }}
        title="London System"
        coach={coach}
        meter={{
          value: sequenceIndex + 1,
          max: total,
          label: `London progress, position ${sequenceIndex + 1} of ${total}`,
          count: `${sequenceIndex + 1} of ${total}`,
          trailing:
            state.mode === "walkthrough" && !browsing ? (
              <Toggle
                checked={state.explain}
                onChange={(next) =>
                  setState((current) => ({ ...current, explain: next }))
                }
                label="Explain"
              />
            ) : undefined,
        }}
        actionColumns={sideActive ? 2 : state.mode === "recall" ? 3 : 2}
        actions={actions}
      >
        <ChessBoard
          fen={displayFen}
          orientation="white"
          interactiveColor={interactiveColor}
          markers={guide.markers}
          arrows={guide.arrows}
          animatePosition
          onAttempt={handleAttempt}
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
        />
        {!sideActive &&
          state.mode === "leaf" &&
          (plan || branchLessons.length > 0 || branchFamilies.length > 0) && (
            <div className="mt-2 space-y-2 px-4 text-left">
              {plan && (
                <div data-middlegame-plan={plan.id}>
                  <Card padding="sm">
                    <div className="text-sm leading-snug text-ink-soft">
                      <p className="text-base font-semibold text-ink">
                        Middlegame plan: {plan.name}
                      </p>
                      <p className="mt-1">
                        <strong className="text-ink">Structure:</strong>{" "}
                        {plan.structure}
                      </p>
                      <p>
                        <strong className="text-ink">Piece targets:</strong>{" "}
                        {plan.pieceTargets}
                      </p>
                      <p>
                        <strong className="text-ink">Pawn breaks:</strong>{" "}
                        {plan.pawnBreaks}
                      </p>
                      <p>
                        <strong className="text-ink">Plans:</strong> {plan.plans}
                      </p>
                      <p>
                        <strong className="text-ink">Black counterplay:</strong>{" "}
                        {plan.blackCounterplay}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {plan.patternIds.map((patternId) => (
                          <Pill key={patternId} tone="neutral">
                            {patternById(content.patterns, patternId)?.name ??
                              patternId}
                          </Pill>
                        ))}
                      </div>
                    </div>
                  </Card>
                </div>
              )}
              {(branchLessons.length > 0 || branchFamilies.length > 0) && (
                <div data-side-options>
                  <Card padding="sm">
                    <p className="text-base font-semibold text-ink">
                      Another way players handle this
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {branchLessons.map((lesson) => (
                        <Button
                          key={lesson.id}
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setState((current) => ({
                              ...current,
                              side: {
                                kind: "lesson",
                                id: lesson.id,
                                done: false,
                                missed: null,
                              },
                            }))
                          }
                        >
                          {`${lesson.title ?? "Another way players handle this"}: ${lesson.alternativeMove}`}
                        </Button>
                      ))}
                      {branchFamilies.map((family) => (
                        <Button
                          key={family.id}
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setState((current) => ({
                              ...current,
                              side: {
                                kind: "family",
                                familyId: family.id,
                                nodeId: family.rootSideNode,
                                done: false,
                                missed: null,
                              },
                            }))
                          }
                        >
                          {family.name ?? "Jobava London side family"}
                        </Button>
                      ))}
                    </div>
                  </Card>
                </div>
              )}
            </div>
          )}
      </PracticeShell>
    </div>
  );
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; content: LondonContent }
  | { status: "error"; message: string };

/** Lazy London node trainer; scheduled/practice grading uses existing commitGrade. */
export function LondonTrainerScreen({
  nodeId,
  progress,
  scheduled = false,
  onIntroduce,
  onGrade,
  onContentLoaded,
  onExit,
}: LondonTrainerScreenProps) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setLoad({ status: "loading" });
    loadLondonContent()
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          setLoad({ status: "ready", content: result.content });
          onContentLoaded?.();
        } else {
          setLoad({ status: "error", message: result.message });
        }
      })
      .catch(() => {
        if (active) {
          setLoad({ status: "error", message: LONDON_OFFLINE_MESSAGE });
        }
      });
    return () => {
      active = false;
    };
  }, [retryNonce]);

  if (load.status === "ready") {
    return (
      <LondonTrainerView
        content={load.content}
        nodeId={nodeId}
        progress={progress}
        onIntroduce={(id) => onIntroduce?.(`london:${id}`)}
        onGrade={(id, passed) => {
          const target = londonGradeTarget(id, passed, scheduled);
          onGrade?.(target.lineId, target.passed, target.mode, target.advance);
        }}
        onExit={onExit}
      />
    );
  }

  return (
    <div className="space-y-3 pb-20">
      <ScreenHeader
        eyebrow="London System"
        title="London System"
        subtitle="One setup, one move per position."
        back={{ label: "Openings", onClick: onExit }}
      />
      {load.status === "loading" ? (
        <p role="status" className="text-sm text-ink-soft">
          Loading London…
        </p>
      ) : (
        <Alert
          tone="info"
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setRetryNonce((n) => n + 1)}
            >
              Retry
            </Button>
          }
        >
          {load.message}
        </Alert>
      )}
    </div>
  );
}
