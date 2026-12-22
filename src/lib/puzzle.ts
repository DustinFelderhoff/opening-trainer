import { Chess, type Square } from "chess.js";
import type { PuzzleRecord } from "./codec";
import type { Color } from "./types";

export interface PuzzleHint {
  from: string;
  to: string;
  promotion?: string;
  san: string;
}

export interface PuzzlePlayerState {
  fen: string;
  nextMoveIndex: number;
  wrongMoves: number;
  failed: boolean;
  revealed: boolean;
  solved: boolean;
  hint: PuzzleHint | null;
  message: string;
}

export interface PuzzleAttemptResult {
  outcome: "correct" | "solved" | "wrong" | "illegal" | "ignored";
  state: PuzzlePlayerState;
  /** True on the first wrong move/reveal that must log attempted-failed. */
  failedNow: boolean;
  message: string;
}

export interface PuzzleFailurePayload {
  solved: false;
  firstTrySolved: false;
  attempts: number;
  revealed: boolean;
}

export interface PuzzleAttemptPayload {
  solved: boolean;
  firstTrySolved: boolean;
  attempts: number;
  gradeCard?: boolean;
}

export interface PuzzleAttemptReward {
  xpGained: number;
  unlockedBadgeIds: string[];
  potdBonus?: boolean;
}

export function getPuzzleExpectedHint(
  puzzle: PuzzleRecord,
  state: PuzzlePlayerState,
): PuzzleHint | null {
  return expectedHint(puzzle, state.fen, state.nextMoveIndex);
}

interface ParsedUci {
  from: Square;
  to: Square;
  promotion?: "q" | "r" | "b" | "n";
}

export function parseUci(uci: string): ParsedUci | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    ...(uci.length > 4 ? { promotion: uci[4] as "q" | "r" | "b" | "n" } : {}),
  };
}

export function puzzleSolverColor(fen: string): Color {
  return fen.split(" ")[1] === "b" ? "black" : "white";
}

export function createPuzzleState(puzzle: PuzzleRecord): PuzzlePlayerState {
  return {
    fen: puzzle.fen,
    nextMoveIndex: 0,
    wrongMoves: 0,
    failed: false,
    revealed: false,
    solved: false,
    hint: null,
    message: "Find the best move.",
  };
}

function expectedHint(puzzle: PuzzleRecord, fen: string, moveIndex: number): PuzzleHint | null {
  const uci = puzzle.moves[moveIndex];
  if (!uci) return null;
  const parsed = parseUci(uci);
  if (!parsed) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: parsed.from,
      to: parsed.to,
      ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
    });
    return {
      from: move.from,
      to: move.to,
      ...(move.promotion ? { promotion: move.promotion } : {}),
      san: move.san,
    };
  } catch {
    return null;
  }
}

export function puzzleAttemptCount(
  state: PuzzlePlayerState,
  reveal = false,
): number {
  return 1 + state.wrongMoves + (reveal && state.wrongMoves === 0 ? 1 : 0);
}

/**
 * Validates one user move against the current expected solver move. Illegal
 * moves are ignored with no state change and no failure; the first legal wrong
 * move marks the puzzle failed (`failedNow`) immediately.
 */
export function attemptPuzzleMove(
  puzzle: PuzzleRecord,
  state: PuzzlePlayerState,
  from: string,
  to: string,
  options: { firstMoveOnly?: boolean } = {},
): PuzzleAttemptResult {
  if (state.solved || state.revealed) {
    return { outcome: "ignored", state, failedNow: false, message: state.message };
  }
  const expectedUci = puzzle.moves[state.nextMoveIndex];
  if (!expectedUci) {
    return { outcome: "ignored", state, failedNow: false, message: state.message };
  }
  const chess = new Chess(state.fen);
  const piece = chess.get(from as Square);
  let promotion: "q" | "r" | "b" | "n" | undefined;
  if (
    piece?.type === "p" &&
    ((piece.color === "w" && to.endsWith("8")) ||
      (piece.color === "b" && to.endsWith("1")))
  ) {
    const expectedParsed = parseUci(expectedUci);
    promotion =
      expectedParsed &&
      expectedParsed.from === from &&
      expectedParsed.to === to &&
      expectedParsed.promotion
        ? expectedParsed.promotion
        : "q";
  }
  let played;
  try {
    played = chess.move({
      from: from as Square,
      to: to as Square,
      ...(promotion ? { promotion } : {}),
    });
  } catch {
    return {
      outcome: "illegal",
      state,
      failedNow: false,
      message: "That move isn't legal — try again.",
    };
  }
  const playedUci = `${played.from}${played.to}${played.promotion ?? ""}`;
  const playedIsMate = chess.isCheckmate();

  const expectedChess = new Chess(state.fen);
  const expectedParsed = parseUci(expectedUci);
  let expectedIsMate = false;
  if (expectedParsed) {
    try {
      expectedChess.move({
        from: expectedParsed.from,
        to: expectedParsed.to,
        ...(expectedParsed.promotion
          ? { promotion: expectedParsed.promotion }
          : {}),
      });
      expectedIsMate = expectedChess.isCheckmate();
    } catch {
      expectedIsMate = false;
    }
  }
  const accepted =
    playedUci === expectedUci || (expectedIsMate && playedIsMate);
  if (!accepted) {
    const hint = expectedHint(puzzle, state.fen, state.nextMoveIndex);
    const failedNow = !state.failed;
    const message = "Not the best move — try again.";
    return {
      outcome: "wrong",
      state: {
        ...state,
        wrongMoves: state.wrongMoves + 1,
        failed: true,
        hint,
        message,
      },
      failedNow,
      message,
    };
  }

  if (options.firstMoveOnly) {
    // PZ-1: the first solution move solves the puzzle; play out the rest of the
    // solution line (opponent reply and continuation) so the board shows it.
    for (let i = state.nextMoveIndex + 1; i < puzzle.moves.length; i += 1) {
      const parsed = parseUci(puzzle.moves[i]);
      if (!parsed) break;
      try {
        chess.move({
          from: parsed.from,
          to: parsed.to,
          ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
        });
      } catch {
        break;
      }
    }
    return {
      outcome: "solved",
      state: {
        ...state,
        fen: chess.fen(),
        nextMoveIndex: puzzle.moves.length,
        solved: true,
        hint: null,
        message: "Correct!",
      },
      failedNow: false,
      message: "Correct!",
    };
  }

  // Auto-play the opponent reply (moves[1], moves[3], ...) after each solver move.
  let nextIndex = state.nextMoveIndex + 1;
  if (nextIndex < puzzle.moves.length) {
    const reply = parseUci(puzzle.moves[nextIndex]);
    if (reply) {
      try {
        chess.move({
          from: reply.from,
          to: reply.to,
          ...(reply.promotion ? { promotion: reply.promotion } : {}),
        });
        nextIndex += 1;
      } catch {
        // A malformed reply should not crash the puzzle; keep current position.
      }
    }
  }
  const solved = nextIndex >= puzzle.moves.length;
  const message = solved ? "Solved!" : "Correct — keep going.";
  return {
    outcome: solved ? "solved" : "correct",
    state: {
      ...state,
      fen: chess.fen(),
      nextMoveIndex: nextIndex,
      solved,
      hint: null,
      message,
    },
    failedNow: false,
    message,
  };
}

/** Reveals and auto-plays the remaining solution; marks the puzzle failed. */
export function revealPuzzleSolution(
  puzzle: PuzzleRecord,
  state: PuzzlePlayerState,
): PuzzleAttemptResult {
  if (state.solved || state.revealed) {
    return { outcome: "ignored", state, failedNow: false, message: state.message };
  }
  const hint = expectedHint(puzzle, state.fen, state.nextMoveIndex);
  const chess = new Chess(state.fen);
  for (let i = state.nextMoveIndex; i < puzzle.moves.length; i += 1) {
    const parsed = parseUci(puzzle.moves[i]);
    if (!parsed) continue;
    try {
      chess.move({
        from: parsed.from,
        to: parsed.to,
        ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
      });
    } catch {
      // Stop auto-play if a solution UCI is malformed.
      break;
    }
  }
  const failedNow = !state.failed;
  const message = hint
    ? `Solution played: ${hint.san}. This puzzle is marked as attempted — no XP.`
    : "Solution played. This puzzle is marked as attempted — no XP.";
  return {
    outcome: "ignored",
    state: {
      ...state,
      fen: chess.fen(),
      nextMoveIndex: puzzle.moves.length,
      failed: true,
      revealed: true,
      solved: false,
      hint: null,
      message,
    },
    failedNow,
    message,
  };
}

/** Retry keeps the logged failure but clears the hint so the user can continue. */
export function retryPuzzleMove(state: PuzzlePlayerState): PuzzlePlayerState {
  if (state.solved || state.revealed) return state;
  return { ...state, hint: null, message: "Your turn — play the best move." };
}

export interface PuzzlePanelState {
  activeFailed: boolean;
  showRetry: boolean;
  showHint: boolean;
}

/** Visible non-terminal panel state; the local `showFailure` flag clears the failed UI
 * on Retry while the grading `failed` flag stays set (so first-try grading is unaffected).
 * Terminal (result) states report no retry/hint actions. */
export function puzzlePanelState(input: {
  showFailure: boolean;
  terminal: boolean;
}): PuzzlePanelState {
  return input.terminal
    ? { activeFailed: false, showRetry: false, showHint: false }
    : {
        activeFailed: input.showFailure,
        showRetry: input.showFailure,
        showHint: !input.showFailure,
      };
}

export function failureAttempts(state: PuzzlePlayerState, reveal: boolean): number {
  return puzzleAttemptCount(state, reveal);
}

export function isFirstTryPuzzle(state: PuzzlePlayerState): boolean {
  return state.solved && !state.failed && !state.revealed && state.wrongMoves === 0;
}
