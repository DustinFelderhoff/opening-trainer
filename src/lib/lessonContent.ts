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
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function readStringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length === 0) return null;
    out.push(item);
  }
  return out;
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
      ? raw.lines.map((item) => {
          if (!isRecord(item)) return item;
          const opening = item.opening ?? item.name;
          const color =
            item.color === "black" || item.color === "white" ? item.color : null;
          return {
            id: typeof opening === "string" ? slug(opening) : "",
            name: opening,
            color,
            mainLineId: item.lineId,
            lineIds: item.lineIds,
          };
        })
      : [];
  const seenIds = new Set<string>();
  for (const item of source) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === "string" && item.id.trim().length > 0 ? item.id.trim() : "";
    const name =
      typeof item.name === "string" && item.name.trim().length > 0 ? item.name.trim() : "";
    const color =
      item.color === "black" || item.color === "white" ? (item.color as Color) : null;
    const mainLineId =
      typeof item.mainLineId === "string" && item.mainLineId.trim().length > 0
        ? item.mainLineId.trim()
        : "";
    if (!id || !name || !color || !mainLineId || seenIds.has(id)) continue;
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
    seenIds.add(id);
    openings.push({ id, name, color, mainLineId, lineIds });
  }
  if (!rep) {
    return {
      openings: openings.map((opening) => ({
        ...opening,
        lineIds:
          opening.lineIds.length === 0
            ? [opening.mainLineId]
            : opening.lineIds.includes(opening.mainLineId)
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
    if (!lineIds.includes(opening.mainLineId)) {
      lineIds = [opening.mainLineId, ...lineIds];
    } else if (lineIds[0] !== opening.mainLineId) {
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
    if (lineIds.length === 0) continue;
    const id = `other-${color}`;
    if (enriched.some((opening) => opening.id === id)) continue;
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
    const moves = readStringList(value.moves);
    if (!moves || moves.length === 0) continue;
    const textSource = Array.isArray(value.why)
      ? value.why
      : Array.isArray(value.reasons)
        ? value.reasons
        : null;
    if (!textSource) continue;
    lines[lineId] = {
      moves,
      why: textSource.map((text) => (typeof text === "string" ? text : "")),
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
  if (!record || !Number.isInteger(ply) || ply < 0) return null;
  if (
    ply >= record.moves.length ||
    ply >= record.why.length ||
    ply >= guideMoves.length
  ) {
    return null;
  }
  for (let i = 0; i <= ply; i += 1) {
    if (record.moves[i] !== guideMoves[i]) return null;
  }
  const text = record.why[ply];
  return typeof text === "string" && text.trim().length > 0 ? text : null;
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
    explainMove([...guideMoves], ply)
  );
}

const EXPLANATIONS_PATH = "content/lessons/explanations.json";
const EXPLANATIONS_FALLBACK_PATH = "content/lessons/explanations";
let explanationsPromise: Promise<ExplanationsContent> | null = null;

async function tryFetchJson(url: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    return "offline";
  }
  if (!response.ok) return null;
  try {
    return (await response.json()) as unknown;
  } catch {
    return "invalid";
  }
}

/**
 * Loads authored explanations once (module memo). Tries the canonical .json URL
 * first (served by the dev/preview content middleware or a host rewrite), then
 * the extensionless runtime asset; any failure/offline miss returns empty content
 * so callers fall back to explainMove geometry.
 */
export function loadExplanations(baseHref?: string): Promise<ExplanationsContent> {
  if (!explanationsPromise) {
    const base =
      baseHref ??
      (typeof document !== "undefined" ? document.baseURI : "http://localhost/");
    explanationsPromise = (async () => {
      const settle = (content: ExplanationsContent): ExplanationsContent => {
        // Failures/empty results must not be memoized for the whole session.
        if (Object.keys(content.lines).length === 0) {
          explanationsPromise = null;
        }
        return content;
      };
      const primary = await tryFetchJson(new URL(EXPLANATIONS_PATH, base).href);
      if (primary !== null && primary !== "invalid" && primary !== "offline") {
        return settle(readExplanations(primary));
      }
      if (primary === "offline") return settle(emptyExplanations());
      const fallback = await tryFetchJson(
        new URL(EXPLANATIONS_FALLBACK_PATH, base).href,
      );
      if (
        fallback !== null &&
        fallback !== "invalid" &&
        fallback !== "offline"
      ) {
        return settle(readExplanations(fallback));
      }
      return settle(emptyExplanations());
    })();
  }
  return explanationsPromise;
}

export function clearExplanationsCacheForTests(): void {
  explanationsPromise = null;
}

export const mainLines: MainLinesContent = readMainLines(
  rawMainLines as unknown,
  repertoire,
);
