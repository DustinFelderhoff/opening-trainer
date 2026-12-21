import {
  COACH_MOVE_CLASSIFICATIONS,
  type CoachEvalWhite,
  type CoachGameReview,
  type CoachGameReviewMove,
  type CoachMoveClassification,
} from "./coachPack";
import { ANALYSIS_SETTINGS } from "./coach/settings";
import { cpWhiteIfCp, round1, winPctWhite } from "./coach/util";
import { computeAccuracy } from "./gameReviewFormat";

export { accuracyFromAvgWinPctLoss, computeAccuracy } from "./gameReviewFormat";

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

function evalOf(value: unknown): CoachEvalWhite | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.kind === "cp" && typeof v.cp === "number" && Number.isFinite(v.cp)) {
    return { kind: "cp", cp: v.cp };
  }
  if (v.kind === "mate" && typeof v.mate === "number" && Number.isFinite(v.mate)) {
    return { kind: "mate", mate: v.mate };
  }
  if (
    v.kind === "terminal" &&
    (v.winner === "white" || v.winner === "black" || v.winner === "draw")
  ) {
    return { kind: "terminal", winner: v.winner };
  }
  return null;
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
    const evalsUsable = before !== null && after !== null;
    const knownClassification = isCoachMoveClassification(m.classification);
    const knownLoss = typeof m.winPctLoss === "number" && Number.isFinite(m.winPctLoss);
    const computed =
      knownClassification && knownLoss
        ? null
        : evalsUsable
          ? classifyMove(
              before,
              after,
              byUser ? userColor : userColor === "white" ? "black" : "white",
            )
          : null;
    const classification: CoachMoveClassification = knownClassification
      ? (m.classification as CoachMoveClassification)
      : computed?.classification ?? "ok";
    const winPctLoss = round1(
      Math.max(
        0,
        Math.min(
          100,
          knownLoss ? (m.winPctLoss as number) : computed ? computed.winLoss : 0,
        ),
      ),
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
      // Unknown evals are stored as null at runtime so the UI can show "—"
      // instead of pretending the position is 0.00.
      evalAfter: after as CoachEvalWhite,
      winPctWhiteAfter: after ? round1(winPctWhite(after)) : 50,
      bestMoveSan: pos?.bestMoveSan || null,
      bestMoveUci: pos?.bestMoveUci || null,
      pvSan: Array.isArray(pos?.pvSan)
        ? (pos!.pvSan as string[]).filter((s) => typeof s === "string" && s).slice(0, 6)
        : [],
      motifs: Array.isArray(m.motifs)
        ? (m.motifs as string[]).filter((s) => typeof s === "string" && s)
        : [],
    });
    if (evalsUsable) (byUser ? losses.user : losses.opponent).push(winPctLoss);
  });
  return {
    startEval: startEval as CoachEvalWhite,
    startWinPctWhite: startEval ? round1(winPctWhite(startEval)) : 50,
    moves,
    accuracy: {
      user: computeAccuracy(losses.user),
      opponent: computeAccuracy(losses.opponent),
    },
  };
}
