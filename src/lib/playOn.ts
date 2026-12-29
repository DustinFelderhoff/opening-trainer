import { Chess } from "chess.js";

/**
 * Pure state for London "Play on": the learner always plays White and the
 * on-device engine plays Black. No engine, storage or React imports here.
 */

export type PlayOnTurn = "w" | "b";

export interface PlayOnHistoryMove {
  uci: string;
  san: string;
  color: PlayOnTurn;
}

export interface PlayOnSquare {
  from: string;
  to: string;
}

export type PlayOnResult =
  | { type: "checkmate"; winner: "w" | "b" }
  | { type: "stalemate" }
  | { type: "draw"; reason: "insufficient-material" | "threefold" | "fifty-move" };

export interface PlayOnState {
  /** Position the game started from (used by New game from this position). */
  startFen: string;
  fen: string;
  /** Both sides' moves in order, with SAN for display and UCI for replay. */
  history: PlayOnHistoryMove[];
  turn: PlayOnTurn;
  /** True while the engine is to move (including when the engine moves first). */
  thinking: boolean;
  result: PlayOnResult | null;
  lastMove: PlayOnSquare | null;
}

export type PlayOnMoveInput =
  | string
  | { from: string; to: string; promotion?: string };

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function parseUci(uci: string): { from: string; to: string; promotion?: string } | null {
  const value = uci.trim().toLowerCase();
  if (!UCI_RE.test(value)) return null;
  const promotion = value.length > 4 ? value[4] : undefined;
  return {
    from: value.slice(0, 2),
    to: value.slice(2, 4),
    ...(promotion ? { promotion } : {}),
  };
}

function normalizeMoveInput(input: PlayOnMoveInput): string | null {
  if (typeof input === "string") {
    const value = input.trim().toLowerCase();
    return UCI_RE.test(value) ? value : null;
  }
  if (!input || typeof input.from !== "string" || typeof input.to !== "string") {
    return null;
  }
  const promotion =
    typeof input.promotion === "string" && input.promotion.length > 0
      ? input.promotion.toLowerCase()
      : "";
  const value = `${input.from.toLowerCase()}${input.to.toLowerCase()}${promotion}`;
  return UCI_RE.test(value) ? value : null;
}

function resultOf(chess: Chess): PlayOnResult | null {
  if (chess.isCheckmate()) {
    return { type: "checkmate", winner: chess.turn() === "w" ? "b" : "w" };
  }
  if (chess.isStalemate()) return { type: "stalemate" };
  if (chess.isInsufficientMaterial()) {
    return { type: "draw", reason: "insufficient-material" };
  }
  if (chess.isThreefoldRepetition()) {
    return { type: "draw", reason: "threefold" };
  }
  if (chess.isDraw()) return { type: "draw", reason: "fifty-move" };
  return null;
}

function replay(
  startFen: string,
  history: readonly PlayOnHistoryMove[],
): Chess | null {
  try {
    const chess = new Chess(startFen);
    for (const entry of history) {
      const parsed = parseUci(entry.uci);
      if (!parsed) return null;
      try {
        const move = chess.move({
          from: parsed.from,
          to: parsed.to,
          ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
        });
        if (!move) return null;
      } catch {
        return null;
      }
    }
    return chess;
  } catch {
    return null;
  }
}

/** Creates the Play on state for a starting FEN; null when the FEN is invalid. */
export function createPlayOnState(fen: string): PlayOnState | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }
  const startFen = chess.fen();
  const result = resultOf(chess);
  const turn = chess.turn();
  return {
    startFen,
    fen: startFen,
    history: [],
    turn,
    thinking: turn === "b" && result === null,
    result,
    lastMove: null,
  };
}

function applyMove(
  state: PlayOnState,
  input: PlayOnMoveInput,
  expectedColor: PlayOnTurn,
): PlayOnState {
  if (state.result || state.turn !== expectedColor) return state;
  const uci = normalizeMoveInput(input);
  if (!uci) return state;
  const parsed = parseUci(uci);
  if (!parsed) return state;
  let chess: Chess;
  try {
    chess = new Chess(state.fen);
  } catch {
    return state;
  }
  let move;
  try {
    move = chess.move({
      from: parsed.from,
      to: parsed.to,
      ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
    });
  } catch {
    return state;
  }
  if (!move) return state;
  const history: PlayOnHistoryMove[] = [
    ...state.history,
    { uci, san: move.san, color: move.color as PlayOnTurn },
  ];
  // Replay from the start so repetition draws see the whole game history.
  const full = replay(state.startFen, history) ?? chess;
  const result = resultOf(full);
  const turn = full.turn();
  return {
    ...state,
    fen: full.fen(),
    history,
    turn,
    thinking: expectedColor === "w" && turn === "b" && result === null,
    result,
    lastMove: { from: move.from, to: move.to },
  };
}

/** Applies the learner's move (White only). Illegal or out-of-turn moves are ignored. */
export function applyUserMove(
  state: PlayOnState,
  move: PlayOnMoveInput,
): PlayOnState {
  return applyMove(state, move, "w");
}

/** Applies the engine's move (Black only). Illegal or out-of-turn moves are ignored. */
export function applyEngineMove(
  state: PlayOnState,
  uci: string,
): PlayOnState {
  return applyMove(state, uci, "b");
}

/** True when there is at least one learner move to take back. */
export function canTakeBack(state: PlayOnState): boolean {
  return state.history.some((move) => move.color === "w");
}

/**
 * Undoes the last learner move together with any engine reply after it, or
 * removes the pending learner move while the engine is thinking. With no
 * learner move yet the state is returned unchanged.
 */
export function takeBack(state: PlayOnState): PlayOnState {
  let lastUserIndex = -1;
  for (let i = state.history.length - 1; i >= 0; i -= 1) {
    if (state.history[i]?.color === "w") {
      lastUserIndex = i;
      break;
    }
  }
  if (lastUserIndex < 0) return state;
  const history = state.history.slice(0, lastUserIndex);
  const chess = replay(state.startFen, history);
  if (!chess) return state;
  const result = resultOf(chess);
  const turn = chess.turn();
  const last = history[history.length - 1];
  const lastParsed = last ? parseUci(last.uci) : null;
  return {
    ...state,
    fen: chess.fen(),
    history,
    turn,
    thinking: turn === "b" && result === null,
    result,
    lastMove: lastParsed ? { from: lastParsed.from, to: lastParsed.to } : null,
  };
}

/** Starts a fresh Play on game from the same position as the original line end. */
export function newPlayOnGame(state: PlayOnState): PlayOnState {
  return createPlayOnState(state.startFen) ?? state;
}
