import { Chess } from "chess.js";
import type { Square } from "chess.js";
import type { Color, OpeningLine } from "./types";

export interface DrillState {
  lineId: string;
  /** Side the user is training. */
  color: Color;
  /** Full SAN move list of the line, starting with White's first move. */
  moves: string[];
  /** Number of line moves already applied to the board. */
  cursor: number;
  complete: boolean;
  /** Number of wrong attempts made during this drill. */
  mistakes: number;
  lastOpponentMove: string | null;
}

export type PromotionPiece = "q" | "r" | "b" | "n";

export interface MoveInput {
  from: string;
  to: string;
  promotion?: PromotionPiece;
}

export type UserMove = string | MoveInput;

export interface ExpectedMove {
  san: string;
  from: string;
  to: string;
  promotion?: string;
}

export interface MoveResult {
  state: DrillState;
  /** Whether the user's attempted move matched the line. */
  correct: boolean;
  /** True when the attempt was not a legal move in the current position. */
  illegal: boolean;
  /** The SAN the user was expected to play (null when it is not the user's turn). */
  expectedSan: string | null;
  /** SAN of the user's attempted move when it was legal in the current position. */
  userMove: string | null;
  /** SAN the app auto-played in reply, if any. */
  opponentMove: string | null;
  lineComplete: boolean;
  /** True only when the line is complete and no mistake was made. */
  passed: boolean;
}

/** Side to move at a given 0-based SAN index. */
export function moveColorAt(index: number): Color {
  return index % 2 === 0 ? "white" : "black";
}

function replay(moves: string[], count: number): Chess {
  const chess = new Chess();
  const limit = Math.min(count, moves.length);
  for (let index = 0; index < limit; index += 1) {
    chess.move(moves[index]);
  }
  return chess;
}

/**
 * Advances the cursor over consecutive opponent moves (auto-play) until it is the
 * user's turn or the line is finished.
 */
export function autoAdvance(state: DrillState): DrillState {
  let cursor = state.cursor;
  let lastOpponentMove = state.lastOpponentMove;
  while (cursor < state.moves.length && moveColorAt(cursor) !== state.color) {
    lastOpponentMove = state.moves[cursor];
    cursor += 1;
  }
  const complete = cursor >= state.moves.length;
  if (cursor === state.cursor && complete === state.complete) {
    return state;
  }
  return { ...state, cursor, complete, lastOpponentMove };
}

/** Starts a drill. When the user plays Black, White's opening move is auto-played. */
export function createDrill(line: OpeningLine, color: Color = line.color): DrillState {
  const moves = [...line.moves];
  const initial: DrillState = {
    lineId: line.id,
    color,
    moves,
    cursor: 0,
    complete: moves.length === 0,
    mistakes: 0,
    lastOpponentMove: null,
  };
  return autoAdvance(initial);
}

export function isUserTurn(state: DrillState): boolean {
  return !state.complete && moveColorAt(state.cursor) === state.color;
}

export function expectedSan(state: DrillState): string | null {
  return isUserTurn(state) ? state.moves[state.cursor] : null;
}

const expectedMoveCache = new WeakMap<
  string[],
  Map<string, ExpectedMove | null>
>();

/** Expected move with origin/destination squares, for arrows and markers. */
export function expectedMove(state: DrillState): ExpectedMove | null {
  if (!isUserTurn(state)) {
    return null;
  }
  const key = `${state.color}:${state.cursor}:${state.complete ? 1 : 0}`;
  let cached = expectedMoveCache.get(state.moves);
  if (cached) {
    if (cached.has(key)) {
      return cached.get(key) ?? null;
    }
  } else {
    cached = new Map();
    expectedMoveCache.set(state.moves, cached);
  }
  const san = state.moves[state.cursor];
  const chess = replay(state.moves, state.cursor);
  const legal = chess.moves({ verbose: true });
  const match = legal.find((move) => move.san === san);
  const result = match
    ? {
        san,
        from: match.from,
        to: match.to,
        ...(match.promotion ? { promotion: match.promotion } : {}),
      }
    : null;
  cached.set(key, result);
  return result;
}

/** FEN after the first `count` SAN moves of `moves`. */
export function fenAfterMoves(moves: string[], count: number = moves.length): string {
  return replay(moves, count).fen();
}

/** FEN after the first `cursor` line moves. */
export function currentFen(state: DrillState): string {
  return fenAfterMoves(state.moves, state.cursor);
}

/** Whether the piece on `square` in the current drill position belongs to the user. */
export function isOwnPieceAt(state: DrillState, square: string): boolean {
  try {
    const piece = replay(state.moves, state.cursor).get(square as Square);
    const own = state.color === "white" ? "w" : "b";
    return Boolean(piece && piece.color === own);
  } catch {
    return false;
  }
}

export function userMoveProgress(state: DrillState): { played: number; total: number } {
  let total = 0;
  let played = 0;
  for (let index = 0; index < state.moves.length; index += 1) {
    if (moveColorAt(index) === state.color) {
      total += 1;
      if (index < state.cursor) {
        played += 1;
      }
    }
  }
  return { played, total };
}

function convertToSan(chess: Chess, input: UserMove): string | null {
  try {
    if (typeof input === "string") {
      const san = input.trim();
      if (!san) {
        return null;
      }
      return chess.move(san).san;
    }

    const piece = chess.get(input.from as Square);
    const movingToLastRank =
      piece?.type === "p" &&
      ((piece.color === "w" && input.to.endsWith("8")) ||
        (piece.color === "b" && input.to.endsWith("1")));
    const promotion = movingToLastRank ? (input.promotion ?? "q") : input.promotion;
    const move = chess.move({
      from: input.from as Square,
      to: input.to as Square,
      ...(promotion ? { promotion } : {}),
    });
    return move.san;
  } catch {
    return null;
  }
}

/**
 * Validates one user attempt against the expected SAN using a fresh chess.js board
 * built from the current drill history.
 *
 * A legal wrong attempt increments `mistakes` and leaves the cursor untouched.
 * An illegal attempt is treated as a mis-tap: it changes nothing and never counts
 * as a mistake. A correct attempt advances the cursor and auto-plays the
 * opponent's following move. The input state is never mutated.
 */
export function playUserMove(state: DrillState, input: UserMove): MoveResult {
  if (!isUserTurn(state)) {
    return {
      state,
      correct: false,
      illegal: false,
      expectedSan: null,
      userMove: null,
      opponentMove: null,
      lineComplete: state.complete,
      passed: false,
    };
  }

  const expected = state.moves[state.cursor];
  const chess = replay(state.moves, state.cursor);
  const attemptedSan = convertToSan(chess, input);

  if (attemptedSan === null) {
    return {
      state,
      correct: false,
      illegal: true,
      expectedSan: expected,
      userMove: null,
      opponentMove: null,
      lineComplete: false,
      passed: false,
    };
  }

  if (attemptedSan !== expected) {
    return {
      state: { ...state, mistakes: state.mistakes + 1 },
      correct: false,
      illegal: false,
      expectedSan: expected,
      userMove: attemptedSan,
      opponentMove: null,
      lineComplete: false,
      passed: false,
    };
  }

  const afterUser: DrillState = {
    ...state,
    cursor: state.cursor + 1,
    lastOpponentMove: null,
  };
  const advanced = autoAdvance(afterUser);
  const opponentMove =
    advanced.cursor > state.cursor + 1 ? advanced.lastOpponentMove : null;

  return {
    state: advanced,
    correct: true,
    illegal: false,
    expectedSan: expected,
    userMove: expected,
    opponentMove,
    lineComplete: advanced.complete,
    passed: advanced.complete && advanced.mistakes === 0,
  };
}

/**
 * Retry of a missed move: like playUserMove, but a legal wrong move does not
 * increment `mistakes` (the miss was already counted before the replay).
 */
export function retryMissedMove(state: DrillState, input: UserMove): MoveResult {
  if (!isUserTurn(state)) {
    return {
      state,
      correct: false,
      illegal: false,
      expectedSan: null,
      userMove: null,
      opponentMove: null,
      lineComplete: state.complete,
      passed: false,
    };
  }
  const expected = state.moves[state.cursor];
  const chess = replay(state.moves, state.cursor);
  const attemptedSan = convertToSan(chess, input);
  if (attemptedSan === null) {
    return {
      state,
      correct: false,
      illegal: true,
      expectedSan: expected,
      userMove: null,
      opponentMove: null,
      lineComplete: false,
      passed: false,
    };
  }
  if (attemptedSan !== expected) {
    return {
      state,
      correct: false,
      illegal: false,
      expectedSan: expected,
      userMove: attemptedSan,
      opponentMove: null,
      lineComplete: false,
      passed: false,
    };
  }
  return playUserMove(state, input);
}
