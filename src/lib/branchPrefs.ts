import { normalizeDepth } from "./branchDrill";
import { getMetaValue, setMetaValue } from "./storage";

const KEY = "branchDepth";

/** Saved practice depth (last move number); missing or invalid reads give the default. */
export async function readBranchDepth(): Promise<number> {
  try {
    return normalizeDepth(await getMetaValue(KEY));
  } catch {
    return normalizeDepth(undefined);
  }
}

/** Saves the depth in the meta store only; never touches progress data. */
export async function writeBranchDepth(depth: number): Promise<void> {
  await setMetaValue(KEY, normalizeDepth(depth));
}
