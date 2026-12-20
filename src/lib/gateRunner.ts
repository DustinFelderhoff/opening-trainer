import { ensureEngine } from "./engine";
import {
  emptyGateCache,
  gateCheckpoint,
  gateHash,
  gateResultReusable,
  GATE_BUDGET_MS,
  GATE_CACHE_VERSION,
  type CheckpointGateCache,
  type CheckpointRecord,
  type EngineScore,
  type GateCacheEntry,
} from "./checkpointGate";

export interface RunGateOptions {
  evaluate?: (fen: string) => Promise<EngineScore>;
  budgetMs?: number;
  onUpdate?: (cache: CheckpointGateCache) => void;
  now?: () => string;
}

export interface RunGateResult {
  cache: CheckpointGateCache;
  ran: number;
  skipped: number;
  engineLoadMs: number | null;
  stoppedByBudget: boolean;
}

function normalizeCache(cache: CheckpointGateCache | null | undefined): CheckpointGateCache {
  if (!cache || cache.cacheVersion !== GATE_CACHE_VERSION) {
    return emptyGateCache();
  }
  return {
    cacheVersion: GATE_CACHE_VERSION,
    results: { ...cache.results },
  };
}

/**
 * Verifies checkpoints not already covered by a reusable cache entry. Stops
 * scheduling new work after `budgetMs` and leaves unverified entries uncached
 * so they stay hidden without poisoning future attempts.
 */
export async function runCheckpointGate(
  checkpoints: CheckpointRecord[],
  existing: CheckpointGateCache | null | undefined,
  options: RunGateOptions = {},
): Promise<RunGateResult> {
  const cache = normalizeCache(existing);
  const budgetMs = options.budgetMs ?? GATE_BUDGET_MS;
  const now = options.now ?? (() => new Date().toISOString());
  const started = performance.now();
  let evaluate = options.evaluate;
  let engineLoadMs: number | null = null;
  let ran = 0;
  let skipped = 0;
  let stoppedByBudget = false;

  for (const checkpoint of checkpoints) {
    if (gateResultReusable(checkpoint, cache)) {
      skipped += 1;
      continue;
    }
    if (performance.now() - started >= budgetMs) {
      stoppedByBudget = true;
      break;
    }
    if (!evaluate) {
      const engine = await ensureEngine();
      engineLoadMs = engine.loadMs;
      evaluate = (fen) => engine.engine.evaluate(fen);
    }
    let budgetHit = false;
    const evalWithBudget = async (fen: string): Promise<EngineScore> => {
      if (performance.now() - started >= budgetMs) {
        budgetHit = true;
        throw new Error("Gate time budget exceeded.");
      }
      return evaluate!(fen);
    };
    const result = await gateCheckpoint(checkpoint, evalWithBudget);
    if (budgetHit) {
      stoppedByBudget = true;
      break;
    }
    const entry: GateCacheEntry = {
      hash: gateHash(checkpoint),
      passed: result.passed,
      scores: result.scores,
      checkedAt: now(),
      ...(result.failures.length > 0 ? { failures: result.failures } : {}),
    };
    cache.results[checkpoint.id] = entry;
    ran += 1;
    options.onUpdate?.({
      cacheVersion: cache.cacheVersion,
      results: { ...cache.results },
    });
  }
  return { cache, ran, skipped, engineLoadMs, stoppedByBudget };
}
