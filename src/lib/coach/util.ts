// @ts-nocheck
// Shared helpers: eval/win% conversions, chess.js SAN/UCI glue, static motifs.
import { Chess } from "chess.js";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Standard logistic win-probability curve (centipawns -> percent for the side ahead). Lichess-style constant. */
export function winPctFromCp(cp) {
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * White-POV eval object:
 *   { kind: "cp", cp: number }         - centipawns, white's point of view
 *   { kind: "mate", mate: number }     - signed full moves to mate (positive: White delivers mate)
 *   { kind: "terminal", winner: "white"|"black"|"draw" }
 */
export function winPctWhite(evalWhite) {
  if (!evalWhite) return 50;
  if (evalWhite.kind === "cp") return winPctFromCp(evalWhite.cp);
  if (evalWhite.kind === "mate") return evalWhite.mate > 0 ? 100 : 0;
  if (evalWhite.kind === "terminal") {
    if (evalWhite.winner === "white") return 100;
    if (evalWhite.winner === "black") return 0;
    return 50;
  }
  return 50;
}

/** Clamped centipawn value for OR-threshold checks; null when the eval is a mate/terminal score. */
export function cpWhiteIfCp(evalWhite) {
  if (!evalWhite || evalWhite.kind !== "cp") return null;
  return Math.max(-1000, Math.min(1000, evalWhite.cp));
}

export function uciToMove(uci) {
  if (typeof uci !== "string" || uci.length < 4) return null;
  const move = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
  if (uci.length > 4) move.promotion = uci[4].toLowerCase();
  return move;
}

/** Convert a UCI move to SAN in `fen`. Returns null when illegal. */
export function uciToSan(fen, uci) {
  try {
    const chess = new Chess(fen);
    const move = uciToMove(uci);
    if (!move) return null;
    const played = chess.move(move);
    return played ? played.san : null;
  } catch {
    return null;
  }
}

/** Convert a SAN move to UCI in `fen`. Returns null when illegal. */
/** Walk a UCI PV from `fen`, returning legal SAN/UCI prefixes (stops at the first illegal move). */
export function pvToSan(fen, pvUci, maxPlies = 12) {
  const chess = new Chess(fen);
  const san = [];
  const uci = [];
  for (let i = 0; i < pvUci.length && i < maxPlies; i++) {
    let played;
    try {
      played = chess.move(uciToMove(pvUci[i]));
    } catch {
      played = null;
    }
    if (!played) break;
    san.push(played.san);
    uci.push(played.from + played.to + (played.promotion || ""));
    if (chess.isGameOver()) break;
  }
  return { san, uci };
}

/** Best-move SAN given a UCI move and FEN, or null. */
/** Names for the pieces on a board array, using chess.js board() layout. */
export function boardPieceAt(chess, square) {
  // chess.get(square) is supported in chess.js v1; returns {type,color}|null (throws on bad square in some versions).
  try {
    const piece = typeof chess.get === "function" ? chess.get(square) : null;
    if (piece) return piece;
  } catch {
    /* fall through to manual scan */
  }
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.square === square) return { type: cell.type, color: cell.color };
    }
  }
  void file;
  void rank;
  return null;
}

const RAY_DIRS = {
  n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  q: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
  k: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
};

function onBoard(file, rank) {
  return file >= 0 && file < 8 && rank >= 1 && rank <= 8;
}

function squareAt(file, rank) {
  return String.fromCharCode(97 + file) + String(rank);
}

/** Squares attacked by the piece standing on `square` (ignores pins; pawns point forward by colour). */
export function attackedSquaresBy(chess, square, piece) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  const out = [];
  if (piece.type === "p") {
    const dir = piece.color === "w" ? 1 : -1;
    for (const df of [-1, 1]) {
      if (onBoard(file + df, rank + dir)) out.push(squareAt(file + df, rank + dir));
    }
    return out;
  }
  const dirs = RAY_DIRS[piece.type] || [];
  for (const [df, dr] of dirs) {
    let f = file + df;
    let r = rank + dr;
    while (onBoard(f, r)) {
      out.push(squareAt(f, r));
      if (piece.type === "n" || piece.type === "k") break;
      const oc = boardPieceAt(chess, squareAt(f, r));
      if (oc) break;
      f += df;
      r += dr;
    }
  }
  return out;
}

export function pieceValue(type) {
  return (PIECE_VALUES[type] ?? 0) * 100;
}

/**
 * Static net material gain of playing `move` (UCI) in `fen`: captured value minus
 * the moved piece's value if the opponent can immediately recapture on the target square.
 * Used only to label engine refutations (hanging piece / missed capture); not an evaluation.
 */
export function staticCaptureNet(fen, uci) {
  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { isCapture: false, net: 0 };
  }
  const move = uciToMove(uci);
  if (!move) return { isCapture: false, net: 0 };
  const target = boardPieceAt(chess, move.to);
  const mover = boardPieceAt(chess, move.from);
  if (!target || !mover) return { isCapture: false, net: 0 };
  const capturedValue = pieceValue(target.type);
  let played;
  try {
    played = chess.move(move);
  } catch {
    return { isCapture: false, net: 0 };
  }
  if (!played) return { isCapture: false, net: 0 };
  const movedValue = pieceValue(mover.type);
  // Can the opponent legally capture on the destination square?
  let canRecapture = false;
  const replies = chess.moves({ verbose: true });
  for (const reply of replies) {
    if (reply.to === move.to && reply.captured) {
      // Make sure it is a capture of the piece we just moved (it is, unless it captured something else on that square).
      canRecapture = true;
      break;
    }
  }
  const net = canRecapture ? capturedValue - movedValue : capturedValue;
  return { isCapture: true, net, capturedValue, movedValue, canRecapture };
}

/** Non-pawn, non-king material on the board in pawn units (both sides). */
export function nonPawnMaterial(chess) {
  let total = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.type === "p" || cell.type === "k") continue;
      total += PIECE_VALUES[cell.type];
    }
  }
  return total;
}

/** opening: moveNumber <= 10; endgame: total non-pawn material <= 13; else middlegame. */
export function phaseFor(moveNumber, chess) {
  if (nonPawnMaterial(chess) <= 13) return "endgame";
  if (moveNumber <= 10) return "opening";
  return "middlegame";
}

export function round1(n) {
  return Math.round(n * 10) / 10;
}

export function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

export function opposite(color) {
  return color === "white" ? "black" : "white";
}
