import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { lineAlternativeCopy } from "../copy/lineAlternatives";
import { reviewCopy } from "../copy/review";
import { ChessBoard, type AttemptOutcome } from "../components/ChessBoard";
import {
  loadBoardThreat,
  useExplainPref,
  useLazyFeature,
} from "../components/explainFeatures";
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
import { BRANCH_ROUTE } from "../lib/branchDrill";
import { BranchDrillView } from "./BranchDrillScreen";
import {
  LONDON_SPEC,
  cardIdFor,
  colorName,
  learnerToMove,
  opponentPlayed,
  type OpeningSpec,
} from "../lib/openingSpec";
import {
  LONDON_OFFLINE_MESSAGE,
  loadLondonContent,
  type LondonContent,
  type LondonNode,
  type LondonTree,
} from "../lib/londonContent";
import {
  alternateChild,
  correctMove,
  familyForNode,
  fenAfterMove,
  isEngineSays,
  judgeMove,
  judgeMoveAt,
  middlegamePlanForNode,
  missMessage,
  nextFamily,
  nextPosition,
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

type BoardLastMove = { from: string; to: string; san?: string };

/** Geometry of the last move when replaying `moves` reaches `fen`. */
function lastMoveReaching(fen: string, moves: string[]): BoardLastMove | null {
  const count = moves.length;
  if (count === 0) return null;
  try {
    const target = fen.split(" ").slice(0, 4).join(" ");
    const chess = new Chess();
    for (let index = 0; index < count; index += 1) {
      const move = chess.move(moves[index]);
      if (chess.fen().split(" ").slice(0, 4).join(" ") === target) {
        return { from: move.from, to: move.to, san: move.san };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function londonGradeTarget(
  id: string,
  passed: boolean,
  scheduled = false,
  spec: OpeningSpec = LONDON_SPEC,
): { lineId: string; passed: boolean; mode: ReviewMode; advance: boolean } {
  const side = id.startsWith("side:");
  return {
    lineId: cardIdFor(spec, id),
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
  /** Another move the Lichess lines make here; the position ends on it. */
  altPlayed?: string | null;
}

export interface LondonTrainerScreenProps {
  /** Which opening and side to train. Defaults to London (White). */
  spec?: OpeningSpec;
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
  review?: ReviewProgress;
  onReviewNext?: () => void;
  onReviewRetry?: () => void;
  onExit: () => void;
}

export interface LondonTrainerViewProps {
  content: LondonContent;
  /** Which opening and side this trainer is for. Defaults to London (White). */
  spec?: OpeningSpec;
  nodeId?: string;
  progress?: ProgressData;
  initialState?: TrainerState;
  onIntroduce?: (nodeId: string) => void;
  onGrade?: (nodeId: string, passed: boolean, detail?: GradeDetail) => void;
  /** Set while a scheduled review is running; changes how the end of a branch reads. */
  review?: ReviewProgress;
  onReviewNext?: () => void;
  onReviewRetry?: () => void;
  onExit: () => void;
}

/** Where a scheduled review stands: due positions left, and how the rest went. */
export interface ReviewProgress {
  remaining: number;
  passed: number;
  failed: number;
}

/** What a failed position tells the activity record: the wrong move, or that a hint was used. */
export interface GradeDetail {
  wrong?: string;
  hinted?: boolean;
}

function nodeKnown(
  nodeId: string,
  progress?: ProgressData,
  spec: OpeningSpec = LONDON_SPEC,
): boolean {
  if (!progress) return false;
  const cardId = cardIdFor(spec, nodeId);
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
  spec: OpeningSpec = LONDON_SPEC,
): TrainerState {
  const start = startNodeId(tree, nodeId);
  return {
    nodeId: start,
    mode: nodeKnown(start, progress, spec) ? "recall" : "walkthrough",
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
  spec: OpeningSpec = LONDON_SPEC,
): TrainerState {
  if (!tree.nodes[nodeId]) return state;
  const seen = state.visited.includes(nodeId) || nodeKnown(nodeId, progress, spec);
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
  spec: OpeningSpec = LONDON_SPEC,
): TrainerState {
  const node = tree.nodes[state.nodeId];
  if (!node) return state;
  const reply = node.replies[0];
  if (reply) return openTrainerNode(tree, state, reply.child, progress, spec);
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

export interface TrainerAttemptResult {
  outcome: AttemptOutcome;
  next: TrainerState;
  /** A correct move out of walkthrough records the node as introduced. */
  introduce: boolean;
  /** Passed flag for the first graded attempt on this node; null when ungraded. */
  grade: boolean | null;
}

/**
 * Main-line board attempt in walkthrough or recall. Both modes accept moves;
 * browsing and other modes ignore them. A wrong legal move is a miss; an
 * illegal move leaves the state untouched.
 */
export function applyTrainerAttempt(
  tree: LondonTree,
  state: TrainerState,
  from: string,
  to: string,
  progress?: ProgressData,
  spec: OpeningSpec = LONDON_SPEC,
): TrainerAttemptResult {
  if (
    (state.mode !== "recall" && state.mode !== "walkthrough" && state.mode !== "miss") ||
    state.browsePly !== null
  ) {
    return { outcome: "ignored", next: state, introduce: false, grade: null };
  }
  const node = tree.nodes[state.nodeId];
  if (!node) {
    return { outcome: "ignored", next: state, introduce: false, grade: null };
  }
  const result = judgeMove(node, from, to);
  if (result.outcome === "correct" && result.alternative && result.san) {
    // Another Lichess line move: continue into its own subtree when the lines carry on.
    const child = alternateChild(tree, node, result.san);
    if (child) {
      return {
        outcome: "correct",
        next: openTrainerNode(tree, { ...state, graded: true }, child.id, progress, spec),
        introduce: state.mode === "walkthrough",
        grade: !state.failed,
      };
    }
    return {
      outcome: "correct",
      next: {
        ...state,
        mode: "leaf",
        hintShown: false,
        hintUsed: false,
        browsePly: null,
        missPlayed: null,
        finalFen: fenAfterMove(node.fen, result.san),
        graded: true,
        altPlayed: result.san,
      },
      introduce: state.mode === "walkthrough",
      grade: !state.failed,
    };
  }
  if (result.outcome === "correct") {
    return {
      outcome: "correct",
      next: applyTrainerCorrect(tree, { ...state, graded: true }, progress, spec),
      introduce: state.mode === "walkthrough",
      grade: !state.failed,
    };
  }
  if (result.outcome === "wrong") {
    return {
      outcome: "wrong",
      next: applyTrainerMiss(state, result.san ?? "not the best"),
      introduce: false,
      grade: false,
    };
  }
  return { outcome: "ignored", next: state, introduce: false, grade: null };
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

/** Geometry of another line move played from this node's position. */
function altMove(node: LondonNode, san: string) {
  try {
    const move = new Chess(node.fen).move(san);
    return { san: move.san, from: move.from, to: move.to };
  } catch {
    return correctMove(node);
  }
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
  spec = LONDON_SPEC,
  nodeId,
  progress,
  initialState,
  onIntroduce,
  onGrade,
  review,
  onReviewNext,
  onReviewRetry,
  onExit,
}: LondonTrainerViewProps) {
  const { tree } = content;
  const [state, setState] = useState<TrainerState>(() =>
    initialState ?? initialTrainerState(tree, nodeId, progress, spec),
  );
  const explainOpening = useExplainPref("explainOpeningLessons");
  const boardThreat = useLazyFeature(loadBoardThreat, explainOpening);
  const gradedRef = useRef(state.graded);
  const gradedNodeRef = useRef(state.nodeId);
  const introducedNodeRef = useRef<string | null>(null);
  if (gradedNodeRef.current !== state.nodeId) {
    gradedNodeRef.current = state.nodeId;
    gradedRef.current = state.graded;
  }
  const gradeOnce = (passed: boolean, detail?: GradeDetail) => {
    if (gradedRef.current) return;
    gradedRef.current = true;
    if (detail) onGrade?.(state.nodeId, passed, detail);
    else onGrade?.(state.nodeId, passed);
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
  const move = correctMove(node);
  const engineLabel = node.engine.label ?? null;
  const badge = node.engine.exception ? (
    <Pill tone="danger">Exception</Pill>
  ) : node.engine.londonChoice ? (
    <Pill tone="warning">{spec.choiceBadge}</Pill>
  ) : isEngineSays(node) ? (
    <Pill tone="accent" uppercase>
      Computer says
    </Pill>
  ) : undefined;

  // `lastBlackMove` is the stored name of the opponent's last move (London data format).
  const liveHeading = node.lastBlackMove
    ? opponentPlayed(spec, node.lastBlackMove)
    : learnerToMove(spec);

  const displayFen = sideActive
    ? (sideLesson?.sharedPosition ?? sideNode?.fen ?? node.fen)
    : browsing
      ? fenAfterMoves(node.path, state.browsePly ?? 0)
      : state.mode === "leaf"
        ? (state.finalFen ?? fenAfterMove(node.fen, node.correct))
        : node.fen;

  const browseText = browsing ? browseTextFor(node, state.browsePly ?? 0) : null;

  let threatLastMove: BoardLastMove | null = null;
  if (sideActive) {
    threatLastMove = lastMoveReaching(
      displayFen,
      sideLesson?.moves ?? sideNode?.path ?? [],
    );
  } else if (state.mode === "leaf") {
    const leafMove = state.altPlayed ? altMove(node, state.altPlayed) : correctMove(node);
    threatLastMove = {
      from: leafMove.from,
      to: leafMove.to,
      san: leafMove.san,
    };
  } else if (browsing) {
    threatLastMove = lastMoveReaching(
      displayFen,
      node.path.slice(0, state.browsePly ?? 0),
    );
  } else {
    threatLastMove = lastMoveReaching(displayFen, node.path);
  }
  const sideAnswered = sideActive && Boolean(side?.done);
  const showThreat = sideActive
    ? sideAnswered
    : state.mode === "recall" || state.mode === "miss"
      ? false
      : state.mode === "leaf"
        ? true
        : browsing
          ? true
          : state.explain || Boolean(node.engine.exception);

  const showCorrect =
    !sideActive &&
    !browsing &&
    (state.mode === "walkthrough" ||
      state.mode === "miss" ||
      (state.mode === "recall" && state.hintShown));
  const guide = showCorrect ? correctMarkers(node) : { markers: [], arrows: [] };
  const interactiveColor =
    !browsing &&
    (sideActive ||
      state.mode === "recall" ||
      state.mode === "walkthrough" ||
      state.mode === "miss")
      ? spec.side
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

  const sideEngineLabel =
    (sideLesson && typeof sideLesson.engine?.label === "string"
      ? sideLesson.engine.label
      : null) ??
    (sideNode && typeof sideNode.engine?.label === "string"
      ? sideNode.engine.label
      : null);

  const sideOptions =
    state.mode === "leaf" &&
    !sideActive &&
    (branchLessons.length > 0 || branchFamilies.length > 0) ? (
      <div data-side-options className="space-y-2">
        {branchLessons.map((lesson) => (
          <Button
            key={lesson.id}
            variant="secondary"
            size="sm"
            block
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
            block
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
    ) : undefined;

  let coach: CoachBubbleProps;
  let bodyText: string;
  if (sideActive) {
    const sideDone = Boolean(side?.done);
    const sideBadge = sideEngineLabel?.includes("[CONFIRM]") ? (
      <Pill tone="danger">Exception</Pill>
    ) : undefined;
    const sideHeading = sideLesson
      ? "Another way players handle this"
      : (sideFamily?.name ?? "Jobava London side family");
    if (sideDone) {
      const why = (sideLesson ? sideLesson.why : sideNode?.why) ?? "";
      const tail = sideLesson
        ? (sideLesson.tailAfterAlternative ?? []).join(" ")
        : "";
      const tailText =
        sideLesson && tail
          ? `After ${sideLesson.alternativeMove}: ${tail}`
          : "";
      const combined = [why.trim(), tailText].filter(Boolean).join(" ");
      bodyText = tailText && combined.length <= 110 ? combined : why;
      coach = {
        heading: sideHeading,
        tone: "success",
        badge: sideBadge,
        children: bodyText,
      };
    } else {
      bodyText = sideLesson
        ? `Play the alternative move ${sideLesson.alternativeMove} from the shared position.`
        : (sideNode?.prompt ?? "Play the side-family move.");
      coach = {
        heading: sideHeading,
        tone: "muted",
        badge: sideBadge,
        children: bodyText,
      };
    }
  } else if (browsing && state.mode !== "leaf") {
    bodyText = browseText ?? "";
    coach = {
      heading: liveHeading,
      side: spec.side,
      tone: "muted",
      children: browseText,
    };
  } else if (state.mode === "walkthrough") {
    bodyText = state.explain || node.engine.exception ? node.why : node.prompt;
    coach = {
      heading: liveHeading,
      side: spec.side,
      tone: engineLabel ? "warning" : "muted",
      badge,
      children: bodyText,
    };
  } else if (state.mode === "miss") {
    bodyText = missMessage(node, state.missPlayed);
    coach = {
      heading: `Miss — ${state.missPlayed ?? "not the best"}`,
      side: spec.side,
      tone: "warning",
      badge,
      children: bodyText,
    };
  } else if (state.mode === "leaf") {
    const planFields = plan
      ? [
          plan.structure,
          plan.pieceTargets,
          plan.pawnBreaks,
          plan.plans,
          plan.blackCounterplay,
        ]
          .map((field) => field.trim())
          .filter(Boolean)
          .join(" ")
      : "";
    bodyText = state.altPlayed
      ? lineAlternativeCopy.endText(state.altPlayed)
      : plan
        ? `Middlegame plan: ${plan.name}.${planFields ? ` ${planFields}` : ""}`
        : "Line complete. Next position is ready.";
    if (review && !state.altPlayed) {
      const reviewLine =
        review.remaining === 0
          ? reviewCopy.doneLine(review.passed, review.failed)
          : reviewCopy.leftLine(review.remaining);
      bodyText = plan ? `${reviewLine} ${bodyText}` : reviewLine;
    }
    coach = {
      heading: state.altPlayed
        ? lineAlternativeCopy.heading
        : review && review.remaining === 0
          ? reviewCopy.doneHeading
          : "Branch complete",
      tone: "success",
      badge,
      children: plan ? (
        <span data-middlegame-plan={plan.id}>{bodyText}</span>
      ) : (
        bodyText
      ),
      action: sideOptions,
    };
  } else if (state.hintShown) {
    bodyText = `Play ${move.san} (${move.from} → ${move.to})`;
    coach = {
      heading: liveHeading,
      side: spec.side,
      tone: "warning",
      badge,
      children: bodyText,
    };
  } else {
    bodyText = node.prompt;
    coach = {
      heading: liveHeading,
      side: spec.side,
      tone: "muted",
      badge,
      children: bodyText,
    };
  }
  const attachOverlay = boardThreat?.attachThreatOverlayFor;
  const ThreatCaption = boardThreat?.ThreatCaption;
  const threatCaption =
    ThreatCaption && explainOpening && showThreat && threatLastMove ? (
      <ThreatCaption
        fen={displayFen}
        lastMove={threatLastMove}
        enabled={explainOpening}
        visible={showThreat}
        className="min-w-0 max-w-full"
      />
    ) : null;
  const coachAction = threatCaption
    ? coach.action
      ? (
          <>
            {threatCaption}
            {coach.action}
          </>
        )
      : threatCaption
    : coach.action;
  coach = { ...coach, tall: true, action: coachAction };

  let announcement: string;
  if (sideActive) {
    announcement = `Side drill. ${bodyText}`;
  } else if (browsing && browseText) {
    announcement = browseText;
  } else if (state.mode === "leaf") {
    announcement = `Branch complete. ${bodyText}`;
  } else if (state.mode === "miss") {
    announcement = `Miss. ${bodyText}`;
  } else if (state.mode === "walkthrough") {
    announcement = `${liveHeading}. ${bodyText}`;
  } else if (state.hintShown) {
    announcement = `${liveHeading}. Hint. ${bodyText}`;
  } else {
    announcement = `${liveHeading}. ${bodyText}`;
  }

  const me = colorName(spec.side);
  const boardLabel = `${sideActive ? "Side lesson board" : `Chessboard for ${node.id}`}. ${displayFen.split(" ")[1] === "b" ? "Black" : "White"} to move.`;
  const activeEngineLabel = sideActive ? sideEngineLabel : engineLabel;
  const enginePart = activeEngineLabel
    ? ` Best: ${activeEngineLabel}.`
    : "";
  const boardDescription = sideActive
    ? `${spec.title} side lesson. Play ${me}. Accepted only inside this side drill.${enginePart}`
    : `${spec.title} trainer.${interactiveColor ? " Interactive." : ""} You play ${me}. ${
        browsing && browseText
          ? browseText
          : state.mode === "walkthrough"
            ? `Best move ${move.san} from ${move.from} to ${move.to}.`
            : state.mode === "miss"
              ? `Miss. Best move ${move.san} from ${move.from} to ${move.to}.`
              : state.mode === "leaf"
                ? "Branch complete."
                : state.hintShown
                  ? `Hint. Play ${move.san} from ${move.from} to ${move.to}.`
                  : `Find the best move for ${me}.`
      }${enginePart}`;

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
    const attempt = applyTrainerAttempt(tree, state, from, to, progress, spec);
    if (attempt.outcome === "ignored") return "ignored";
    if (attempt.introduce && introducedNodeRef.current !== state.nodeId) {
      introducedNodeRef.current = state.nodeId;
      onIntroduce?.(state.nodeId);
    }
    if (attempt.grade !== null) {
      gradeOnce(
        attempt.grade,
        attempt.grade ? undefined : { wrong: attempt.next.missPlayed ?? undefined },
      );
    }
    setState(() => attempt.next);
    return attempt.outcome;
  };

  const handleBack = () =>
    setState((current) => applyTrainerBack(current, tree));
  const handleForward = () =>
    setState((current) => applyTrainerForward(current, tree));
  const handleHint = () => {
    if (!canHint) return;
    gradeOnce(false, { hinted: true });
    setState((current) => applyTrainerHint(current));
  };
  const handleNextPosition = () =>
    setState((current) => {
      const next = nextPosition(tree, current.nodeId);
      return next ? openTrainerNode(tree, current, next.id, progress, spec) : current;
    });
  const handleNextFamily = () =>
    setState((current) => {
      const family = familyForNode(
        tree,
        tree.nodes[current.nodeId] ?? node,
      );
      const next = nextFamily(tree, family?.id);
      return next
        ? openTrainerNode(tree, current, next.rootNode, progress, spec)
        : current;
    });

  const threat = {
    fen: displayFen,
    lastMove: threatLastMove,
    enabled: explainOpening,
    visible: showThreat,
  };

  const boardProps = {
    fen: displayFen,
    orientation: spec.side,
    interactiveColor,
    markers: guide.markers,
    arrows: guide.arrows,
    animatePosition: true,
    onAttempt: handleAttempt,
    ariaLabel: boardLabel,
    ariaDescription: boardDescription,
  };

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
        {activeButton("Forward", ChevronRightIcon, !canForward, handleForward)}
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
        {activeButton("Forward", ChevronRightIcon, !canForward, handleForward)}
      </>
    ) : review ? (
      <>
        {review.remaining === 0 && review.failed > 0 ? (
          <Button variant="primary" size="md" block className="px-2!" onClick={onReviewRetry}>
            {reviewCopy.retry}
          </Button>
        ) : (
          <Button variant="primary" size="md" block className="px-2!" onClick={onReviewNext}>
            {review.remaining > 0 ? reviewCopy.nextDue : reviewCopy.backToToday}
          </Button>
        )}
        {review.remaining === 0 && review.failed > 0 ? (
          <Button variant="secondary" size="md" block className="px-2!" onClick={onReviewNext}>
            {reviewCopy.backToToday}
          </Button>
        ) : (
          <Button variant="secondary" size="md" block className="px-2!" onClick={handleNextPosition}>
            Next position
          </Button>
        )}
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
        title={spec.id === "london" ? "London System" : spec.title}
        coach={coach}
        meter={{
          value: sequenceIndex + 1,
          max: total,
          label: `${spec.title} progress, position ${sequenceIndex + 1} of ${total}`,
          count: `${sequenceIndex + 1} of ${total}`,
          trailing:
            state.mode === "walkthrough" && !browsing ? (
              <Toggle
                inline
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
          {...boardProps}
          overlayExtension={
            explainOpening && attachOverlay
              ? (board) => {
                  const controller = attachOverlay(board, () => threat);
                  return () => controller.destroy();
                }
              : undefined
          }
        />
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
  spec = LONDON_SPEC,
  nodeId,
  progress,
  scheduled = false,
  onIntroduce,
  onGrade,
  onContentLoaded,
  review,
  onReviewNext,
  onReviewRetry,
  onExit,
}: LondonTrainerScreenProps) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setLoad({ status: "loading" });
    loadLondonContent(undefined, spec)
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
  }, [retryNonce, spec.id]);

  if (load.status === "ready") {
    const grade = (id: string, passed: boolean, detail?: GradeDetail) => {
      const target = londonGradeTarget(id, passed, scheduled, spec);
      onGrade?.(target.lineId, target.passed, target.mode, target.advance);
      if (!id.startsWith("side:")) {
        // Lazy so the activity code stays out of the main bundle; recording never affects the board.
        void import("../lib/activity/recorder")
          .then((module) =>
            module.recordPositionAttempt(target.lineId, {
              outcome: passed ? "pass" : detail?.hinted ? "hint" : "miss",
              ...(detail?.wrong ? { wrong: detail.wrong } : {}),
              mode: target.mode,
            }),
          )
          .catch(() => undefined);
      }
    };
    if (nodeId === BRANCH_ROUTE || nodeId?.startsWith(`${BRANCH_ROUTE}:`)) {
      return (
        <BranchDrillView
          content={load.content}
          spec={spec}
          progress={progress}
          scenarioId={nodeId.slice(BRANCH_ROUTE.length + 1) || undefined}
          onIntroduce={(id) => onIntroduce?.(cardIdFor(spec, id))}
          onGrade={grade}
          onExit={onExit}
        />
      );
    }
    return (
      <LondonTrainerView
        content={load.content}
        spec={spec}
        nodeId={nodeId}
        progress={progress}
        onIntroduce={(id) => onIntroduce?.(cardIdFor(spec, id))}
        onGrade={grade}
        review={review}
        onReviewNext={onReviewNext}
        onReviewRetry={onReviewRetry}
        onExit={onExit}
      />
    );
  }

  return (
    <div className="space-y-3 pb-20">
      <ScreenHeader
        eyebrow={spec.id === "london" ? "London System" : spec.title}
        title={spec.id === "london" ? "London System" : spec.title}
        subtitle="One setup, one move per position."
        back={{ label: "Openings", onClick: onExit }}
      />
      {load.status === "loading" ? (
        <p role="status" className="text-sm text-ink-soft">
          Loading {spec.title}…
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
