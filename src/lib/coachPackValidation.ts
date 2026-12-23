import { Chess } from "chess.js";
import { COACH_MOVE_CLASSIFICATIONS, type CoachPack } from "./coachPack";
import { decodeCompactJson } from "./codec";
import { normalizeStoredChesscomUsername } from "./profile";
import { COACH_MOTIFS } from "./coach/motifs";

const CRUSH_PHASES = new Set(["opening", "middlegame", "endgame"]);

const INVALID_MESSAGE =
  "Import failed: that file is not a valid coach pack. Your progress was not changed.";

const MOVE_CLASSIFICATION_SET = new Set<string>(COACH_MOVE_CLASSIFICATIONS);
const MAX_REVIEW_MOVES = 1000;
const MAX_SAN_LENGTH = 24;
const MAX_PV_SAN = 12;
const MAX_MOTIF_LENGTH = 40;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidEvalWhite(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (value.kind === "cp") return isFiniteNumber(value.cp);
  if (value.kind === "mate") return isFiniteNumber(value.mate);
  if (value.kind === "terminal") {
    return value.winner === "white" || value.winner === "black" || value.winner === "draw";
  }
  return false;
}

function isBoundedNumber(value: unknown, min: number, max: number): boolean {
  return isFiniteNumber(value) && value >= min && value <= max;
}

function isValidReview(review: unknown): boolean {
  if (!isObject(review)) return false;
  if (review.startEval !== null && !isValidEvalWhite(review.startEval)) return false;
  if (!isBoundedNumber(review.startWinPctWhite, 0, 100)) return false;
  if (
    !Array.isArray(review.moves) ||
    review.moves.length === 0 ||
    review.moves.length > MAX_REVIEW_MOVES
  ) {
    return false;
  }
  for (const move of review.moves) {
    if (!isObject(move)) return false;
    if (!isFiniteNumber(move.ply) || !Number.isInteger(move.ply) || move.ply < 1) {
      return false;
    }
    if (
      typeof move.san !== "string" ||
      move.san.length === 0 ||
      move.san.length > MAX_SAN_LENGTH
    ) {
      return false;
    }
    if (typeof move.uci !== "string" || move.uci.length < 4 || move.uci.length > 5) {
      return false;
    }
    if (typeof move.byUser !== "boolean") return false;
    if (
      typeof move.classification !== "string" ||
      !MOVE_CLASSIFICATION_SET.has(move.classification)
    ) {
      return false;
    }
    if (!isBoundedNumber(move.winPctLoss, 0, 100)) return false;
    if (
      move.cpLoss !== null &&
      (!isFiniteNumber(move.cpLoss) || move.cpLoss < 0)
    ) {
      return false;
    }
    if (move.evalAfter !== null && !isValidEvalWhite(move.evalAfter)) return false;
    if (!isBoundedNumber(move.winPctWhiteAfter, 0, 100)) return false;
    if (
      move.bestMoveSan !== null &&
      move.bestMoveSan !== undefined &&
      (typeof move.bestMoveSan !== "string" ||
        move.bestMoveSan.length === 0 ||
        move.bestMoveSan.length > MAX_SAN_LENGTH)
    ) {
      return false;
    }
    if (
      move.bestMoveUci !== null &&
      move.bestMoveUci !== undefined &&
      (typeof move.bestMoveUci !== "string" ||
        move.bestMoveUci.length < 4 ||
        move.bestMoveUci.length > 5)
    ) {
      return false;
    }
    if (
      move.pvSan !== undefined &&
      (!Array.isArray(move.pvSan) ||
        move.pvSan.length > MAX_PV_SAN ||
        !move.pvSan.every(
          (san: unknown) =>
            typeof san === "string" && san.length > 0 && san.length <= MAX_SAN_LENGTH,
        ))
    ) {
      return false;
    }
    if (
      move.motifs !== undefined &&
      (!Array.isArray(move.motifs) ||
        !move.motifs.every(
          (motif: unknown) =>
            typeof motif === "string" &&
            motif.length > 0 &&
            motif.length <= MAX_MOTIF_LENGTH,
        ))
    ) {
      return false;
    }
  }
  if (!isObject(review.accuracy)) return false;
  for (const key of ["user", "opponent"]) {
    const value = review.accuracy[key];
    if (value !== null && !isBoundedNumber(value, 0, 100)) return false;
  }
  return true;
}

function isValidPuzzle(
  puzzle: unknown,
  expectedType: "personal_puzzle" | "crush_puzzle",
  gameUrls: Set<string>,
  seenPuzzleIds: Set<string>,
): boolean {
  if (!isObject(puzzle) || typeof puzzle.id !== "string" || !puzzle.id) return false;
  if (seenPuzzleIds.has(puzzle.id)) return false;
  seenPuzzleIds.add(puzzle.id);
  if (puzzle.type !== expectedType || typeof puzzle.fen !== "string") return false;
  if (puzzle.phase !== undefined) {
    if (typeof puzzle.phase !== "string" || !CRUSH_PHASES.has(puzzle.phase)) return false;
  }
  let openingChess: Chess;
  try {
    openingChess = new Chess(puzzle.fen);
  } catch {
    return false;
  }
  const fen = puzzle.fen;
  const turn = openingChess.turn() === "w" ? "white" : "black";
  if (puzzle.sideToMove !== turn) return false;
  if (
    !Array.isArray(puzzle.solutionUci) ||
    puzzle.solutionUci.length === 0 ||
    puzzle.solutionUci.length > 6
  ) {
    return false;
  }
  if (!Array.isArray(puzzle.solutionSan) || puzzle.solutionSan.length === 0) return false;
  const chess = new Chess(fen);
  for (let i = 0; i < puzzle.solutionUci.length; i += 1) {
    const uci = puzzle.solutionUci[i];
    if (typeof uci !== "string") return false;
    try {
      const mv = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci.length > 4 ? { promotion: uci[4].toLowerCase() } : {}),
      });
      if (puzzle.solutionSan[i] !== undefined && mv.san !== puzzle.solutionSan[i]) {
        return false;
      }
    } catch {
      return false;
    }
  }
  if (!isObject(puzzle.bestMove)) return false;
  if (
    puzzle.bestMove.uci !== puzzle.solutionUci[0] ||
    puzzle.bestMove.san !== puzzle.solutionSan[0]
  ) {
    return false;
  }
  if (
    !Array.isArray(puzzle.motifTags) ||
    !puzzle.motifTags.every(
      (m: unknown) => typeof m === "string" && COACH_MOTIFS.includes(m),
    )
  ) {
    return false;
  }
  if (!isObject(puzzle.evaluation) || typeof puzzle.evaluation.gapWinPct !== "number") {
    return false;
  }
  if (
    !isObject(puzzle.source) ||
    typeof puzzle.source.gameUrl !== "string" ||
    !gameUrls.has(puzzle.source.gameUrl)
  ) {
    return false;
  }
  return true;
}

function isValidPuzzleList(
  list: unknown[],
  expectedType: "personal_puzzle" | "crush_puzzle",
  gameUrls: Set<string>,
): boolean {
  const seenPuzzleIds = new Set<string>();
  for (const puzzle of list) {
    if (!isValidPuzzle(puzzle, expectedType, gameUrls, seenPuzzleIds)) return false;
  }
  return true;
}

/**
 * Crush puzzles were not validated by older app versions, so individual
 * invalid entries are dropped instead of rejecting the whole stored/imported
 * pack (an old pack must always keep loading).
 */
function validCrushPuzzleList(list: unknown[], gameUrls: Set<string>): unknown[] {
  const seenPuzzleIds = new Set<string>();
  const kept: unknown[] = [];
  for (const puzzle of list) {
    if (isValidPuzzle(puzzle, "crush_puzzle", gameUrls, seenPuzzleIds)) {
      kept.push(puzzle);
    } else {
      const id = isObject(puzzle) && typeof puzzle.id === "string" ? puzzle.id : "?";
      console.warn(`Dropping invalid crush puzzle ${id} from coach pack.`);
    }
  }
  return kept;
}

/** Validates an imported coach pack (JSON or LCJ1 decoded) using chess.js. */
export function validateCoachPack(
  value: unknown,
): { ok: true; pack: CoachPack } | { ok: false; message: string } {
  const fail = { ok: false as const, message: INVALID_MESSAGE };
  if (!isObject(value)) return fail;
  if (value.schema !== "coach-pack") return fail;
  const version = value.schemaVersion;
  if (typeof version === "number" && version > 1) {
    return { ok: false, message: "This coach pack was made by a newer version." };
  }
  if (version !== 1) return fail;
  if (!normalizeStoredChesscomUsername(value.username)) return fail;
  if (value.visibility !== ["private", "personal", "data"].join(String.fromCharCode(45))) {
    return fail;
  }
  if (!Array.isArray(value.games) || value.games.length === 0) return fail;
  const gameUrls = new Set<string>();
  for (const game of value.games) {
    if (!isObject(game) || typeof game.id !== "string" || typeof game.url !== "string") {
      return fail;
    }
    if (game.review !== undefined && !isValidReview(game.review)) {
      return fail;
    }
    gameUrls.add(game.url);
  }
  if (
    !Array.isArray(value.puzzles) ||
    !Array.isArray(value.openingCards) ||
    !isObject(value.patterns)
  ) {
    return fail;
  }
  if (!isObject(value.source) || !isObject(value.analysisSettings)) return fail;

  if (!isValidPuzzleList(value.puzzles, "personal_puzzle", gameUrls)) return fail;
  let pack = value as unknown as CoachPack;
  if (value.crushPuzzles !== undefined) {
    const rawCrush = Array.isArray(value.crushPuzzles) ? value.crushPuzzles : [];
    const validCrush = validCrushPuzzleList(rawCrush, gameUrls);
    pack = {
      ...(value as unknown as Record<string, unknown>),
      crushPuzzles: validCrush,
    } as unknown as CoachPack;
  }

  const seenCardIds = new Set<string>();
  for (const card of value.openingCards) {
    if (!isObject(card) || typeof card.id !== "string" || !card.id) return fail;
    if (seenCardIds.has(card.id)) return fail;
    seenCardIds.add(card.id);
    if (card.type !== "opening_deviation" || typeof card.fen !== "string") return fail;
    let cardChess: Chess;
    try {
      cardChess = new Chess(card.fen);
    } catch {
      return fail;
    }
    const turn = cardChess.turn() === "w" ? "white" : "black";
    if (card.sideToMove !== turn) return fail;
    if (!Array.isArray(card.acceptableMoves) || card.acceptableMoves.length === 0) {
      return fail;
    }
    for (const san of card.acceptableMoves) {
      if (typeof san !== "string") return fail;
      try {
        new Chess(card.fen).move(san);
      } catch {
        return fail;
      }
    }
    if (typeof card.bookMove !== "string" || !card.acceptableMoves.includes(card.bookMove)) {
      return fail;
    }
    if (!Array.isArray(card.candidateLines)) return fail;
    if (!Array.isArray(card.sources) || card.sources.length === 0) return fail;
    for (const source of card.sources) {
      if (
        !isObject(source) ||
        typeof source.gameUrl !== "string" ||
        !gameUrls.has(source.gameUrl)
      ) {
        return fail;
      }
    }
  }
  if (
    !Array.isArray(value.repertoireDeviations) &&
    value.repertoireDeviations !== undefined &&
    !isObject(value.repertoireDeviations)
  ) {
    return fail;
  }
  return { ok: true, pack };
}

/** Decodes an imported coach-pack JSON or LCJ1 file and validates it. */
export function decodeCoachPackBytes(
  bytes: Uint8Array,
): { ok: true; pack: CoachPack } | { ok: false; message: string } {
  let value: unknown;
  try {
    if (
      bytes.length >= 4 &&
      bytes[0] === 0x4c &&
      bytes[1] === 0x43 &&
      bytes[2] === 0x4a &&
      bytes[3] === 0x31
    ) {
      value = decodeCompactJson(bytes);
    } else {
      value = JSON.parse(new TextDecoder().decode(bytes));
    }
  } catch {
    return { ok: false, message: INVALID_MESSAGE };
  }
  const validated = validateCoachPack(value);
  if (!validated.ok) return validated;
  return { ok: true, pack: validated.pack };
}
