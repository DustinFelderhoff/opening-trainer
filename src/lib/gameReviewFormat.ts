import { Chess } from "chess.js";
import type { CoachEvalWhite, CoachMoveClassification } from "./coachPack";

export const CLASSIFICATION_MARKS: Record<CoachMoveClassification, string> = {
  ok: "",
  inaccuracy: "?!",
  mistake: "?",
  blunder: "??",
};

export function classificationMark(classification: CoachMoveClassification): string {
  return CLASSIFICATION_MARKS[classification] ?? "";
}

export function classificationLabel(classification: CoachMoveClassification): string {
  if (classification === "inaccuracy") return "Inaccuracy";
  if (classification === "mistake") return "Mistake";
  if (classification === "blunder") return "Blunder";
  return "OK";
}

/**
 * Replays SAN moves from the standard start position, returning only the legal
 * prefix plus one FEN per position (start + each replayed move). Stops at the
 * first move that cannot be played so the board and move list always agree.
 */
export function replaySanPrefix<T extends { san: string }>(
  moves: T[],
): { fens: string[]; moves: T[] } {
  const chess = new Chess();
  const fens = [chess.fen()];
  const played: T[] = [];
  for (const move of moves) {
    try {
      if (!chess.move(move.san)) break;
    } catch {
      break;
    }
    fens.push(chess.fen());
    played.push(move);
  }
  return { fens, moves: played };
}

/**
 * Lichess-style accuracy from average win-percentage loss:
 * 103.1668 * exp(-0.04354 * avgWinPctLoss) - 3.1669, clamped to 0..100, 1 decimal.
 */
export function accuracyFromAvgWinPctLoss(avgWinPctLoss: number): number {
  if (!Number.isFinite(avgWinPctLoss)) return 0;
  const raw = 103.1668 * Math.exp(-0.04354 * Math.max(0, avgWinPctLoss)) - 3.1669;
  return Math.round(Math.max(0, Math.min(100, raw)) * 10) / 10;
}

/** Accuracy for one side from the win%-loss of each of its moves; null when it made none. */
export function computeAccuracy(winPctLosses: number[]): number | null {
  const finite = winPctLosses.filter((value) => Number.isFinite(value));
  if (finite.length === 0) return null;
  return accuracyFromAvgWinPctLoss(
    finite.reduce((sum, value) => sum + value, 0) / finite.length,
  );
}

/** Short eval text from white's point of view: +1.2, -0.3, 0.0, M3, -M2, 1-0, or — when unknown. */
export function formatEvalText(evalWhite: CoachEvalWhite | null | undefined): string {
  if (!evalWhite) return "—";
  if (evalWhite.kind === "cp") {
    const rounded = Math.round((evalWhite.cp / 100) * 10) / 10;
    if (rounded === 0) return "0.0";
    return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}`;
  }
  if (evalWhite.kind === "mate") {
    return evalWhite.mate > 0 ? `M${evalWhite.mate}` : `-M${-evalWhite.mate}`;
  }
  if (evalWhite.kind === "terminal") {
    if (evalWhite.winner === "white") return "1-0";
    if (evalWhite.winner === "black") return "0-1";
    return "½-½";
  }
  return "—";
}
