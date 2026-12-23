import {
  loadLondonContent,
  type LondonContent,
  type LondonContentResult,
} from "./londonContent";
import { planLondonMigration } from "./londonMigration";
import {
  londonDueNodeIds,
  londonNextNodeId,
} from "./londonSrs";
import { saveProgress } from "./storage";
import type { ProgressData } from "./types";

export interface LondonTodayInfo {
  due: string[];
  nextNodeId: string | null;
}

export interface LondonSyncResult {
  progress: ProgressData;
  changed: boolean;
  info: LondonTodayInfo;
  offline: boolean;
  error: boolean;
}

export interface LondonSyncDeps {
  load?: () => Promise<LondonContentResult>;
  save?: (data: ProgressData) => Promise<void>;
}

export function computeLondonTodayInfo(
  progress: ProgressData,
  tree: LondonContent["tree"] | null | undefined,
  today: string,
): LondonTodayInfo {
  return {
    due: londonDueNodeIds(progress, today),
    nextNodeId: londonNextNodeId(progress, tree),
  };
}

/**
 * Lazy validated-tree reconcile: plans migration, saves atomically once, then
 * reports Today's due/new London info. Never saves on invalid tree or no-op;
 * a save failure returns the original progress and flags `error`.
 */
export async function syncLondon(
  progress: ProgressData,
  today: string,
  deps: LondonSyncDeps = {},
): Promise<LondonSyncResult> {
  const load = deps.load ?? (() => loadLondonContent());
  const save = deps.save ?? saveProgress;
  let loaded: LondonContentResult;
  try {
    loaded = await load();
  } catch {
    return {
      progress,
      changed: false,
      info: computeLondonTodayInfo(progress, null, today),
      offline: true,
      error: false,
    };
  }
  if (!loaded.ok) {
    return {
      progress,
      changed: false,
      info: computeLondonTodayInfo(progress, null, today),
      offline: loaded.offline,
      error: false,
    };
  }
  const tree = loaded.content?.tree;
  const plan = planLondonMigration(progress, tree);
  let next = progress;
  if (plan.changed) {
    try {
      await save(plan.progress);
      next = plan.progress;
    } catch {
      return {
        progress,
        changed: false,
        info: computeLondonTodayInfo(progress, tree, today),
        offline: false,
        error: true,
      };
    }
  }
  return {
    progress: next,
    changed: plan.changed,
    info: computeLondonTodayInfo(next, tree, today),
    offline: false,
    error: false,
  };
}
