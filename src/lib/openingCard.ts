import { Chess, type Square } from "chess.js";
import type { CoachOpeningCard } from "./coachPack";
import { findLine } from "../data";

export interface OpeningCardAttemptResult {
  outcome: "correct" | "wrong" | "illegal";
  /** Canonical SAN of the user's move when it was legal. */
  san: string | null;
  /** Canonical SAN of the card's most-endorsed move. */
  bookMoveSan: string | null;
  isAlternative: boolean;
  message: string;
}

function canonicalSan(fen: string, san: string): string | null {
  try {
    const chess = new Chess(fen);
    return chess.move(san).san;
  } catch {
    return null;
  }
}

export function moveGeometry(
  fen: string,
  san: string,
): { from: string; to: string; promotion?: string } | null {
  try {
    const chess = new Chess(fen);
    const mv = chess.move(san);
    return {
      from: mv.from,
      to: mv.to,
      ...(mv.promotion ? { promotion: mv.promotion } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * OD-1: any move in `acceptableMoves` passes. Legal moves are compared as
 * canonical SAN through chess.js so case/format differences cannot fail a
 * correct move.
 */
export function evaluateOpeningCardMove(
  card: CoachOpeningCard,
  from: string,
  to: string,
): OpeningCardAttemptResult {
  const bookMoveSan = canonicalSan(card.fen, card.bookMove);
  const acceptable = card.acceptableMoves
    .map((san) => canonicalSan(card.fen, san))
    .filter((san): san is string => san !== null);
  // Promotion choice is not part of the board's from/to callback; use the
  // promotion of any acceptable move matching the squares, else default queen.
  let promotion: "q" | "r" | "b" | "n" | undefined;
  for (const san of card.acceptableMoves) {
    const geometry = moveGeometry(card.fen, san);
    if (geometry && geometry.from === from && geometry.to === to && geometry.promotion) {
      promotion = geometry.promotion as "q" | "r" | "b" | "n";
      break;
    }
  }
  let playedSan: string;
  try {
    const chess = new Chess(card.fen);
    const mv = chess.move({
      from: from as Square,
      to: to as Square,
      ...(promotion ? { promotion } : {}),
    });
    playedSan = mv.san;
  } catch {
    return {
      outcome: "illegal",
      san: null,
      bookMoveSan,
      isAlternative: false,
      message: "That move isn't legal — try again.",
    };
  }
  if (acceptable.includes(playedSan)) {
    const isAlternative = bookMoveSan !== null && playedSan !== bookMoveSan;
    return {
      outcome: "correct",
      san: playedSan,
      bookMoveSan,
      isAlternative,
      message: isAlternative
        ? `Correct — ${playedSan} is an alternative repertoire continuation.`
        : `Correct — ${playedSan} is the repertoire move.`,
    };
  }
  return {
    outcome: "wrong",
    san: playedSan,
    bookMoveSan,
    isAlternative: false,
    message: `Not a repertoire move — the book move is ${bookMoveSan ?? card.bookMove}.`,
  };
}

/** First `candidateLines[].lineIds` entry that exists in the app repertoire. */
export function firstExistingLineId(card: CoachOpeningCard): string | null {
  for (const candidate of card.candidateLines ?? []) {
    for (const lineId of candidate.lineIds ?? []) {
      if (findLine(lineId)) return lineId;
    }
  }
  return null;
}

/** Line name to display on a pass (candidate line matching the book move first). */
export function repertoireLineNameForCard(card: CoachOpeningCard): string | null {
  const lines = card.candidateLines ?? [];
  const matching =
    lines.find((line) => line.san === card.bookMove) ?? lines[0];
  return matching?.lineName ?? null;
}
