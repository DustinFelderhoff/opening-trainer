import { openingCompletion, type OpeningCompletion } from "./openingCompletion";
import type { ProgressData } from "./types";

/**
 * Loads every opening's tree lazily and counts learned/solid positions per opening.
 * The tree loader is a lazy runtime-cached chunk, so it is only imported dynamically.
 */
export async function computeOpeningCompletion(
  progress: ProgressData,
): Promise<OpeningCompletion[]> {
  const loaded = await import("./londonOpeningPosition").then((module) =>
    module.loadAllOpeningTrees(),
  );
  return loaded.map(({ spec, tree }) =>
    openingCompletion(spec, Object.keys(tree.nodes), progress.cards),
  );
}
