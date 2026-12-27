import { normalizeDepth } from "./branchDrill";
import { getMetaValue, setMetaValue } from "./storage";

const DEPTH_KEY = "branchDepth";
const OPPONENT_KEY = "branchOpponent";

export type BranchOpponent = "club" | "weaker";

export function normalizeOpponent(value: unknown): BranchOpponent {
  return value === "weaker" ? "weaker" : "club";
}

/** Saved practice depth (last move number); missing or invalid reads give the default. */
export async function readBranchDepth(): Promise<number> {
  try {
    return normalizeDepth(await getMetaValue(DEPTH_KEY));
  } catch {
    return normalizeDepth(undefined);
  }
}

/** Saves the depth in the meta store only; never touches progress data. */
export async function writeBranchDepth(depth: number): Promise<void> {
  await setMetaValue(DEPTH_KEY, normalizeDepth(depth));
}

/** Saved opponent strength once the book ends; missing or invalid reads give "club". */
export async function readBranchOpponent(): Promise<BranchOpponent> {
  try {
    return normalizeOpponent(await getMetaValue(OPPONENT_KEY));
  } catch {
    return "club";
  }
}

export async function writeBranchOpponent(value: BranchOpponent): Promise<void> {
  await setMetaValue(OPPONENT_KEY, normalizeOpponent(value));
}
