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
  return {
    phase: "replay",
    missPly: drill.cursor,
    missSan: expectedSan(drill) ?? drill.moves[drill.cursor] ?? null,
    replayTo: drill.cursor,
    replayPly: 0,
    replayReturn: "retry",
    retryExpected: null,
  };
}

/** Advances the replay one ply; switches to retry/result at the target ply. */
export function advanceReplay(
  view: DrillSessionView,
  drill: DrillState,
): DrillSessionView {
  if (view.phase !== "replay") return view;
  const replayPly = view.replayPly + 1;
  if (replayPly >= view.replayTo) {
    return view.replayReturn === "retry"
      ? {
          ...view,
          replayPly: view.replayTo,
          phase: "retry",
          retryExpected: expectedMove(drill),
        }
      : { ...view, replayPly: view.replayTo, phase: "result" };
  }
  return { ...view, replayPly };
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
