import { isDue } from "../lib/srs";
import { lineStatus } from "../lib/progress";
import type { Color, OpeningLine, ProgressData } from "../lib/types";

export const LONDON_GUIDE_TITLE = "London System study guide";

export interface OpeningGroupSummary {
  total: number;
  mastered: number;
  learning: number;
  fresh: number;
  percent: number;
}

/** Status counts and mastership percentage for one side's opening group. */
export function summarizeOpeningGroup(
  lines: OpeningLine[],
  progress: ProgressData,
): OpeningGroupSummary {
  let mastered = 0;
  let learning = 0;
  for (const line of lines) {
    const status = lineStatus(progress, line.id);
    if (status === "mastered") {
      mastered += 1;
    } else if (status === "learning") {
      learning += 1;
    }
  }
  const total = lines.length;
  return {
    total,
    mastered,
    learning,
    fresh: total - mastered - learning,
    percent: total === 0 ? 0 : Math.round((mastered / total) * 100),
  };
}

/** Case-insensitive name/ECO filter; an empty/whitespace query returns all lines. */
export function filterOpeningLines(
  lines: OpeningLine[],
  query: string,
): OpeningLine[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return lines;
  }
  return lines.filter(
    (line) =>
      line.name.toLowerCase().includes(normalized) ||
      line.eco.toLowerCase().includes(normalized),
  );
}

/** White shows one London study guide entry; searching lists matching lines. */
export function showsStudyGuide(color: Color, query: string): boolean {
  return color === "white" && query.trim().length === 0;
}

/**
 * Representative line for the London study guide entry: the shortest line named
 * exactly "London System" (a48-london-system), else the shortest group line.
 * The guide itself walks the whole colour tree from the initial position.
 */
export function pickStudyGuideRoot(lines: OpeningLine[]): OpeningLine | null {
  if (lines.length === 0) {
    return null;
  }
  const exact = lines.filter((line) => line.name === "London System");
  const pool = exact.length > 0 ? exact : lines;
  return [...pool].sort(
    (a, b) => a.moves.length - b.moves.length || a.id.localeCompare(b.id),
  )[0];
}

/**
 * Next learned line to drill inside a group: only lines with a saved card are
 * drillable; prefers the earliest due card, then an unmastered card, else the
 * first learned line. Returns null when no line has been learned yet.
 */
export function pickGroupDrillLineId(
  lines: OpeningLine[],
  progress: ProgressData,
  today: string,
): string | null {
  const learned = lines.filter((line) => Boolean(progress.cards[line.id]));
  if (learned.length === 0) {
    return null;
  }
  const ids = new Set(learned.map((line) => line.id));
  const due = Object.values(progress.cards)
    .filter((card) => ids.has(card.lineId) && isDue(card, today))
    .sort(
      (a, b) =>
        a.due.localeCompare(b.due) ||
        a.reps - b.reps ||
        a.lineId.localeCompare(b.lineId),
    )[0];
  if (due) {
    return due.lineId;
  }
  const unmastered = learned.find(
    (line) => lineStatus(progress, line.id) !== "mastered",
  );
  return (unmastered ?? learned[0]).id;
}
