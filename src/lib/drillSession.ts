import {
  autoAdvance,
  expectedMove,
  expectedSan,
  type DrillState,
  type ExpectedMove,
} from "./drill";
import type { OpeningLine } from "./types";

export const MISS_REPLAY_MS = 600;

export type DrillPhase = "drilling" | "replay" | "retry" | "result";

export interface DrillSessionView {
  phase: DrillPhase;
  /** Plies shown on the board during replay (0..replayTo). */
  replayPly: number;
  /** Target ply: missPly for miss replay, line length for walkthrough. */
  replayTo: number;
  replayReturn: "retry" | "result";
  /** 0-based ply of the missed user move. */
  missPly: number | null;
  missSan: string | null;
  /** Expected move while retrying the missed move. */
  retryExpected: ExpectedMove | null;
}

export function startDrill(): DrillSessionView {
  return {
    phase: "drilling",
    replayPly: 0,
    replayTo: 0,
    replayReturn: "retry",
    missPly: null,
    missSan: null,
    retryExpected: null,
  };
}

/** Called after a legal wrong move was recorded as a miss. */
export function onWrongMove(
  _view: DrillSessionView,
  drill: DrillState,
): DrillSessionView {
  const missPly = drill.cursor;
  const missSan = expectedSan(drill) ?? drill.moves[drill.cursor] ?? null;
  // A miss on the very first ply has nothing to replay: retry immediately.
  if (missPly === 0) {
    return {
      phase: "retry",
      replayPly: 0,
      replayTo: 0,
      replayReturn: "retry",
      missPly,
      missSan,
      retryExpected: expectedMove(drill),
    };
  }
  return {
    phase: "replay",
    missPly,
    missSan,
    replayTo: missPly,
    replayPly: 0,
    replayReturn: "retry",
    retryExpected: null,
  };
}

/**
 * Advances the replay one ply up to and including `replayTo`; the target ply
 * stays visible for a full tick before switching to retry/result on the next
 * tick, so a walkthrough paints the line's final position.
 */
export function advanceReplay(
  view: DrillSessionView,
  drill: DrillState,
): DrillSessionView {
  if (view.phase !== "replay") return view;
  if (view.replayPly < view.replayTo) {
    return { ...view, replayPly: view.replayPly + 1 };
  }
  return view.replayReturn === "retry"
    ? {
        ...view,
        phase: "retry",
        retryExpected: expectedMove(drill),
      }
    : { ...view, phase: "result" };
}

/** Full-line replay that returns to the failed result panel. */
export function startWalkthrough(
  _view: DrillSessionView,
  line: Pick<OpeningLine, "moves">,
  _failedResult?: unknown,
): DrillSessionView {
  return {
    phase: "replay",
    replayPly: 0,
    replayTo: line.moves.length,
    replayReturn: "result",
    missPly: null,
    missSan: null,
    retryExpected: null,
  };
}

/** Resets the drill (mistakes/cursor) and view for "Drill this line again". */
export function startRetry(drill: DrillState): {
  drill: DrillState;
  view: DrillSessionView;
} {
  const reset: DrillState = {
    ...drill,
    cursor: 0,
    complete: drill.moves.length === 0,
    mistakes: 0,
    lastOpponentMove: null,
  };
  return { drill: autoAdvance(reset), view: startDrill() };
}

/**
 * Board FEN index (moves applied) for each phase: replay follows replayPly up
 * to the target, retry sits before the missed move, and a walkthrough result
 * holds the full line's final position.
 */
export function replayFenIndex(
  view: DrillSessionView,
  drill: DrillState,
): number {
  if (view.phase === "replay") {
    return Math.max(0, Math.min(view.replayPly, view.replayTo));
  }
  if (view.phase === "retry") return view.missPly ?? drill.cursor;
  if (view.phase === "result" && view.replayReturn === "result") {
    return view.replayTo;
  }
  return drill.cursor;
}

export interface DrillResultSummary {
  passed: boolean;
  mistakes: number;
  missPly: number | null;
}

/** Result summary for a completed line; a miss keeps its first miss ply. */
export function drillResultSummary(
  drill: DrillState,
  missPly: number | null,
): DrillResultSummary {
  return {
    passed: drill.complete && drill.mistakes === 0,
    mistakes: drill.mistakes,
    missPly: drill.mistakes > 0 ? missPly : null,
  };
}

export function drillMissTitle(missPly: number | null): string {
  return missPly !== null ? `Missed on move ${missPly + 1}` : "Completed with a miss";
}

/** Grading gate: only the first completed attempt of a drill is graded. */
export function shouldGradeDrillResult(
  graded: boolean,
  result: DrillResultSummary | null,
): boolean {
  return Boolean(result) && !graded;
}
