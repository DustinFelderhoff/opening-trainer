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

/** Short eval text from white's point of view: +1.2, -0.3, 0.0, M3, -M2, 1-0. */
export function formatEvalText(evalWhite: CoachEvalWhite | null | undefined): string {
  if (!evalWhite) return "0.0";
  if (evalWhite.kind === "cp") {
    const rounded = Math.round(evalWhite.cp / 100 * 10) / 10;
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
  return "0.0";
}
