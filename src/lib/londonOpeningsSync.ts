import { repertoire } from "../data";
import { loadLondonContent, type LondonContentResult, type LondonTree } from "./londonContent";
import { teachingSequence } from "./londonTree";
import { OPENING_SPECS, cardIdFor, type OpeningSpec } from "./openingSpec";
import { dueLineIds, legacyLondonLineIds } from "./progress";
import { saveProgress } from "./storage";
import type { ProgressData } from "./types";

// The file name keeps "london" so the build caches this chunk for offline use with the rest.

export interface OpeningsSyncResult {
  progress: ProgressData;
  base: ProgressData;
  changed: boolean;
  /** Card id of Today's next new position, "" when positions are due, or null. */
  next: string | null;
  error: boolean;
}

export interface OpeningsSyncDeps {
  load?: (spec: OpeningSpec) => Promise<LondonContentResult>;
  save?: (data: ProgressData) => Promise<void>;
  /** Latest snapshot from the caller; checked before saving. */
  getCurrent?: () => ProgressData;
}

function startsWithPrefix(id: string, spec: OpeningSpec): boolean {
  return id.startsWith(`${spec.cardPrefix}:`);
}

/** Removes cards and introductions for positions this opening's tree no longer has. */
export function pruneStaleCards(
  progress: ProgressData,
  spec: OpeningSpec,
  tree: LondonTree,
): ProgressData {
  const stale = (id: string) =>
    startsWithPrefix(id, spec) && !tree.nodes[id.slice(spec.cardPrefix.length + 1)];
  const cardIds = Object.keys(progress.cards ?? {}).filter(stale);
  const introducedIds = Object.keys(progress.introduced ?? {}).filter(stale);
  if (cardIds.length === 0 && introducedIds.length === 0) return progress;
  const cards = { ...progress.cards };
  const introduced = { ...progress.introduced };
  for (const id of cardIds) delete cards[id];
  for (const id of introducedIds) delete introduced[id];
  return { ...progress, cards, introduced };
}

/** Removes cards of the retired line list (every opening now has a tree). */
export function pruneRetiredLines(progress: ProgressData): ProgressData {
  const retired = new Set(legacyLondonLineIds(repertoire));
  const cardIds = Object.keys(progress.cards ?? {}).filter((id) => retired.has(id));
  const introducedIds = Object.keys(progress.introduced ?? {}).filter((id) => retired.has(id));
  if (cardIds.length === 0 && introducedIds.length === 0) return progress;
  const cards = { ...progress.cards };
  const introduced = { ...progress.introduced };
  for (const id of cardIds) delete cards[id];
  for (const id of introducedIds) delete introduced[id];
  return { ...progress, cards, introduced };
}

/** Next position (in teaching order) with no card or introduction yet. */
export function nextNewCardId(
  progress: ProgressData,
  spec: OpeningSpec,
  tree: LondonTree,
): string | null {
  const node = teachingSequence(tree).find((candidate) => {
    const id = cardIdFor(spec, candidate.id);
    return !progress.cards?.[id] && !progress.introduced?.[id];
  });
  return node ? cardIdFor(spec, node.id) : null;
}

/**
 * Loads each opening (lazily, in order), drops saved positions that are no longer in a tree, then
 * reports Today's next new position: the first opening that still has one, once nothing is due.
 */
export async function syncOpenings(
  progress: ProgressData,
  today: string,
  deps: OpeningsSyncDeps = {},
): Promise<OpeningsSyncResult> {
  const load = deps.load ?? ((spec) => loadLondonContent(undefined, spec));
  const save = deps.save ?? saveProgress;
  const current = () => deps.getCurrent?.() ?? progress;
  const base = current();

  let working = pruneRetiredLines(base);
  const trees = new Map<string, LondonTree>();
  let nextNew: { spec: OpeningSpec; tree: LondonTree } | null = null;
  for (const spec of OPENING_SPECS) {
    const hasCards = [...Object.keys(working.cards ?? {}), ...Object.keys(working.introduced ?? {})].some(
      (id) => startsWithPrefix(id, spec),
    );
    // An opening without saved positions is only loaded while Today still needs a new one.
    if (!hasCards && nextNew !== null) continue;
    let loaded: LondonContentResult;
    try {
      loaded = await load(spec);
    } catch {
      continue;
    }
    if (!loaded.ok) continue;
    trees.set(spec.id, loaded.content.tree);
    working = pruneStaleCards(working, spec, loaded.content.tree);
    if (nextNew === null && nextNewCardId(working, spec, loaded.content.tree)) {
      nextNew = { spec, tree: loaded.content.tree };
    }
  }

  let changed = working !== base;
  let error = false;
  if (changed) {
    if (current() !== base) {
      changed = false;
      working = base;
    } else {
      try {
        await save(working);
      } catch {
        changed = false;
        working = base;
        error = true;
      }
    }
  }

  const allDue = dueLineIds(repertoire, working, today);
  let next: string | null = null;
  if (allDue.length > 0) next = "";
  else if (nextNew) next = nextNewCardId(working, nextNew.spec, nextNew.tree);
  return { progress: working, base, changed, next, error };
}
