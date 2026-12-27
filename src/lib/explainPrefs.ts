import { getMetaValue, setMetaValue } from "./storage";

export type ExplainPrefKey = "explainOpeningLessons" | "explainPuzzlesCrush" | "showEvalBar";

export const EXPLAIN_DEFAULTS = {
  explainOpeningLessons: true,
  explainPuzzlesCrush: false,
  showEvalBar: false,
} as const;

export const EXPLAIN_PREFS_EVENT = "explain-prefs-changed";

export const EXPLAIN_PREF_KEYS: readonly ExplainPrefKey[] = [
  "explainOpeningLessons",
  "explainPuzzlesCrush",
  "showEvalBar",
];

/** Reads a saved explanation preference; missing, invalid or failed reads use the default. */
export async function readExplainPref(key: ExplainPrefKey): Promise<boolean> {
  try {
    const value = await getMetaValue(key);
    return typeof value === "boolean" ? value : EXPLAIN_DEFAULTS[key];
  } catch {
    return EXPLAIN_DEFAULTS[key];
  }
}

/**
 * Persists a boolean explanation preference in the meta store only and notifies
 * mounted lazy features in this tab. Rejects when storage cannot be written.
 */
export async function writeExplainPref(
  key: ExplainPrefKey,
  value: boolean,
): Promise<void> {
  await setMetaValue(key, value);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    const detail = { key, value };
    window.dispatchEvent(
      typeof CustomEvent === "function"
        ? new CustomEvent(EXPLAIN_PREFS_EVENT, { detail })
        : Object.assign(new Event(EXPLAIN_PREFS_EVENT), { detail }),
    );
  }
}
