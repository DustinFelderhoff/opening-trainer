import { repertoire } from "../data";
import {
  loadLondonContent,
  type LondonContent,
  type LondonContentResult,
} from "./londonContent";
import { planLondonMigration } from "./londonMigration";
import {
  londonCardId,
  londonDueNodeIds,
  londonNewNodeId,
  londonNextNodeId,
} from "./londonSrs";
import {
  legacyLondonLineIds,
  dueLineIds,
  unintroducedLineIds,
} from "./progress";
import { saveProgress } from "./storage";
import type { ProgressData } from "./types";

export interface LondonTodayInfo {
  due: string[];
  nextNodeId: string | null;
  t: string | null;
  a: boolean;
  l: string | null;
}

export interface LondonSyncResult {
  progress: ProgressData;
  base: ProgressData;
  changed: boolean;
  info: LondonTodayInfo;
  offline: boolean;
  error: boolean;
}

export interface LondonSyncDeps {
  load?: () => Promise<LondonContentResult>;
  save?: (data: ProgressData) => Promise<void>;
  /** Latest snapshot from the caller; checked before planning and saving. */
  getCurrent?: () => ProgressData;
}

export function allDueAreLondonCards(
  allDue: readonly string[],
  dueNodeIds: readonly string[],
): boolean {
  const londonIds = new Set(dueNodeIds.map(londonCardId));
  return (
    allDue.length > 0 &&
    allDue.length === londonIds.size &&
    allDue.every((id) => londonIds.has(id))
  );
}

export function computeLondonTodayInfo(
  progress: ProgressData,
  tree: LondonContent["tree"] | null | undefined,
  today: string,
): LondonTodayInfo {
  const due = londonDueNodeIds(progress, today, tree);
  const nextNew = londonNewNodeId(progress, tree);
  const allDue = dueLineIds(repertoire, progress, today);
  const pool =
    nextNew !== null &&
    allDue.length === 0 &&
    unintroducedLineIds(repertoire, progress).length === 0;
  const allDueLondon = allDueAreLondonCards(allDue, due);
  return {
    due,
    nextNodeId: londonNextNodeId(progress, tree),
    t: pool ? nextNew : null,
    a: allDueLondon,
    l: pool ? nextNew : allDueLondon ? "" : null,
  };
}

/**
 * Lazy validated-tree reconcile: plans migration from the latest snapshot,
 * saves atomically once, then reports Today's due/new London info. Never
 * saves on invalid tree, no-op, or when the caller's snapshot changed; a save
 * failure returns the base snapshot unchanged and flags `error`.
 */
export async function syncLondon(
  progress: ProgressData,
  today: string,
  deps: LondonSyncDeps = {},
): Promise<LondonSyncResult> {
  const load = deps.load ?? (() => loadLondonContent());
  const save = deps.save ?? saveProgress;
  const current = () => deps.getCurrent?.() ?? progress;
  const infoFor = (base: ProgressData, tree: LondonContent["tree"] | null | undefined) =>
    computeLondonTodayInfo(base, tree, today);
  const base0 = current();
  const legacy = legacyLondonLineIds(repertoire);
  const hasLondon = Object.keys({
    ...base0.cards,
    ...base0.introduced,
  }).some((key) => key.startsWith("london:") || legacy.includes(key));
  if (!hasLondon) {
    return {
      progress: base0,
      base: base0,
      changed: false,
      info: {
        due: [],
        nextNodeId: null,
        t: null,
        a: false,
        l: null,
      },
      offline: false,
      error: false,
    };
  }
  let loaded: LondonContentResult;
  try {
    loaded = await load();
  } catch {
    const base = current();
    return {
      progress: base,
      base,
      changed: false,
      info: infoFor(base, null),
      offline: true,
      error: false,
    };
  }
  if (!loaded.ok) {
    const base = current();
    return {
      progress: base,
      base,
      changed: false,
      info: infoFor(base, null),
      offline: loaded.offline,
      error: false,
    };
  }
  const tree = loaded.content.tree;
  if (Array.isArray(tree.legacyLines)) {
    repertoire.l = tree.legacyLines.map((line) => line.lineId);
  } else {
    repertoire.l = [];
  }
  let base = current();
  let plan = planLondonMigration(base, tree);
  if (plan.changed) {
    const latest = current();
    if (latest !== base) {
      base = latest;
      plan = planLondonMigration(base, tree);
    }
    if (plan.changed) {
      if (current() !== base) {
        return {
          progress: base,
          base,
          changed: false,
          info: infoFor(base, tree),
          offline: false,
          error: false,
        };
      }
      try {
        await save(plan.progress);
      } catch {
        return {
          progress: base,
          base,
          changed: false,
          info: infoFor(base, tree),
          offline: false,
          error: true,
        };
      }
    }
  }
  const next = plan.changed ? plan.progress : base;
  return {
    progress: next,
    base,
    changed: plan.changed,
    info: infoFor(next, tree),
    offline: false,
    error: false,
  };
}
