import { useEffect, useState } from "react";
import { ChessBoard, type AttemptOutcome } from "../components/ChessBoard";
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
  missMessage,
  missNote,
  nextFamily,
  nextPosition,
  patternNameForNode,
  teachingSequence,
} from "../lib/londonTree";
import { formatMoveLabel } from "../lib/moveText";
import type { ProgressData, ReviewMode } from "../lib/types";

export type TrainerMode = "walkthrough" | "recall" | "miss" | "leaf";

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
  if (nodeId && tree.nodes[nodeId]) return nodeId;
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
  const node = tree.nodes[state.nodeId] ?? tree.nodes[tree.root];
  const browsing = state.browsePly !== null;
  const patternName = patternNameForNode(content, node);
  const move = correctMove(node);
  const engineSays = isEngineSays(node);
  const badge = engineSays ? (
    <Pill tone="accent" uppercase>
      Engine says
    </Pill>
  ) : undefined;

  const liveHeading = node.lastBlackMove
    ? `Black played ${node.lastBlackMove}`
    : "White to move";

  const displayFen = browsing
    ? fenAfterMoves(node.path, state.browsePly ?? 0)
    : state.mode === "leaf"
      ? (state.finalFen ?? fenAfterMove(node.fen, node.correct))
      : node.fen;

  const browseText = browsing ? browseTextFor(node, state.browsePly ?? 0) : null;

  const showCorrect =
    !browsing &&
    (state.mode === "walkthrough" ||
      state.mode === "miss" ||
      (state.mode === "recall" && state.hintShown));
  const guide = showCorrect ? correctMarkers(node) : { markers: [], arrows: [] };
  const interactiveColor =
    !browsing && state.mode === "recall" ? ("white" as const) : undefined;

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
  if (browsing && state.mode !== "leaf") {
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
      tone: "muted",
      badge,
      children: node.prompt,
      note: {
        text: `${state.explain ? `${node.why} ` : ""}Pattern: ${patternName}. Play ${move.san} (${move.from} → ${move.to}).`,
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
  if (browsing && browseText) {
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

  const boardLabel = `Chessboard for ${node.id}. ${displayFen.split(" ")[1] === "b" ? "Black" : "White"} to move.`;
  const boardDescription = `London trainer. You play White. ${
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
    if (state.mode !== "recall" || state.browsePly !== null) return "ignored";
    const result = judgeMove(node, from, to);
    if (result.outcome === "correct") {
      if (!state.graded) onGrade?.(state.nodeId, !state.failed);
      setState((current) =>
        applyTrainerCorrect(tree, { ...current, graded: true }, progress),
      );
      return "correct";
    }
    if (result.outcome === "wrong") {
      if (!state.graded) onGrade?.(state.nodeId, false);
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
    if (!state.graded) onGrade?.(state.nodeId, false);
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

  const actions =
    state.mode === "walkthrough" ? (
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
        actionColumns={state.mode === "recall" ? 3 : 2}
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
  scheduled = true,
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
        onGrade={(id, passed) =>
          onGrade?.(
            `london:${id}`,
            passed,
            scheduled ? "session" : "practice",
            true,
          )
        }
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
