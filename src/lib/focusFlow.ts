import {
  CARO_KANN_LINE_IDS,
  FOCUS_PUZZLES_PER_SET,
  GAMES_FOCUS_UNAVAILABLE_REASON,
  LONDON_LINE_IDS,
} from "../data/focusPaths";
import type { DecodedPuzzlePack } from "./codec";
import type { CoachPack } from "./coachPack";
import type { MainLinesContent } from "./lessonContent";
import { knownLineIds } from "./progress";
import type { BandId, OpeningLine, Repertoire } from "./types";

export type FocusId = "london" | "caro-kann" | "tactics" | "games";
export type FocusNodeKind = "learn" | "drill" | "puzzles" | "puzzle" | "opening";
export type FocusPuzzleFocus = "london" | "caro-kann" | "middlegame-tactics";

export interface FocusNode {
  id: string;
  kind: FocusNodeKind;
  title: string;
  lineId?: string;
  /** "opening" nodes: the opening and the position of its tree the trainer starts on. */
  openingId?: string;
  positionId?: string;
  puzzleId?: string;
  puzzleFocus?: FocusPuzzleFocus;
  coachPuzzleId?: string;
}

export interface FocusUnit {
  id: string;
  title: string;
  mainLine?: boolean;
  nodes: FocusNode[];
}

export interface FocusPath {
  id: FocusId;
  title: string;
  subtitle: string;
  units: FocusUnit[];
  available: boolean;
  unavailableReason?: string;
}

export const FOCUS_ORDER: readonly FocusId[] = [
  "london",
  "caro-kann",
  "tactics",
  "games",
];

export interface BuildFocusPathsInput {
  repertoire: Repertoire;
  band: BandId;
  coachPack?: CoachPack | null;
  mainLines?: MainLinesContent | null;
  /** Loaded opening trees; an opening path is built from its tree's families when present. */
  trees?: Partial<Record<"london" | "caro-kann", FocusTree | null>>;
}

/** The part of an opening tree the focus path needs. */
export interface FocusTree {
  families: ReadonlyArray<{
    id: string;
    label: string;
    firstMove: string;
    rootNode: string;
    teachingOrder?: number;
  }>;
}

function focusMainLineId(
  mainLines: MainLinesContent | null | undefined,
  focusId: string,
  lineIds: readonly string[],
): string | null {
  if (!mainLines || mainLines.openings.length === 0) return null;
  const family =
    mainLines.openings.find((opening) =>
      opening.lineIds.some((lineId) => lineIds.includes(lineId)),
    ) ??
    mainLines.openings.find(
      (opening) =>
        opening.id === focusId || opening.id.startsWith(`${focusId}-`),
    );
  return family?.mainLineId ?? null;
}

/** Main line first, then the remaining lines in their existing order. */
export function orderLinesForFocus(
  lineIds: readonly string[],
  mainLineId: string | null | undefined,
): string[] {
  if (!mainLineId || !lineIds.includes(mainLineId)) return [...lineIds];
  return [mainLineId, ...lineIds.filter((lineId) => lineId !== mainLineId)];
}

/**
 * Line ids for an opening focus: the curated prefix ids that exist in the
 * repertoire (in stored order), then every remaining repertoire line whose id
 * belongs to that opening, so the path covers the full repertoire. When
 * mainLines is supplied, the opening's main line is moved first.
 */
export function focusLineIds(
  repertoire: Repertoire,
  focusId: "london" | "caro-kann",
  mainLines?: MainLinesContent | null,
): string[] {
  const curated = focusId === "london" ? LONDON_LINE_IDS : CARO_KANN_LINE_IDS;
  const known = knownLineIds(repertoire);
  const openings = repertoire.openings.filter((line) => known.has(line.id));
  const seen = new Set<string>();
  const lineIds: string[] = [];
  for (const lineId of curated) {
    if (known.has(lineId) && !seen.has(lineId)) {
      seen.add(lineId);
      lineIds.push(lineId);
    }
  }
  for (const line of openings) {
    if (!seen.has(line.id) && line.id.includes(focusId)) {
      seen.add(line.id);
      lineIds.push(line.id);
    }
  }
  return orderLinesForFocus(
    lineIds,
    focusMainLineId(mainLines, focusId, lineIds),
  );
}

function buildOpeningPath(
  id: "london" | "caro-kann",
  title: string,
  subtitle: string,
  openingLabel: string,
  repertoire: Repertoire,
  mainLines?: MainLinesContent | null,
  tree?: FocusTree | null,
): FocusPath {
  if (tree && tree.families.length > 0) {
    // Built from the opening's Lichess-line tree: one unit per family, then the puzzles unit.
    const families = [...tree.families].sort(
      (a, b) => (a.teachingOrder ?? 999) - (b.teachingOrder ?? 999),
    );
    const units: FocusUnit[] = families.map((family, index) => ({
      id: `${id}:u${index + 1}`,
      title: `Unit ${index + 1} · ${family.label}`,
      mainLine: index === 0,
      nodes: [
        {
          id: `${id}:u${index + 1}:opening:${family.id}`,
          kind: "opening" as const,
          title: `Practise: ${family.label}`,
          openingId: id,
          positionId: family.rootNode,
        },
      ],
    }));
    units.push({
      id: `${id}:u${families.length + 1}`,
      title: `Unit ${families.length + 1} · Puzzles`,
      nodes: [
        {
          id: `${id}:puzzles`,
          kind: "puzzles",
          title: `Puzzles: ${openingLabel} set`,
          puzzleFocus: id,
        },
      ],
    });
    return { id, title, subtitle, units, available: true };
  }
  const byId = new Map<string, OpeningLine>(
    repertoire.openings.map((line) => [line.id, line] as const),
  );
  const orderedIds = focusLineIds(repertoire, id, mainLines);
  const mainLineId = focusMainLineId(mainLines, id, orderedIds);
  const lines = orderedIds
    .map((lineId) => byId.get(lineId))
    .filter((line): line is OpeningLine => line !== undefined);
  if (lines.length === 0) {
    return {
      id,
      title,
      subtitle,
      units: [],
      available: false,
      unavailableReason: `${openingLabel} practice now lives on Today and Openings.`,
    };
  }
  const units: FocusUnit[] = lines.map((line, index) => {
    const unitIndex = index + 1;
    return {
      id: `${id}:u${unitIndex}`,
      title: `Unit ${unitIndex} · ${line.name}`,
      mainLine: line.id === mainLineId,
      nodes: [
        {
          id: `${id}:u${unitIndex}:learn:${line.id}`,
          kind: "learn",
          title: `Learn: ${line.name}`,
          lineId: line.id,
        },
        {
          id: `${id}:u${unitIndex}:drill:${line.id}`,
          kind: "drill",
          title: `Drill: ${line.name}`,
          lineId: line.id,
        },
      ],
    };
  });
  const puzzleUnitIndex = lines.length + 1;
  units.push({
    id: `${id}:u${puzzleUnitIndex}`,
    title: `Unit ${puzzleUnitIndex} · Puzzles`,
    nodes: [
      {
        // Collision-proof against old saved per-unit `${id}:uK:puzzles` ids.
        id: `${id}:puzzles`,
        kind: "puzzles",
        title: `Puzzles: ${openingLabel} set`,
        puzzleFocus: id,
      },
    ],
  });
  return { id, title, subtitle, units, available: true };
}

function buildTacticsPath(): FocusPath {
  // One continuous unit: completing the set keeps offering fresh sets in place.
  return {
    id: "tactics",
    title: "Tactics",
    subtitle: `${FOCUS_PUZZLES_PER_SET}-puzzle sets at your planned band`,
    units: [
      {
        id: "tactics:u1",
        title: "Unit 1 · Tactics basics",
        nodes: [
          {
            id: "tactics:u1:puzzles",
            kind: "puzzles",
            title: "Tactics set 1",
            puzzleFocus: "middlegame-tactics",
          },
        ],
      },
    ],
    available: true,
  };
}

function buildGamesPath(coachPack: CoachPack | null | undefined): FocusPath {
  const nodes: FocusNode[] = [];
  const seen = new Set<string>();
  const sourcePuzzles = [
    ...(coachPack?.puzzles ?? []),
    ...(coachPack?.crushPuzzles ?? []),
  ];
  for (const puzzle of sourcePuzzles) {
    if (!puzzle || typeof puzzle.id !== "string" || puzzle.id.length === 0) {
      continue;
    }
    const nodeId = `games:puzzle:${puzzle.id}`;
    if (seen.has(nodeId)) continue;
    seen.add(nodeId);
    const title =
      typeof puzzle.title === "string" && puzzle.title.trim().length > 0
        ? puzzle.title.trim()
        : "Your game puzzle";
    nodes.push({
      id: nodeId,
      kind: "puzzle",
      title,
      coachPuzzleId: puzzle.id,
    });
  }
  if (nodes.length === 0) {
    return {
      id: "games",
      title: "Your games",
      subtitle: "Puzzles from your analysed Chess.com games",
      units: [],
      available: false,
      unavailableReason: GAMES_FOCUS_UNAVAILABLE_REASON,
    };
  }
  return {
    id: "games",
    title: "Your games",
    subtitle: "Puzzles from your analysed Chess.com games",
    units: [
      {
        id: "games:u1",
        title: "Unit 1 · Your games",
        nodes,
      },
    ],
    available: true,
  };
}

/** Builds the four Focus flow paths in display order: London, Caro-Kann, Tactics, Games. */
export function buildFocusPaths({
  repertoire,
  coachPack = null,
  mainLines = null,
  trees = {},
}: BuildFocusPathsInput): FocusPath[] {
  return [
    buildOpeningPath(
      "london",
      "London System",
      "White repertoire · lessons, drills and puzzles",
      "London",
      repertoire,
      mainLines,
      trees.london,
    ),
    buildOpeningPath(
      "caro-kann",
      "Caro-Kann Defense",
      "Black repertoire · lessons, drills and puzzles",
      "Caro-Kann",
      repertoire,
      mainLines,
      trees["caro-kann"],
    ),
    buildTacticsPath(),
    buildGamesPath(coachPack),
  ];
}

/** Flattens a path's nodes in unit order. */
export function focusPathNodes(path: FocusPath): FocusNode[] {
  return path.units.flatMap((unit) => unit.nodes);
}

export interface FocusPuzzleCandidate {
  id: string;
  rating: number | null;
}

/**
 * Extracts the 1-based unit number from a node id like "tactics:u3:puzzles".
 * The trailing opening puzzles node ("london:puzzles") has no unit segment and
 * therefore returns null (and slicePuzzlesForUnit treats it as the full pool).
 */
export function focusNodeUnitIndex(nodeId: string): number | null {
  const match = /:u(\d+):/.exec(nodeId);
  if (!match) return null;
  const unitIndex = Number(match[1]);
  return Number.isInteger(unitIndex) && unitIndex >= 1 ? unitIndex : null;
}

/**
 * Deterministically partitions the candidate pool by rating then id into
 * `unitCount` slices and returns the slice for the node's unit, so different
 * units draw distinct puzzles before any attempts diversify the pool. Falls back
 * to the full sorted pool when the unit cannot be parsed or its slice is empty.
 */
export function slicePuzzlesForUnit<T extends FocusPuzzleCandidate>(
  puzzles: readonly T[],
  nodeId: string,
  unitCount: number,
): T[] {
  const sorted = [...puzzles].sort((a, b) => {
    const ratingA =
      typeof a.rating === "number" && Number.isFinite(a.rating)
        ? a.rating
        : Number.POSITIVE_INFINITY;
    const ratingB =
      typeof b.rating === "number" && Number.isFinite(b.rating)
        ? b.rating
        : Number.POSITIVE_INFINITY;
    if (ratingA !== ratingB) return ratingA - ratingB;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const unitIndex = focusNodeUnitIndex(nodeId);
  if (unitIndex === null || unitCount <= 1 || unitIndex > unitCount) {
    return sorted;
  }
  const start = Math.floor(((unitIndex - 1) * sorted.length) / unitCount);
  const end = Math.floor((unitIndex * sorted.length) / unitCount);
  const slice = sorted.slice(start, end);
  return slice.length > 0 ? slice : sorted;
}

export interface FocusSetProgress {
  nodeId: string;
  ids: string[];
  index: number;
}

export interface FocusProgressEntry {
  completed: string[];
  updatedAt?: string;
  setProgress?: FocusSetProgress;
}

export interface FocusFlowState {
  version: 1;
  lastFocus: FocusId | null;
  focuses: Partial<Record<FocusId, FocusProgressEntry>>;
}

/**
 * Saved puzzle set position only when it belongs to `nodeId`; stale progress
 * from an old/other node id is ignored (never resumed).
 */
export function focusSetProgressFor(
  state: FocusFlowState,
  focusId: FocusId,
  nodeId: string,
): FocusSetProgress | undefined {
  const saved = state.focuses[focusId]?.setProgress;
  return saved && saved.nodeId === nodeId ? saved : undefined;
}

/** Saves the active puzzle set position for a focus path (additive optional field). */
export function saveFocusSetProgress(
  state: FocusFlowState,
  focusId: FocusId,
  progress: FocusSetProgress,
): FocusFlowState {
  const entry = state.focuses[focusId];
  return {
    ...state,
    focuses: {
      ...state.focuses,
      [focusId]: {
        ...(entry ?? { completed: [] }),
        setProgress: {
          nodeId: progress.nodeId,
          ids: [...progress.ids],
          index: progress.index,
        },
      },
    },
  };
}

/** Real puzzle count for a focus in a band from the packed manifest. */
function focusPoolCount(
  corePack: DecodedPuzzlePack | null | undefined,
  band: BandId,
  focusId: FocusId,
): number | undefined {
  if (!corePack?.manifest || focusId === "games") return undefined;
  return corePack.manifest
    .filter(
      (entry) =>
        entry.band === band &&
        (focusId === "london"
          ? entry.base === "london"
          : focusId === "caro-kann"
            ? entry.base === "caro-kann"
            : entry.base !== "london" && entry.base !== "caro-kann"),
    )
    .reduce((sum, entry) => sum + entry.count, 0);
}

/** Set size label for the slices produced by `slicePuzzlesForUnit` + `pickPuzzleSet`. */
function focusSetLabel(pool: number | undefined, units: number): string {
  if (!pool || pool <= 0) return "puzzle sets";
  const count = Math.max(1, units);
  const low = Math.floor(pool / count);
  const min = low > 0 ? Math.min(FOCUS_PUZZLES_PER_SET, low) : 1;
  const max = Math.min(
    FOCUS_PUZZLES_PER_SET,
    low > 0 ? Math.ceil(pool / count) : pool,
  );
  return min === max ? `${min}-puzzle sets` : `${min}-${max}-puzzle sets`;
}

/** Honest picker card subtitle based on the band's usable puzzle pool. */
export function focusSubtitle(
  path: FocusPath,
  band: BandId,
  corePack: DecodedPuzzlePack | null | undefined,
): string {
  if (path.id === "tactics") {
    return `${FOCUS_PUZZLES_PER_SET}-puzzle sets at your planned band`;
  }
  if (path.id === "london" || path.id === "caro-kann") {
    const label = focusSetLabel(focusPoolCount(corePack, band, path.id), 1);
    return `${path.id === "london" ? "White" : "Black"} repertoire · lessons, drills and ${label}`;
  }
  return path.subtitle;
}

export function emptyFocusFlowState(): FocusFlowState {
  return { version: 1, lastFocus: null, focuses: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function isFocusId(value: unknown): value is FocusId {
  return typeof value === "string" && (FOCUS_ORDER as readonly string[]).includes(value);
}

export function isNodeComplete(
  state: FocusFlowState,
  focusId: FocusId,
  nodeId: string,
): boolean {
  return state.focuses[focusId]?.completed.includes(nodeId) ?? false;
}

/** Marks a node complete; returns the same state when it was already complete. */
export function completeFocusNode(
  state: FocusFlowState,
  focusId: FocusId,
  nodeId: string,
  nowIso: string = new Date().toISOString(),
): FocusFlowState {
  const entry = state.focuses[focusId];
  if (entry?.completed.includes(nodeId)) {
    return state;
  }
  const completed = [...(entry?.completed ?? []), nodeId];
  return {
    ...state,
    focuses: {
      ...state.focuses,
      [focusId]: { completed, updatedAt: nowIso },
    },
  };
}

/** Records the focus the learner is currently following. */
export function selectFocus(state: FocusFlowState, focusId: FocusId): FocusFlowState {
  if (state.lastFocus === focusId) {
    return state;
  }
  return { ...state, lastFocus: focusId };
}

/** First node in path order that is not complete yet, or null when the path is done. */
export function nextFocusNode(
  path: FocusPath,
  state: FocusFlowState,
): FocusNode | null {
  const completed = new Set(state.focuses[path.id]?.completed ?? []);
  for (const node of focusPathNodes(path)) {
    if (!completed.has(node.id)) return node;
  }
  return null;
}

/**
 * First node in path order after `nodeId` that is not complete, wrapping around
 * to any earlier incomplete node; null when every node is complete.
 */
export function nextFocusNodeAfter(
  state: FocusFlowState,
  path: FocusPath,
  nodeId: string,
): FocusNode | null {
  const nodes = focusPathNodes(path);
  if (nodes.length === 0) return null;
  const completed = new Set(state.focuses[path.id]?.completed ?? []);
  const current = nodes.findIndex((node) => node.id === nodeId);
  for (let offset = 1; offset <= nodes.length; offset += 1) {
    const node = nodes[(current + offset) % nodes.length];
    if (!completed.has(node.id)) return node;
  }
  return null;
}

/** Counts completed nodes that still exist in the path. */
export function focusPathProgress(
  path: FocusPath,
  state: FocusFlowState,
): { done: number; total: number } {
  const nodes = focusPathNodes(path);
  const completed = new Set(state.focuses[path.id]?.completed ?? []);
  let done = 0;
  for (const node of nodes) {
    if (completed.has(node.id)) done += 1;
  }
  return { done, total: nodes.length };
}

/** The saved focus path when it exists and is available, else null (picker). */
export function pickCurrentFocus(
  state: FocusFlowState,
  paths: readonly FocusPath[],
): FocusPath | null {
  if (!state.lastFocus) return null;
  const path = paths.find((candidate) => candidate.id === state.lastFocus);
  if (!path || !path.available) return null;
  return path;
}

/** Lenient validation of a persisted FocusFlowState; never throws. */
export function readFocusFlowState(value: unknown): FocusFlowState {
  if (!isRecord(value) || value.version !== 1) {
    return emptyFocusFlowState();
  }
  const lastFocus = isFocusId(value.lastFocus) ? value.lastFocus : null;
  const focuses: Partial<Record<FocusId, FocusProgressEntry>> = {};
  if (isRecord(value.focuses)) {
    for (const focusId of FOCUS_ORDER) {
      const raw = value.focuses[focusId];
      if (!isRecord(raw) || !Array.isArray(raw.completed)) continue;
      const completed: string[] = [];
      for (const nodeId of raw.completed) {
        if (isText(nodeId) && !completed.includes(nodeId)) {
          completed.push(nodeId);
        }
      }
      const entry: FocusProgressEntry = { completed };
      if (isText(raw.updatedAt)) entry.updatedAt = raw.updatedAt;
      const setProgress = raw.setProgress;
      if (
        isRecord(setProgress) &&
        isText(setProgress.nodeId) &&
        Array.isArray(setProgress.ids) &&
        setProgress.ids.length > 0 &&
        setProgress.ids.every(isText) &&
        typeof setProgress.index === "number" &&
        Number.isInteger(setProgress.index) &&
        setProgress.index >= 0 &&
        setProgress.index < setProgress.ids.length
      ) {
        entry.setProgress = {
          nodeId: setProgress.nodeId,
          ids: [...setProgress.ids],
          index: setProgress.index,
        };
      }
      focuses[focusId] = entry;
    }
  }
  return { version: 1, lastFocus, focuses };
}
