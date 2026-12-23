import {
  decodePuzzlePack,
  type DecodedPuzzlePack,
  type PuzzleChunkManifestEntry,
  type PuzzleRecord,
} from "./codec";
import type { BandId } from "./types";

const PACK_CACHE = "opening-trainer-packs-v1";
const PACK_PATH = "content/packs/puzzles/";

export class PuzzleLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PuzzleLoadError";
  }
}

export function packUrl(fileName: string, baseHref?: string): string {
  const base =
    baseHref ??
    (typeof document !== "undefined" ? document.baseURI : "http://localhost/");
  return new URL(`${PACK_PATH}${fileName}`, base).href;
}

async function fetchPackBytes(url: string): Promise<Uint8Array> {
  let cache: Cache | null = null;
  try {
    if (typeof caches !== "undefined") {
      cache = await caches.open(PACK_CACHE);
    }
  } catch {
    cache = null;
  }
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) return new Uint8Array(await hit.arrayBuffer());
    } catch {
      // Ignore cache read failures and fall back to the network.
    }
  }
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new PuzzleLoadError(
      "Couldn't load puzzles. Check your connection and try again.",
    );
  }
  if (!response.ok) {
    throw new PuzzleLoadError(
      `Couldn't load puzzles (HTTP ${response.status}). Try again.`,
    );
  }
  const copy = cache ? response.clone() : null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (cache && copy) {
    try {
      await cache.put(url, copy);
    } catch {
      // Cache Storage may be unavailable (private mode / quota); bytes still loaded.
    }
  }
  return bytes;
}

const coreMemory = new Map<string, Promise<DecodedPuzzlePack>>();

export function loadCorePack(baseHref?: string): Promise<DecodedPuzzlePack> {
  const url = packUrl("core.lpk", baseHref);
  const existing = coreMemory.get(url);
  if (existing) return existing;
  const promise = fetchPackBytes(url).then((bytes) => {
    try {
      const pack = decodePuzzlePack(bytes);
      if (pack.packType !== "puzzle-core") {
        throw new PuzzleLoadError("Puzzle core pack is invalid.");
      }
      return pack;
    } catch (error) {
      throw error instanceof PuzzleLoadError
        ? error
        : new PuzzleLoadError("Couldn't read the puzzle core pack.");
    }
  });
  promise.catch(() => coreMemory.delete(url));
  coreMemory.set(url, promise);
  return promise;
}

const chunkMemory = new Map<string, Promise<DecodedPuzzlePack>>();

export function chunkFileName(entry: Pick<PuzzleChunkManifestEntry, "base" | "band">): string {
  return `${entry.base}__${entry.band}.lpk`;
}

export function loadChunkPack(
  entry: Pick<PuzzleChunkManifestEntry, "base" | "band" | "key">,
  baseHref?: string,
): Promise<DecodedPuzzlePack> {
  const url = packUrl(chunkFileName(entry), baseHref);
  const existing = chunkMemory.get(url);
  if (existing) return existing;
  const promise = fetchPackBytes(url).then((bytes) => {
    try {
      return decodePuzzlePack(bytes);
    } catch {
      throw new PuzzleLoadError("Couldn't read this puzzle area. Try again.");
    }
  });
  promise.catch(() => chunkMemory.delete(url));
  chunkMemory.set(url, promise);
  return promise;
}

export function clearPuzzleMemoryCacheForTests(): void {
  coreMemory.clear();
  chunkMemory.clear();
}

export function daysSinceEpoch(today: string): number {
  const [year, month, day] = today.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

/** P10 POTD selection: core.puzzles[k] with k = daysSinceEpoch % dailyCount. */
export function selectPuzzleOfDayRecord(
  corePack: DecodedPuzzlePack,
  today: string,
): PuzzleRecord {
  const count = corePack.dailyCount ?? corePack.puzzles.length;
  if (count <= 0 || corePack.puzzles.length === 0) {
    throw new Error("Puzzle core pack is empty.");
  }
  const k = ((daysSinceEpoch(today) % count) + count) % count;
  return corePack.puzzles[k % corePack.puzzles.length];
}

export type PuzzleFocusFilter =
  | "all"
  | "london"
  | "caro-kann"
  | "middlegame-tactics"
  | "opening_pawn_move"
  | "missed_mate"
  | "hanging_pawn"
  | "hanging_piece"
  | "allowed_fork"
  | "allowed_pin"
  | "king_safety"
  | "missed_capture"
  | "own-game"
  | "crush";

export const PUZZLE_FOCUS_FILTERS: ReadonlyArray<{
  id: PuzzleFocusFilter;
  label: string;
  chunkBase?: string;
  focusOnly?: string;
}> = [
  { id: "all", label: "All" },
  { id: "london", label: "London", chunkBase: "london" },
  { id: "caro-kann", label: "Caro-Kann", chunkBase: "caro-kann" },
  { id: "middlegame-tactics", label: "Middlegame tactics", focusOnly: "middlegame-tactics" },
  { id: "missed_mate", label: "Missed mate", chunkBase: "missed_mate" },
  { id: "hanging_pawn", label: "Hanging pawn", chunkBase: "hanging_pawn" },
  { id: "hanging_piece", label: "Hanging piece", chunkBase: "hanging_piece" },
  { id: "allowed_fork", label: "Allowed fork", chunkBase: "allowed_fork" },
  { id: "allowed_pin", label: "Allowed pin", chunkBase: "allowed_pin" },
  { id: "king_safety", label: "King safety", chunkBase: "king_safety" },
  { id: "missed_capture", label: "Missed capture", chunkBase: "missed_capture" },
  { id: "opening_pawn_move", label: "Opening pawn move", chunkBase: "opening_pawn_move" },
  { id: "own-game", label: "My games" },
  { id: "crush", label: "Crush" },
];

/** Focus filters shown in the Puzzles tab Filters disclosure. Crush and My games are
 * separate modes of the Puzzles tab, not focus chips. */
export const PUZZLE_FOCUS_CHIPS: ReadonlyArray<{
  id: PuzzleFocusFilter;
  label: string;
}> = PUZZLE_FOCUS_FILTERS.filter(
  (filter) => filter.id !== "own-game" && filter.id !== "crush",
).map(({ id, label }) => ({ id, label }));

const FOCUS_LABELS: Record<string, string> = Object.fromEntries(
  PUZZLE_FOCUS_FILTERS.map((filter) => [filter.id, filter.label]),
);

export function puzzleFocusLabel(value: string): string {
  return FOCUS_LABELS[value] ?? value.replace(/_/g, " ");
}

/** Active filter criteria shown on the Filters disclosure: the band is always chosen,
 * and a non-"All" focus adds a second criterion. */
export function activePuzzleFilterCount(focus: PuzzleFocusFilter): number {
  return focus === "all" ? 1 : 2;
}

/** Visible row text and accessible button name for a puzzle list row. Both strings are
 * identical (and start with the action) so the accessible name includes the visible label
 * text (WCAG 2.5.3 Label in Name). */
export function puzzleRowLabels(
  puzzle: Pick<PuzzleRecord, "rating" | "focus" | "themes">,
): { visible: string; accessible: string } {
  const focus = puzzleFocusLabel(puzzle.focus);
  const themes = puzzle.themes.join(", ");
  const label = themes
    ? `Solve puzzle ${puzzle.rating}, ${focus}, ${themes}`
    : `Solve puzzle ${puzzle.rating}, ${focus}`;
  return { visible: label, accessible: label };
}

export function manifestEntriesForFilter(
  corePack: DecodedPuzzlePack,
  band: string,
  focus: PuzzleFocusFilter,
): PuzzleChunkManifestEntry[] {
  const manifest = corePack.manifest ?? [];
  const filter = PUZZLE_FOCUS_FILTERS.find((f) => f.id === focus);
  if (!filter) return [];
  if (focus === "own-game" || focus === "crush") return [];
  if (filter.chunkBase) {
    return manifest.filter(
      (entry) => entry.band === band && entry.base === filter.chunkBase,
    );
  }
  // "all" and "middlegame-tactics" scan every chunk in the selected band.
  return manifest.filter((entry) => entry.band === band);
}

/** Upper bound of a set size (max 5) for a band/focus, excluding the POTD. */
export function plannedSetCapacity(
  corePack: DecodedPuzzlePack,
  band: string,
  focus: PuzzleFocusFilter,
  exclude?: Pick<PuzzleRecord, "band" | "focus"> | null,
): number {
  let pool = manifestEntriesForFilter(corePack, band, focus).reduce(
    (sum, entry) => sum + (entry.count ?? 0),
    0,
  );
  if (
    exclude &&
    exclude.band === band &&
    (focus === "all" || exclude.focus === focus)
  ) {
    pool -= 1;
  }
  return Math.min(5, Math.max(0, pool));
}

export interface PuzzlesNextLabelInput {
  count: number;
  isPotd: boolean;
  hasNext: boolean;
}

/**
 * Primary next-button label in the puzzle player: multi-puzzle sets walk with
 * "Next puzzle" then offer "Another set" in place; a single POTD offers
 * "Practice more in this band"; single non-POTD puzzles have no next action.
 */
export function puzzlesNextLabel({
  count,
  isPotd,
  hasNext,
}: PuzzlesNextLabelInput): string | null {
  if (count > 1) return hasNext ? "Next puzzle" : "Another set";
  return isPotd ? "Practice more in this band" : null;
}

export interface TodaySetTarget {
  differs: boolean;
  band: BandId;
  focus: PuzzleFocusFilter;
  buttonLabel: "Start set from these filters" | "Start puzzle set";
}

/** Today's set card target: visible filters when changed, planned pair otherwise. */
export function todaySetTarget(input: {
  band: BandId;
  focus: PuzzleFocusFilter;
  plannedBand: BandId;
  plannedFocus: PuzzleFocusFilter;
}): TodaySetTarget {
  const differs =
    input.band !== input.plannedBand || input.focus !== input.plannedFocus;
  return {
    differs,
    band: differs ? input.band : input.plannedBand,
    focus: differs ? input.focus : input.plannedFocus,
    buttonLabel: differs ? "Start set from these filters" : "Start puzzle set",
  };
}

export async function loadPuzzlesForFilter(
  corePack: DecodedPuzzlePack,
  band: string,
  focus: PuzzleFocusFilter,
  baseHref?: string,
): Promise<PuzzleRecord[]> {
  if (focus === "own-game" || focus === "crush") return [];
  const entries = manifestEntriesForFilter(corePack, band, focus);
  if (entries.length === 0) return [];
  const decoded = await Promise.all(
    entries.map((entry) => loadChunkPack(entry, baseHref)),
  );
  const puzzles = decoded.flatMap((pack) => pack.puzzles);
  const filter = PUZZLE_FOCUS_FILTERS.find((f) => f.id === focus);
  if (filter?.focusOnly) {
    return puzzles.filter((puzzle) => puzzle.focus === filter.focusOnly);
  }
  if (focus === "london" || focus === "caro-kann") {
    return puzzles.filter((puzzle) => puzzle.focus === focus);
  }
  return puzzles;
}


