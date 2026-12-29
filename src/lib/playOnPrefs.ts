import { getMetaValue, setMetaValue } from "./storage";

export type PlayOnDifficulty = "easy" | "hard";

/** Meta key holding the Play on opponent strength. Meta only; progress is untouched. */
export const PLAY_ON_DIFFICULTY_KEY = "playOnDifficulty";

/** Default Play on strength: Easy (1500 Elo). */
export const PLAY_ON_DEFAULT_DIFFICULTY: PlayOnDifficulty = "easy";

/** Same-tab notification event fired after a successful write. */
export const PLAY_ON_PREFS_EVENT = "play-on-prefs-changed";

/** Opponent Elo shown in Settings and passed to the engine as UCI_Elo. */
export const PLAY_ON_ELO = {
  easy: 1500,
  hard: 1900,
} as const;

/** Search time for Play on engine moves (`go movetime 500`). */
export const PLAY_ON_MOVE_MS = 500;

/** Search time for the evaluation bar (`go movetime 300`). */
export const EVAL_MOVE_MS = 300;

export function isPlayOnDifficulty(value: unknown): value is PlayOnDifficulty {
  return value === "easy" || value === "hard";
}

/** Reads the saved Play on strength; missing, invalid or failed reads use Easy. */
export async function readPlayOnDifficulty(): Promise<PlayOnDifficulty> {
  try {
    const value = await getMetaValue(PLAY_ON_DIFFICULTY_KEY);
    return isPlayOnDifficulty(value) ? value : PLAY_ON_DEFAULT_DIFFICULTY;
  } catch {
    return PLAY_ON_DEFAULT_DIFFICULTY;
  }
}

/**
 * Persists the Play on strength in the meta store only and notifies mounted
 * lazy consumers in this tab. Rejects when storage cannot be written.
 */
export async function writePlayOnDifficulty(
  difficulty: PlayOnDifficulty,
): Promise<void> {
  const value: PlayOnDifficulty = isPlayOnDifficulty(difficulty)
    ? difficulty
    : PLAY_ON_DEFAULT_DIFFICULTY;
  await setMetaValue(PLAY_ON_DIFFICULTY_KEY, value);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    const detail = { difficulty: value };
    window.dispatchEvent(
      typeof CustomEvent === "function"
        ? new CustomEvent(PLAY_ON_PREFS_EVENT, { detail })
        : Object.assign(new Event(PLAY_ON_PREFS_EVENT), { detail }),
    );
  }
}
