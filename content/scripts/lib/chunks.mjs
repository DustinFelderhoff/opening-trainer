// Chunking rules for puzzle packs (LPK1 chunks).
//
// Every puzzle belongs to exactly one (area, band) chunk. The area is the opening
// focus for london / caro-kann puzzles, otherwise the coach weakness motif derived
// from the dataset's own theme tags (for Lichess puzzles) or from the generated
// theme tag (for Stockfish-mined puzzles, see build-masters-puzzles.mjs
// classifyMined). The eight coach weakness keys are:
//   missed_mate, hanging_piece, missed_capture, king_safety, hanging_pawn,
//   allowed_fork, allowed_pin, opening_pawn_move
// plus the fallback "middlegame-tactics".
//
// Priority order when several rules match a puzzle (first match wins):
//   opening_pawn_move > missed_mate > hanging_pawn > hanging_piece > allowed_fork >
//   allowed_pin > king_safety > missed_capture > middlegame-tactics
//
// Theme-tag mapping (Lichess dataset tags unless noted):
//   opening_pawn_move : theme "opening" AND the solver's first move is a pawn move
//   missed_mate       : theme "mate" or "mateIn*"
//   hanging_pawn      : theme "hangingPawn" (mined) OR ("hangingPiece" | "trappedPiece")
//                       AND the solver's first move captures a pawn
//   hanging_piece     : theme "hangingPiece" | "trappedPiece"
//   allowed_fork      : theme "fork"
//   allowed_pin       : theme "pin" | "skewer"
//   king_safety       : themes "kingsideAttack", "queensideAttack", "exposedKing",
//                       "backRankMate", "smotheredMate", "attackingF2F7", "kingSafety" (mined)
//   missed_capture    : themes "capturingDefender", "deflection", "attraction",
//                       "clearance", "xRayAttack", "interference", "discoveredAttack",
//                       "doubleCheck", "missedCapture" (mined)
//   middlegame-tactics: fallback for any other middlegame tactic

import { Chess } from "chess.js";

export const BANDS = ["800-999", "1000-1199", "1200-1399", "1400-1599", "1600-1800"];
export const FOCUSES = ["london", "caro-kann", "middlegame-tactics"];
export const COACH_WEAKNESS_KEYS = [
  "missed_mate",
  "hanging_piece",
  "missed_capture",
  "king_safety",
  "hanging_pawn",
  "allowed_fork",
  "allowed_pin",
  "opening_pawn_move",
];
export const WEAKNESS_KEYS = [...COACH_WEAKNESS_KEYS, "middlegame-tactics"];

const MATE_RE = /^mate/;
const KING_SAFETY_TAGS = [
  "kingsideAttack",
  "queensideAttack",
  "exposedKing",
  "backRankMate",
  "smotheredMate",
  "attackingF2F7",
  "kingSafety",
];
const MISSED_CAPTURE_TAGS = [
  "capturingDefender",
  "deflection",
  "attraction",
  "clearance",
  "xRayAttack",
  "interference",
  "discoveredAttack",
  "doubleCheck",
  "missedCapture",
];

const firstMoveCache = new WeakMap();

/** Facts about the solver's first move (moves[0]) used by the position-based rules. */
export function firstMoveFacts(puzzle) {
  let facts = firstMoveCache.get(puzzle);
  if (facts) return facts;
  facts = { legal: false, isPawnMove: false, capturesPawn: false };
  try {
    const chess = new Chess(puzzle.fen);
    const move = puzzle.moves?.[0];
    if (typeof move === "string") {
      const from = chess.get(move.slice(0, 2));
      const target = chess.get(move.slice(2, 4));
      facts = {
        legal: Boolean(from),
        isPawnMove: from?.type === "p",
        capturesPawn: Boolean(target && target.type === "p"),
      };
    }
  } catch {
    // illegal/fen error -> defaults
  }
  firstMoveCache.set(puzzle, facts);
  return facts;
}

function hasAnyTheme(puzzle, tags) {
  const themes = puzzle.themes ?? [];
  return tags.some((tag) => themes.includes(tag));
}

const PIECE_CHARS = /^[pnbrqkPNBRQK]$/;

/** Piece character on a square from a FEN placement string (no legality checks). */
export function pieceAtFen(fen, square) {
  if (typeof fen !== "string" || typeof square !== "string" || square.length < 2) return null;
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  if (file < 0 || file > 7 || rank < 1 || rank > 8) return null;
  const rows = fen.split(" ")[0].split("/");
  const row = rows[8 - rank];
  if (!row) return null;
  let f = 0;
  for (const ch of row) {
    if (ch >= "1" && ch <= "8") {
      f += Number(ch);
    } else {
      if (f === file) return PIECE_CHARS.test(ch) ? ch : null;
      f += 1;
    }
  }
  return null;
}

/**
 * Pure classification from focus, trimmed themes, FEN and the solver's first move
 * (UCI). No chess.js: uses FEN square lookups for the two position-based rules.
 * Returns the exclusive primary chunk base key.
 */
export function weaknessKeyFromParts(focus, themes, fen, firstMoveUci) {
  if (focus === "london" || focus === "caro-kann") return focus;
  const firstMove = typeof firstMoveUci === "string" && firstMoveUci.length >= 4 ? firstMoveUci : "";
  const fromPiece = firstMove ? pieceAtFen(fen, firstMove.slice(0, 2)) : null;
  const targetPiece = firstMove ? pieceAtFen(fen, firstMove.slice(2, 4)) : null;
  const isPawnMove = fromPiece === "P" || fromPiece === "p";
  const capturesPawn = targetPiece === "P" || targetPiece === "p";
  const has = (tag) => themes.includes(tag);
  if (has("opening") && isPawnMove) return "opening_pawn_move";
  if (themes.some((theme) => MATE_RE.test(theme))) return "missed_mate";
  if (has("hangingPawn")) return "hanging_pawn";
  if ((has("hangingPiece") || has("trappedPiece")) && capturesPawn) return "hanging_pawn";
  if (has("hangingPiece") || has("trappedPiece")) return "hanging_piece";
  if (has("fork")) return "allowed_fork";
  if (has("pin") || has("skewer")) return "allowed_pin";
  if (hasAnyTheme({ themes }, KING_SAFETY_TAGS)) return "king_safety";
  if (hasAnyTheme({ themes }, MISSED_CAPTURE_TAGS)) return "missed_capture";
  return "middlegame-tactics";
}

const RULES = [
  [
    "opening_pawn_move",
    (p) => (p.themes ?? []).includes("opening") && firstMoveFacts(p).isPawnMove,
  ],
  ["missed_mate", (p) => (p.themes ?? []).some((theme) => MATE_RE.test(theme))],
  [
    "hanging_pawn",
    (p) => {
      const themes = p.themes ?? [];
      if (themes.includes("hangingPawn")) return true;
      return (
        (themes.includes("hangingPiece") || themes.includes("trappedPiece")) &&
        firstMoveFacts(p).capturesPawn
      );
    },
  ],
  [
    "hanging_piece",
    (p) => (p.themes ?? []).some((theme) => theme === "hangingPiece" || theme === "trappedPiece"),
  ],
  ["allowed_fork", (p) => (p.themes ?? []).includes("fork")],
  ["allowed_pin", (p) => (p.themes ?? []).some((theme) => theme === "pin" || theme === "skewer")],
  ["king_safety", (p) => hasAnyTheme(p, KING_SAFETY_TAGS)],
  ["missed_capture", (p) => hasAnyTheme(p, MISSED_CAPTURE_TAGS)],
];

/** Primary (exclusive) weakness key for a puzzle (record with fen, moves, themes). */
export function weaknessKeyOf(puzzle) {
  return weaknessKeyFromParts(
    puzzle.focus,
    puzzle.themes ?? [],
    puzzle.fen,
    Array.isArray(puzzle.moves) ? puzzle.moves[0] : "",
  );
}

/** All weakness rules a puzzle matches (including fallback). */
export function matchedWeaknessKeys(puzzle) {
  const keys = [];
  for (const [key, test] of RULES) {
    if (test(puzzle)) keys.push(key);
  }
  keys.push("middlegame-tactics");
  return keys;
}

/**
 * Primary weakness key ignoring opening focus (each puzzle maps to exactly one of
 * the 8 coach keys or the fallback). Used for the chunk manifest "motifs" histogram.
 */
export function primaryWeaknessKeyOf(puzzle) {
  return weaknessKeyFromParts(
    "middlegame-tactics",
    puzzle.themes ?? [],
    puzzle.fen,
    Array.isArray(puzzle.moves) ? puzzle.moves[0] : "",
  );
}

export function chunkBaseKeyOf(puzzle) {
  return weaknessKeyOf(puzzle);
}

export function chunkKeyOf(puzzle) {
  return `${chunkBaseKeyOf(puzzle)}/${puzzle.band}`;
}

/** File stem for a chunk key: "<base>__<band>" (no slash in filenames). */
export function chunkFileStem(key) {
  return key.replace("/", "__");
}

export function chunkFileStemFromParts(base, band) {
  return `${base}__${band}`;
}

export { Chess };
