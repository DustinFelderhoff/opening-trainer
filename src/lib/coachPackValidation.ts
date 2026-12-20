import { Chess } from "chess.js";
import type { CoachPack } from "./coachPack";
import { decodeCompactJson } from "./codec";
import { normalizeChesscomUsername } from "./profile";
import { COACH_MOTIFS } from "./coach/motifs";

const INVALID_MESSAGE =
  "Import failed: that file is not a valid coach pack. Your progress was not changed.";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
  if (!normalizeChesscomUsername(value.username)) return fail;
  if (value.visibility !== ["private", "personal", "data"].join(String.fromCharCode(45))) {
    return fail;
  }
  if (!Array.isArray(value.games) || value.games.length === 0) return fail;
  const gameUrls = new Set<string>();
  for (const game of value.games) {
    if (!isObject(game) || typeof game.id !== "string" || typeof game.url !== "string") {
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

  const seenPuzzleIds = new Set<string>();
  for (const puzzle of value.puzzles) {
    if (!isObject(puzzle) || typeof puzzle.id !== "string" || !puzzle.id) return fail;
    if (seenPuzzleIds.has(puzzle.id)) return fail;
    seenPuzzleIds.add(puzzle.id);
    if (puzzle.type !== "personal_puzzle" || typeof puzzle.fen !== "string") return fail;
    let openingChess: Chess;
    try {
      openingChess = new Chess(puzzle.fen);
    } catch {
      return fail;
    }
    const fen = puzzle.fen;
    const turn = openingChess.turn() === "w" ? "white" : "black";
    if (puzzle.sideToMove !== turn) return fail;
    if (
      !Array.isArray(puzzle.solutionUci) ||
      puzzle.solutionUci.length === 0 ||
      puzzle.solutionUci.length > 6
    ) {
      return fail;
    }
    if (!Array.isArray(puzzle.solutionSan) || puzzle.solutionSan.length === 0) return fail;
    const chess = new Chess(fen);
    for (let i = 0; i < puzzle.solutionUci.length; i += 1) {
      const uci = puzzle.solutionUci[i];
      if (typeof uci !== "string") return fail;
      try {
        const mv = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(uci.length > 4 ? { promotion: uci[4].toLowerCase() } : {}),
        });
        if (puzzle.solutionSan[i] !== undefined && mv.san !== puzzle.solutionSan[i]) {
          return fail;
        }
      } catch {
        return fail;
      }
    }
    if (!isObject(puzzle.bestMove)) return fail;
    if (
      puzzle.bestMove.uci !== puzzle.solutionUci[0] ||
      puzzle.bestMove.san !== puzzle.solutionSan[0]
    ) {
      return fail;
    }
    if (
      !Array.isArray(puzzle.motifTags) ||
      !puzzle.motifTags.every(
        (m: unknown) => typeof m === "string" && COACH_MOTIFS.includes(m),
      )
    ) {
      return fail;
    }
    if (!isObject(puzzle.evaluation) || typeof puzzle.evaluation.gapWinPct !== "number") {
      return fail;
    }
    if (
      !isObject(puzzle.source) ||
      typeof puzzle.source.gameUrl !== "string" ||
      !gameUrls.has(puzzle.source.gameUrl)
    ) {
      return fail;
    }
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
  return { ok: true, pack: value as unknown as CoachPack };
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
