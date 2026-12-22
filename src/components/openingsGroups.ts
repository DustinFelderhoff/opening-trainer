import { lineStatus } from "../lib/progress";
import type { OpeningLine, ProgressData } from "../lib/types";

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
