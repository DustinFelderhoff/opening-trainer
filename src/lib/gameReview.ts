import {
  COACH_MOVE_CLASSIFICATIONS,
  type CoachEvalWhite,
  type CoachGameReview,
  type CoachGameReviewMove,
  type CoachMoveClassification,
} from "./coachPack";
import { ANALYSIS_SETTINGS } from "./coach/settings";
import { cpWhiteIfCp, round1, winPctWhite } from "./coach/util";

/** Classify any move (user or opponent) from before/after white-POV evals. */
export function classifyMove(
  beforeEvalWhite: unknown,
  afterEvalWhite: unknown,
  moverColor: "white" | "black",
): {
  classification: CoachMoveClassification;
  winLoss: number;
  cpLoss: number | null;
  winPctBefore: number;
  winPctAfter: number;
} {
  const moverIsWhite = moverColor === "white";
  const before = beforeEvalWhite as CoachEvalWhite;
  const after = afterEvalWhite as CoachEvalWhite;
  const winBefore = moverIsWhite ? winPctWhite(before) : 100 - winPctWhite(before);
  const winAfter = moverIsWhite ? winPctWhite(after) : 100 - winPctWhite(after);
  const winLoss = round1(Math.max(0, winBefore - winAfter));
  const cpBefore = cpWhiteIfCp(before);
  const cpAfter = cpWhiteIfCp(after);
  const cpLoss =
    cpBefore !== null && cpAfter !== null
      ? Math.round(Math.max(0, (cpBefore - cpAfter) * (moverIsWhite ? 1 : -1)))
      : null;
  const th = ANALYSIS_SETTINGS.classification;
  let classification: CoachMoveClassification = "ok";
  if (winLoss >= th.winPctLoss.blunder || (cpLoss !== null && cpLoss >= th.cpLoss.blunder)) {
    classification = "blunder";
  } else if (
    winLoss >= th.winPctLoss.mistake ||
    (cpLoss !== null && cpLoss >= th.cpLoss.mistake)
  ) {
    classification = "mistake";
  } else if (
    winLoss >= th.winPctLoss.inaccuracy ||
    (cpLoss !== null && cpLoss >= th.cpLoss.inaccuracy)
  ) {
    classification = "inaccuracy";
  }
  return {
    classification,
    winLoss,
    cpLoss,
    winPctBefore: round1(winBefore),
    winPctAfter: round1(winAfter),
  };
}

export function isCoachMoveClassification(
  value: unknown,
): value is CoachMoveClassification {
  return (
    typeof value === "string" &&
    (COACH_MOVE_CLASSIFICATIONS as readonly string[]).includes(value)
  );
}

/**
 * Lichess-style accuracy from average win-percentage loss:
 * 103.1668 * exp(-0.04354 * avgWinPctLoss) - 3.1669, clamped to 0..100, 1 decimal.
 */
export function accuracyFromAvgWinPctLoss(avgWinPctLoss: number): number {
  if (!Number.isFinite(avgWinPctLoss)) return 0;
  const raw = 103.1668 * Math.exp(-0.04354 * Math.max(0, avgWinPctLoss)) - 3.1669;
  return round1(Math.max(0, Math.min(100, raw)));
}

/** Accuracy for one side from the win%-loss of each of its moves; null when it made none. */
export function computeAccuracy(winPctLosses: number[]): number | null {
  const finite = winPctLosses.filter((value) => Number.isFinite(value));
  if (finite.length === 0) return null;
  return accuracyFromAvgWinPctLoss(
    finite.reduce((sum, value) => sum + value, 0) / finite.length,
  );
}

function evalOf(value: unknown): CoachEvalWhite {
  const v = value as CoachEvalWhite | undefined;
  return v && (v.kind === "cp" || v.kind === "mate" || v.kind === "terminal")
    ? v
    : { kind: "cp", cp: 0 };
}

export interface ReviewAnalysisPosition {
  eval?: unknown;
  bestMoveSan?: string | null;
  bestMoveUci?: string | null;
  pvSan?: unknown;
}

export interface ReviewAnalysisMove {
  ply?: number;
  san?: string;
  uci?: string;
  byUser?: boolean;
  classification?: unknown;
  winPctLoss?: number | null;
  cpLoss?: number | null;
  evalBefore?: unknown;
  evalAfter?: unknown;
  motifs?: unknown;
}

export interface ReviewAnalysisLike {
  userColor?: "white" | "black";
  positions?: ReviewAnalysisPosition[];
  moves?: ReviewAnalysisMove[];
}

/**
 * Builds the compact per-game review stored in the coach pack from a full
 * analysis record (positions + move records). Works for both sides.
 */
export function buildGameReview(analysis: ReviewAnalysisLike): CoachGameReview {
  const positions = analysis.positions ?? [];
  const list = analysis.moves ?? [];
  const userColor = analysis.userColor === "black" ? "black" : "white";
  const startEval = evalOf(positions[0]?.eval ?? list[0]?.evalBefore);
  const moves: CoachGameReviewMove[] = [];
  const losses: { user: number[]; opponent: number[] } = { user: [], opponent: [] };
  list.forEach((m, i) => {
    const byUser = Boolean(m.byUser);
    const before = evalOf(m.evalBefore ?? positions[i]?.eval);
    const after = evalOf(m.evalAfter ?? positions[i + 1]?.eval);
    const knownClassification = isCoachMoveClassification(m.classification);
    const knownLoss = typeof m.winPctLoss === "number" && Number.isFinite(m.winPctLoss);
    const computed =
      knownClassification && knownLoss
        ? null
        : classifyMove(
            before,
            after,
            byUser ? userColor : userColor === "white" ? "black" : "white",
          );
    const classification: CoachMoveClassification = knownClassification
      ? (m.classification as CoachMoveClassification)
      : computed!.classification;
    const winPctLoss = round1(
      Math.max(0, Math.min(100, knownLoss ? (m.winPctLoss as number) : computed!.winLoss)),
    );
    const pos = positions[i];
    moves.push({
      ply: m.ply ?? i + 1,
      san: m.san ?? "",
      uci: m.uci ?? "",
      byUser,
      classification,
      winPctLoss,
      cpLoss:
        m.cpLoss === null
          ? null
          : typeof m.cpLoss === "number"
            ? Math.max(0, Math.round(m.cpLoss))
            : computed
              ? computed.cpLoss
              : null,
      evalAfter: after,
      winPctWhiteAfter: round1(winPctWhite(after)),
      bestMoveSan: pos?.bestMoveSan || null,
      bestMoveUci: pos?.bestMoveUci || null,
      pvSan: Array.isArray(pos?.pvSan)
        ? (pos!.pvSan as string[]).filter((s) => typeof s === "string" && s).slice(0, 6)
        : [],
      motifs: Array.isArray(m.motifs)
        ? (m.motifs as string[]).filter((s) => typeof s === "string" && s)
        : [],
    });
    (byUser ? losses.user : losses.opponent).push(winPctLoss);
  });
  return {
    startEval,
    startWinPctWhite: round1(winPctWhite(startEval)),
    moves,
    accuracy: {
      user: computeAccuracy(losses.user),
      opponent: computeAccuracy(losses.opponent),
    },
  };
}
