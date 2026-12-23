import { isDue } from "../lib/srs";
import { lineStatus } from "../lib/progress";
import type { MainLinesContent } from "../lib/lessonContent";
import type { Color, OpeningLine, ProgressData } from "../lib/types";

export interface OpeningGroupSummary {
  total: number;
  mastered: number;
  learning: number;
  fresh: number;
  percent: number;
}

export interface OpeningFamily {
  id: string;
  name: string;
  color: Color;
  mainLineId: string;
  lines: OpeningLine[];
}

/** Status counts and mastership percentage for one family's lines. */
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

/** Shared name/ECO search normalisation (case, punctuation and space tolerant). */
export function normalizeOpeningSearch(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** True when a family name matches the shared opening-search normalisation. */
export function openingFamilyNameMatches(name: string, query: string): boolean {
  const normalized = normalizeOpeningSearch(query);
  return normalized.length > 0 && normalizeOpeningSearch(name).includes(normalized);
}

/** Case-insensitive name/ECO filter; an empty/whitespace query returns all lines. */
export function filterOpeningLines(
  lines: OpeningLine[],
  query: string,
): OpeningLine[] {
  const normalized = normalizeOpeningSearch(query);
  if (!normalized) {
    return lines;
  }
  return lines.filter(
    (line) =>
      normalizeOpeningSearch(line.name).includes(normalized) ||
      normalizeOpeningSearch(line.eco).includes(normalized),
  );
}

/** Builds opening families from main-lines content with the main line pinned first. */
export function openingFamilies(
  lines: OpeningLine[],
  mainLines: MainLinesContent | null | undefined,
): OpeningFamily[] {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const listed = new Set<string>();
  const families: OpeningFamily[] = [];
  for (const opening of mainLines?.openings ?? []) {
    const familyLines: OpeningLine[] = [];
    for (const lineId of [opening.mainLineId, ...opening.lineIds]) {
      if (listed.has(lineId)) continue;
      const line = byId.get(lineId);
      if (!line) continue;
      listed.add(lineId);
      familyLines.push(line);
    }
    if (familyLines.length === 0) continue;
    families.push({
      id: opening.id,
      name: opening.name,
      color: opening.color,
      mainLineId: familyLines[0].id,
      lines: familyLines,
    });
  }
  for (const color of ["white", "black"] as const) {
    const familyLines = lines.filter(
      (line) => line.color === color && !listed.has(line.id),
    );
    if (familyLines.length === 0) continue;
    families.push({
      id: `other-${color}`,
      name: `Other ${color === "white" ? "White" : "Black"} openings`,
      color,
      mainLineId: familyLines[0].id,
      lines: familyLines,
    });
  }
  return families;
}

/** Keeps families with matching lines or a matching family name, preserving order. */
export function filterOpeningFamilies(
  families: OpeningFamily[],
  query: string,
): OpeningFamily[] {
  const normalized = normalizeOpeningSearch(query);
  if (!normalized) return families;
  return families
    .map((family) => ({
      ...family,
      lines: openingFamilyNameMatches(family.name, query)
        ? family.lines
        : filterOpeningLines(family.lines, query),
    }))
    .filter((family) => family.lines.length > 0);
}

/** Next line to continue in a family: due, then new, then learning, then main. */
export function pickContinueLine(
  family: OpeningFamily,
  progress: ProgressData,
  today: string,
): OpeningLine | null {
  const due = Object.values(progress.cards)
    .filter(
      (card) =>
        isDue(card, today) &&
        family.lines.some((line) => line.id === card.lineId),
    )
    .sort(
      (a, b) =>
        a.due.localeCompare(b.due) ||
        a.reps - b.reps ||
        a.lineId.localeCompare(b.lineId),
    )[0];
  return (
    family.lines.find((line) => line.id === due?.lineId) ??
    family.lines.find(
      (line) => !progress.introduced[line.id] && !progress.cards[line.id],
    ) ??
    family.lines.find(
      (line) => lineStatus(progress, line.id) !== "mastered",
    ) ??
    family.lines.find((line) => line.id === family.mainLineId) ??
    family.lines[0] ??
    null
  );
}
