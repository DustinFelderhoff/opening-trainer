import { Chess } from "chess.js";
import type {
  CoachEvalWhite,
  CoachGameReview,
  CoachGameReviewMove,
  CoachKeyMoment,
  CoachMissed,
  CoachMoveClassification,
  CoachVerdict,
} from "./coachPack";
import { ANALYSIS_SETTINGS } from "./coach/settings";

const TH = ANALYSIS_SETTINGS.classification;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function winPctFromCp(cp: number): number {
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

function winPctWhite(evalWhite: CoachEvalWhite): number {
  if (evalWhite.kind === "cp") return winPctFromCp(evalWhite.cp);
  if (evalWhite.kind === "mate") return evalWhite.mate > 0 ? 100 : 0;
  if (evalWhite.kind === "terminal") {
    if (evalWhite.winner === "white") return 100;
    if (evalWhite.winner === "black") return 0;
  }
  return 50;
}

function cpWhiteIfCp(evalWhite: CoachEvalWhite): number | null {
  if (evalWhite.kind !== "cp") return null;
  return Math.max(-1000, Math.min(1000, evalWhite.cp));
}

export const VERDICTS = [
  "best",
  "excellent",
  "good",
  "inaccuracy",
  "mistake",
  "blunder",
] as const;

export const MISSED_KINDS = ["win", "mate"] as const;
export const REVIEW_VERSION = 2;

export const REVIEW_SETTINGS = {
  version: REVIEW_VERSION,
  bands: {
    inaccuracy: {
      winPctLoss: TH.winPctLoss.inaccuracy,
      cpLoss: TH.cpLoss.inaccuracy,
    },
    mistake: {
      winPctLoss: TH.winPctLoss.mistake,
      cpLoss: TH.cpLoss.mistake,
    },
    blunder: {
      winPctLoss: TH.winPctLoss.blunder,
      cpLoss: TH.cpLoss.blunder,
    },
  },
  excellent: { winPctLossBelow: 2, cpLossBelow: 20 },
  good: {
    winPctLossBelow: 5,
    cpLossBelow: 60,
  },
  missedWin: {
    beforeWinPctAtLeast: 85,
    afterWinPctAtMost: 50,
  },
  whyMaxChars: 200,
  replayDelayMs: 350,
} as const;

// Kept until GameReview moves to the B-R2 shell (old move-list badges).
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

function isEvalWhite(value: unknown): value is CoachEvalWhite {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (v.kind === "cp") return typeof v.cp === "number" && Number.isFinite(v.cp);
  if (v.kind === "mate") return typeof v.mate === "number" && Number.isFinite(v.mate);
  if (v.kind === "terminal") {
    return v.winner === "white" || v.winner === "black" || v.winner === "draw";
  }
  return false;
}

function evalOrNull(value: unknown): CoachEvalWhite | null {
  return isEvalWhite(value) ? value : null;
}

function moverWinPct(evalWhite: CoachEvalWhite, moverColor: "white" | "black"): number {
  const white = winPctWhite(evalWhite);
  return moverColor === "white" ? white : 100 - white;
}

function mateForMover(evalWhite: CoachEvalWhite, moverColor: "white" | "black"): boolean {
  if (evalWhite.kind !== "mate") return false;
  return moverColor === "white" ? evalWhite.mate > 0 : evalWhite.mate < 0;
}

export interface VerdictInput {
  beforeEval: unknown;
  afterEval: unknown;
  moverColor: "white" | "black" | string;
  playedUci: string;
  bestMoveUci: string | null | undefined;
}

export interface VerdictResult {
  grade: CoachVerdict | null;
  missed: CoachMissed | null;
  classification: CoachMoveClassification;
  winPctLoss: number;
  cpLoss: number | null;
  winPctBefore: number | null;
  winPctAfter: number | null;
}

/** Classify one move from white-POV evals (works for both colours). */
export function classifyVerdict({
  beforeEval: beforeRaw,
  afterEval: afterRaw,
  moverColor,
  playedUci,
  bestMoveUci,
}: VerdictInput): VerdictResult {
  const before = evalOrNull(beforeRaw);
  const after = evalOrNull(afterRaw);
  if (!before || !after || (moverColor !== "white" && moverColor !== "black")) {
    return {
      grade: null,
      missed: null,
      classification: "ok",
      winPctLoss: 0,
      cpLoss: null,
      winPctBefore: null,
      winPctAfter: null,
    };
  }
  const winBefore = moverWinPct(before, moverColor);
  const winAfter = moverWinPct(after, moverColor);
  const winLoss = round1(Math.max(0, winBefore - winAfter));
  const cpBefore = cpWhiteIfCp(before);
  const cpAfter = cpWhiteIfCp(after);
  const cpLoss =
    cpBefore !== null && cpAfter !== null
      ? Math.round(Math.max(0, (cpBefore - cpAfter) * (moverColor === "white" ? 1 : -1)))
      : null;

  const bands = REVIEW_SETTINGS.bands;
  let classification: CoachMoveClassification = "ok";
  if (
    winLoss >= bands.blunder.winPctLoss ||
    (cpLoss !== null && cpLoss >= bands.blunder.cpLoss)
  ) {
    classification = "blunder";
  } else if (
    winLoss >= bands.mistake.winPctLoss ||
    (cpLoss !== null && cpLoss >= bands.mistake.cpLoss)
  ) {
    classification = "mistake";
  } else if (
    winLoss >= bands.inaccuracy.winPctLoss ||
    (cpLoss !== null && cpLoss >= bands.inaccuracy.cpLoss)
  ) {
    classification = "inaccuracy";
  }

  let grade: CoachVerdict;
  if (classification !== "ok") {
    grade = classification;
  } else if (
    typeof bestMoveUci === "string" &&
    bestMoveUci &&
    playedUci === bestMoveUci
  ) {
    grade = "best";
  } else if (
    winLoss < REVIEW_SETTINGS.excellent.winPctLossBelow &&
    (cpLoss === null || cpLoss < REVIEW_SETTINGS.excellent.cpLossBelow)
  ) {
    grade = "excellent";
  } else {
    grade = "good";
  }

  let missed: CoachMissed | null = null;
  if (classification !== "ok") {
    if (mateForMover(before, moverColor) && !mateForMover(after, moverColor)) {
      missed = "mate";
    } else if (
      round1(winBefore) >= REVIEW_SETTINGS.missedWin.beforeWinPctAtLeast &&
      round1(winAfter) <= REVIEW_SETTINGS.missedWin.afterWinPctAtMost
    ) {
      missed = "win";
    }
  }

  return {
    grade,
    missed,
    classification,
    winPctLoss: winLoss,
    cpLoss,
    winPctBefore: round1(winBefore),
    winPctAfter: round1(winAfter),
  };
}

export function missedOverlay(
  value:
    | CoachMissed
    | { missed?: CoachMissed | null; grade?: CoachVerdict | null }
    | null
    | undefined,
  missedArg?: CoachMissed | null,
): string | null {
  let missed: CoachMissed | null = null;
  if (missedArg !== undefined) {
    missed = missedArg;
  } else if (typeof value === "string") {
    missed = value === "win" || value === "mate" ? value : null;
  } else {
    missed = value?.missed ?? null;
  }
  if (missed === "mate") return "Missed mate";
  if (missed === "win") return "Missed win";
  return null;
}

export function verdictLabel(
  grade:
    | CoachVerdict
    | { grade?: CoachVerdict | null; missed?: CoachMissed | null }
    | null
    | undefined,
  missed?: CoachMissed | null,
): string | null {
  const object = grade && typeof grade === "object" ? grade : null;
  const gradeValue = object ? object.grade ?? null : (grade as CoachVerdict | null);
  const missedValue = missed ?? object?.missed ?? null;
  const overlay = missedOverlay(missedValue);
  if (overlay) return overlay;
  if (!gradeValue) return null;
  switch (gradeValue) {
    case "best":
      return "Best";
    case "excellent":
      return "Excellent";
    case "good":
      return "Good";
    case "inaccuracy":
      return "Inaccuracy";
    case "mistake":
      return "Mistake";
    case "blunder":
      return "Blunder";
    default:
      return null;
  }
}

export function verdictTone(
  grade:
    | CoachVerdict
    | { grade?: CoachVerdict | null; missed?: CoachMissed | null }
    | null
    | undefined,
  missed?: CoachMissed | null,
): "success" | "neutral" | "accent" | "danger" {
  const object = grade && typeof grade === "object" ? grade : null;
  const gradeValue = object ? object.grade ?? null : (grade as CoachVerdict | null);
  const missedValue = missed ?? object?.missed ?? null;
  if (missedValue === "win" || missedValue === "mate") return "danger";
  if (gradeValue === "best" || gradeValue === "excellent") return "success";
  if (gradeValue === "good") return "neutral";
  if (gradeValue === "inaccuracy" || gradeValue === "mistake") return "accent";
  return "danger";
}

export function clearMoveLine(
  grade:
    | CoachVerdict
    | { grade?: CoachVerdict | null; bestMoveSan?: string | null; bestSan?: string | null }
    | null
    | undefined,
  bestMoveSan?: string | null,
): string | null {
  const object = grade && typeof grade === "object" ? grade : null;
  const gradeValue = object ? object.grade ?? null : (grade as CoachVerdict | null);
  const best =
    bestMoveSan ?? (object ? object.bestMoveSan ?? object.bestSan ?? null : null);
  if (gradeValue === "best") return "The engine's top move.";
  if (gradeValue === "excellent") return "Nearly as good as the engine's choice.";
  if (gradeValue === "good") {
    return best ? `A sound move. The engine preferred ${best}.` : "A sound move.";
  }
  return null;
}

export interface ReviewMoveForExplanation {
  grade?: CoachVerdict | null;
  missed?: CoachMissed | null;
  byUser?: boolean;
  san?: string;
  bestSan?: string | null;
  bestMoveSan?: string | null;
  replySan?: string | null;
  motifs?: unknown;
  pvSan?: unknown;
  winPctLoss?: number | null;
}

/** Short original explanation for a flagged move, built only from stored facts. */
export function explainReviewMove(
  move: ReviewMoveForExplanation | null | undefined,
): string | null {
  if (!move || typeof move !== "object") return null;
  if (!move.grade || !["inaccuracy", "mistake", "blunder"].includes(move.grade)) {
    return null;
  }
  const actor = move.byUser ? "You" : "The opponent";
  const san = move.san ?? "";
  const bestSan = move.bestSan ?? move.bestMoveSan ?? null;
  const replySan = move.replySan || null;
  const parts: string[] = [];
  if (move.missed === "mate") {
    parts.push(`${actor} had a forced mate, but ${san} lets it go.`);
  } else if (move.missed === "win") {
    parts.push(
      move.byUser
        ? `You were winning, but ${san} throws the win away.`
        : `The opponent was winning, but ${san} throws the win away.`,
    );
  } else {
    const loss =
      typeof move.winPctLoss === "number" && Number.isFinite(move.winPctLoss)
        ? ` (-${move.winPctLoss.toFixed(1)}% winning chances)`
        : "";
    parts.push(`${actor} played ${san}, a ${move.grade}${loss}.`);
  }
  const motifText = (motif: string): string | null => {
    switch (motif) {
      case "hanging_piece":
        return replySan
          ? `After the move, ${replySan} wins material${move.byUser ? "" : " for you"}.`
          : null;
      case "hanging_pawn":
        return replySan ? `After the move, ${replySan} wins a pawn.` : null;
      case "missed_capture":
        return bestSan ? `The capture ${bestSan} was available.` : null;
      case "king_safety":
        return replySan ? `${replySan} strikes at the king.` : null;
      case "allowed_fork":
        return replySan
          ? `${replySan} forks ${move.byUser ? "your" : "the opponent's"} pieces.`
          : null;
      case "allowed_pin":
        return replySan ? `${replySan} creates a pin.` : null;
      default:
        return null;
    }
  };
  for (const motif of Array.isArray(move.motifs) ? move.motifs : []) {
    if (typeof motif !== "string") continue;
    const clause = motifText(motif);
    if (clause) {
      parts.push(clause);
      break;
    }
  }
  if (bestSan) {
    const line =
      Array.isArray(move.pvSan) &&
      move.pvSan.length > 1 &&
      move.pvSan[0] === bestSan
        ? ` (${(move.pvSan as unknown[]).slice(0, 4).join(" ")})`
        : "";
    parts.push(`The engine preferred ${bestSan}${line}.`);
  } else if (parts.length === 0) {
    parts.push(`${actor} played ${san}.`);
  }
  return parts.join(" ").slice(0, REVIEW_SETTINGS.whyMaxChars);
}

export function keyMomentsOf(
  moves: ReadonlyArray<Pick<CoachGameReviewMove, "ply" | "grade" | "missed" | "byUser">>,
): CoachKeyMoment[] {
  return moves
    .filter(
      (move) =>
        move.grade === "mistake" ||
        move.grade === "blunder" ||
        (move.missed ?? null) !== null,
    )
    .slice()
    .sort((a, b) => a.ply - b.ply)
    .map((move) => ({
      ply: move.ply,
      grade: move.grade ?? null,
      missed: move.missed ?? null,
      byUser: move.byUser,
    }));
}

export function verdictFromLegacyMove(
  move: CoachGameReviewMove,
  prevEval: unknown,
): VerdictResult {
  const moverColor: "white" | "black" = move.ply % 2 === 1 ? "white" : "black";
  return classifyVerdict({
    beforeEval: prevEval,
    afterEval: move.evalAfter,
    moverColor,
    playedUci: move.uci,
    bestMoveUci: move.bestMoveUci,
  });
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Derive v2 move fields (grade/missed/replySan/why) for legacy v1 reviews. */
export function deriveLegacyMoves(
  input: CoachGameReview | ReadonlyArray<CoachGameReviewMove>,
): CoachGameReviewMove[] {
  const review = Array.isArray(input) ? null : (input as CoachGameReview);
  const moves = Array.isArray(input) ? input : review!.moves ?? [];
  return moves.map((move, i) => {
    const before = i === 0 ? review?.startEval ?? null : moves[i - 1]?.evalAfter ?? null;
    const derived = verdictFromLegacyMove(move, before);
    const hasGrade = move.grade !== undefined;
    const hasMissed = move.missed !== undefined;
    const grade = hasGrade ? move.grade ?? null : derived.grade;
    const missed = hasMissed ? move.missed ?? null : derived.missed;
    const replySan =
      move.replySan !== undefined
        ? move.replySan
        : nonEmptyString(moves[i + 1]?.bestMoveSan);
    const base = { ...move, grade, missed, replySan };
    const why =
      typeof move.why === "string"
        ? move.why
        : explainReviewMove({ ...base, bestSan: move.bestMoveSan });
    return { ...base, why };
  });
}

export function moveHeading(move: Pick<CoachGameReviewMove, "ply" | "san">): string {
  return `${Math.floor((move.ply + 1) / 2)}${move.ply % 2 === 1 ? "." : "..."} ${move.san}`;
}

export function resultLabel(result: string): string {
  return result === "win" ? "Win" : result === "loss" ? "Loss" : "Draw";
}

export function accuracyText(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value.toFixed(1)}%`
    : "—";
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

export const moveAccuracy = accuracyFromAvgWinPctLoss;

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
