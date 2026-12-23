import rawMainLines from "../../content/lessons/main-lines.json";
import { repertoire } from "../data";
import { explainMove } from "./moveExplain";
import type { Color, Repertoire } from "./types";

export interface MainLineOpening {
  id: string;
  name: string;
  color: Color;
  mainLineId: string;
  lineIds: string[];
}

export interface MainLinesContent {
  openings: MainLineOpening[];
}

export interface ExplanationRecord {
  moves: string[];
  why: string[];
}

export interface ExplanationsContent {
  lines: Record<string, ExplanationRecord>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Lenient main-lines reader. Accepts the documented `{ openings: [...] }` shape
 * and the curriculum `{ lines: [...] }` shape; never throws. When the bundled
 * repertoire is supplied, line ids are filtered to known lines, group membership
 * fills openings without explicit lineIds, and unlisted lines land in an
 * `Other White/Black openings` fallback family.
 */
export function readMainLines(
  raw: unknown,
  rep?: Repertoire | null,
): MainLinesContent {
  const openings: MainLineOpening[] = [];
  if (!isRecord(raw)) return { openings };
  const source: unknown[] = Array.isArray(raw.openings)
    ? raw.openings
    : Array.isArray(raw.lines)
      ? raw.lines.map((item) =>
          isRecord(item)
            ? {
                id: typeof item.opening === "string" ? slug(item.opening) : "",
                name: item.opening,
                color: item.color,
                mainLineId: item.lineId,
              }
            : item,
        )
      : [];
  const seen = new Set<string>();
  for (const item of source) {
    if (!isRecord(item)) continue;
    const id = text(item.id);
    const mainLineId = text(item.mainLineId);
    const color =
      item.color === "black" || item.color === "white"
        ? (item.color as Color)
        : null;
    let name = text(item.name);
    if (!name && rep && mainLineId) {
      const main = rep.openings.find((line) => line.id === mainLineId);
      name = main?.group ?? main?.name ?? "";
    }
    if (!id || !name || !color || !mainLineId || seen.has(id)) continue;
    seen.add(id);
    const lineIds: string[] = [];
    if (Array.isArray(item.lineIds)) {
      for (const lineId of item.lineIds) {
        if (
          typeof lineId === "string" &&
          lineId.length > 0 &&
          !lineIds.includes(lineId)
        ) {
          lineIds.push(lineId);
        }
      }
    }
    openings.push({ id, name, color, mainLineId, lineIds });
  }
  if (!rep) {
    return {
      openings: openings.map((opening) => ({
        ...opening,
        lineIds: opening.lineIds.includes(opening.mainLineId)
          ? opening.lineIds
          : [opening.mainLineId, ...opening.lineIds],
      })),
    };
  }
  const known = new Set(rep.openings.map((line) => line.id));
  const enriched: MainLineOpening[] = [];
  for (const opening of openings) {
    if (!known.has(opening.mainLineId)) continue;
    let lineIds = opening.lineIds.filter((lineId) => known.has(lineId));
    if (lineIds.length === 0) {
      lineIds = rep.openings
        .filter((line) => line.group === opening.name || line.group === opening.id)
        .map((line) => line.id);
    }
    if (lineIds[0] !== opening.mainLineId) {
      lineIds = [
        opening.mainLineId,
        ...lineIds.filter((lineId) => lineId !== opening.mainLineId),
      ];
    }
    enriched.push({ ...opening, lineIds });
  }
  const listed = new Set(enriched.flatMap((opening) => opening.lineIds));
  const unlisted = rep.openings.filter((line) => !listed.has(line.id));
  for (const color of ["white", "black"] as const) {
    const lineIds = unlisted
      .filter((line) => line.color === color)
      .map((line) => line.id);
    const id = `other-${color}`;
    if (lineIds.length === 0 || enriched.some((opening) => opening.id === id)) {
      continue;
    }
    enriched.push({
      id,
      name: `Other ${color === "white" ? "White" : "Black"} openings`,
      color,
      mainLineId: lineIds[0],
      lineIds,
    });
  }
  return { openings: enriched };
}

/** Lenient explanations reader; accepts `{ lines }` and the curriculum `{ explanations }` shape. */
export function readExplanations(raw: unknown): ExplanationsContent {
  const lines: Record<string, ExplanationRecord> = {};
  if (!isRecord(raw)) return { lines };
  const source = isRecord(raw.lines)
    ? raw.lines
    : isRecord(raw.explanations)
      ? raw.explanations
      : null;
  if (!source) return { lines };
  for (const [lineId, value] of Object.entries(source)) {
    if (!lineId || !isRecord(value)) continue;
    const moves = value.moves;
    if (
      !Array.isArray(moves) ||
      moves.length === 0 ||
      !moves.every((move) => typeof move === "string" && move.length > 0)
    ) {
      continue;
    }
    const why = Array.isArray(value.why)
      ? value.why
      : Array.isArray(value.reasons)
        ? value.reasons
        : null;
    if (!why) continue;
    lines[lineId] = {
      moves: moves as string[],
      why: why.map((item) => (typeof item === "string" ? item : "")),
    };
  }
  return { lines };
}

export function emptyExplanations(): ExplanationsContent {
  return { lines: {} };
}

/** Authored "why" for `guideMoves[ply]`, or null when unmatched/missing/empty. */
export function whyForMove(
  content: ExplanationsContent,
  lineId: string,
  guideMoves: readonly string[],
  ply: number,
): string | null {
  const record = content?.lines?.[lineId];
  if (
    !record ||
    !Number.isInteger(ply) ||
    ply < 0 ||
    ply >= record.moves.length ||
    ply >= record.why.length ||
    ply >= guideMoves.length
  ) {
    return null;
  }
  for (let i = 0; i <= ply; i += 1) {
    if (record.moves[i] !== guideMoves[i]) return null;
  }
  const reason = record.why[ply];
  return typeof reason === "string" && reason.trim().length > 0 ? reason : null;
}

/** Authored why text with the geometry explainMove fallback. */
export function reasonForMove(
  content: ExplanationsContent,
  lineId: string,
  guideMoves: readonly string[],
  ply: number,
): string | null {
  return (
    whyForMove(content, lineId, guideMoves, ply) ??
    explainMove(guideMoves, ply)
  );
}

/** Explain moves defaults ON for a line's first walkthrough until the user toggles it. */
export function explainEnabled(lineIntroduced: boolean, stored: unknown): boolean {
  return !lineIntroduced || stored === true;
}

const EXPLANATIONS_PATH = "content/lessons/explanations";
const EXPLANATIONS_PATHS = [`${EXPLANATIONS_PATH}.json`, EXPLANATIONS_PATH];
let explanationsPromise: Promise<ExplanationsContent> | null = null;

/**
 * Loads authored explanations once (module memo). Tries the canonical .json URL
 * first (dev/preview middleware or a host rewrite), then the extensionless
 * runtime asset; failures are not memoized and return empty content so callers
 * fall back to explainMove geometry and a later call can retry.
 */
export function loadExplanations(baseHref?: string): Promise<ExplanationsContent> {
  if (!explanationsPromise) {
    explanationsPromise = (async () => {
      for (const path of EXPLANATIONS_PATHS) {
        try {
          const response = await fetch(
            baseHref ? new URL(path, baseHref).href : path,
          );
          if (!response.ok) continue;
          // Served/emitted explanations are normalized by the content plugin.
          const { lines } = (await response.json()) as ExplanationsContent;
          if (lines && Object.keys(lines).length > 0) return { lines };
        } catch {
          break;
        }
      }
      explanationsPromise = null;
      return emptyExplanations();
    })();
  }
  return explanationsPromise;
}

export function clearExplanationsCacheForTests(): void {
  explanationsPromise = null;
}

const RAW_MAIN_LINES = rawMainLines as unknown as {
  openings: number[];
};

/**
 * Bundled main-lines, hydrated against the repertoire groups (the build plugin
 * emits compact repertoire indices for the main lines; `readMainLines` is the
 * lenient public parser used for arbitrary input and tests).
 */
export const mainLines: MainLinesContent = (() => {
  const openings: MainLineOpening[] = [];
  const listed = new Set<string>();
  for (const index of RAW_MAIN_LINES.openings) {
    const main = repertoire.openings[index];
    if (!main) continue;
    const name = main.group ?? main.name;
    const id = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const mainLineId = main.id;
    const lineIds = [
      mainLineId,
      ...repertoire.openings
        .filter(
          (line) =>
            line.id !== mainLineId &&
            (line.group === name || line.group === id),
        )
        .map((line) => line.id),
    ];
    for (const lineId of lineIds) listed.add(lineId);
    openings.push({
      id,
      name,
      color: main.color,
      mainLineId,
      lineIds,
    });
  }
  for (const color of ["white", "black"] as const) {
    const lineIds = repertoire.openings
      .filter((line) => line.color === color && !listed.has(line.id))
      .map((line) => line.id);
    if (lineIds.length === 0) continue;
    openings.push({
      id: `other-${color}`,
      name: `Other ${color === "white" ? "White" : "Black"} openings`,
      color,
      mainLineId: lineIds[0],
      lineIds,
    });
  }
  return { openings };
})();
