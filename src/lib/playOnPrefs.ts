import { getMetaValue, setMetaValue } from "./storage";

export type PlayOnDifficulty = "easy" | "hard" | "human";

/** Meta key holding the Play on opponent strength. Meta only; progress is untouched. */
export const PLAY_ON_DIFFICULTY_KEY = "playOnDifficulty";

/** Meta key set after the human-like opponent files are stored in Cache Storage. */
export const PLAY_ON_HUMAN_DOWNLOADED_KEY = "playOnHumanDownloaded";

/** Default Play on strength: Easy (1500 Elo). */
export const PLAY_ON_DEFAULT_DIFFICULTY: PlayOnDifficulty = "easy";

/** Same-tab notification event fired after a successful write. */
export const PLAY_ON_PREFS_EVENT = "play-on-prefs-changed";

/** Opponent Elo shown in Settings and passed to the engine as UCI_Elo / to Maia. */
export const PLAY_ON_ELO = {
  easy: 1500,
  hard: 1900,
  human: 1500,
} as const;

/** Search time for Play on engine moves (`go movetime 500`). */
export const PLAY_ON_MOVE_MS = 500;

/** Search time for the evaluation bar (`go movetime 300`). */
export const EVAL_MOVE_MS = 300;

/** Cache Storage bucket for the opt-in human-like opponent (never the precache). */
export const MAIA_CACHE_NAME = "opening-trainer-maia-v1";

/**
 * Hosted Maia-2 rapid int8-fp16 model (CSSLab MIT weights, converted copy).
 * Served as a GitHub Release asset, outside the app repo, precache and main caps.
 */
export const MAIA_MODEL_URL =
  "https://github.com/DustinFelderhoff/opening-trainer/releases/download/maia-2-v1/maia2-rapid.int8-fp16.onnx";
export const MAIA_MODEL_BYTES = 27_391_018;
export const MAIA_WASM_BYTES = 14_239_897;
export const MAIA_DOWNLOAD_BYTES = MAIA_MODEL_BYTES + MAIA_WASM_BYTES;

/** Emitted lazy runtime assets (outside the precache). */
export const MAIA_WORKER_PATH = "assets/maia/worker.mjs";
export const MAIA_WASM_PATH = "assets/maia/ort-wasm-simd-threaded.wasm";

/** Timeouts for the human-like opponent worker. */
export const MAIA_MOVE_TIMEOUT_MS = 4000;
export const MAIA_INIT_TIMEOUT_MS = 15000;

/** Deadline for one opponent dispatch, and for the Easy retry after a stuck call. */
export const PLAY_ON_REPLY_TIMEOUT_MS = 16000;
export const PLAY_ON_RETRY_TIMEOUT_MS = 6000;

export function isPlayOnDifficulty(value: unknown): value is PlayOnDifficulty {
  return value === "easy" || value === "hard" || value === "human";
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

/** Reads whether the opt-in human-like download finished; failed reads are false. */
export async function readPlayOnHumanDownloaded(): Promise<boolean> {
  try {
    return (await getMetaValue(PLAY_ON_HUMAN_DOWNLOADED_KEY)) === "1";
  } catch {
    return false;
  }
}

/** True when this browser has the pieces the human-like opponent needs. */
export function humanOpponentSupported(): boolean {
  try {
    return (
      typeof WebAssembly !== "undefined" &&
      typeof Worker !== "undefined" &&
      typeof caches !== "undefined" &&
      typeof fetch === "function"
    );
  } catch {
    return false;
  }
}

/**
 * Effective opponent actually played: Human-like needs a completed download and
 * browser support, otherwise the game falls back to Easy (Stockfish 1500).
 */
export function effectivePlayOnDifficulty(
  difficulty: PlayOnDifficulty,
  humanReady: boolean,
  supported: boolean = humanOpponentSupported(),
): PlayOnDifficulty {
  if (difficulty === "human" && !(humanReady && supported)) return "easy";
  return difficulty;
}

/** Resolves a bundled runtime asset relative to the app base URL. */
export function maiaAssetUrl(path: string): string {
  const base =
    typeof document !== "undefined" ? document.baseURI : "http://localhost/";
  return new URL(path, base).href;
}

/**
 * True only when the downloaded flag is set and both cached files are present.
 * Does not create or fetch anything.
 */
export async function isMaiaDownloaded(): Promise<boolean> {
  if (!(await readPlayOnHumanDownloaded())) return false;
  if (typeof caches === "undefined") return false;
  try {
    const cache = await caches.open(MAIA_CACHE_NAME);
    const [model, wasm] = await Promise.all([
      cache.match(MAIA_MODEL_URL),
      cache.match(maiaAssetUrl(MAIA_WASM_PATH)),
    ]);
    return Boolean(model && wasm);
  } catch {
    return false;
  }
}

function dispatchPlayOnPrefs(detail: {
  difficulty: PlayOnDifficulty;
  humanReady: boolean;
}): void {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      typeof CustomEvent === "function"
        ? new CustomEvent(PLAY_ON_PREFS_EVENT, { detail })
        : Object.assign(new Event(PLAY_ON_PREFS_EVENT), { detail }),
    );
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
  const humanReady = await readPlayOnHumanDownloaded();
  dispatchPlayOnPrefs({ difficulty: value, humanReady });
}

/**
 * Persists the human-like download flag (set after Cache Storage write, cleared
 * on Remove) and notifies mounted consumers with the current strength.
 */
export async function writePlayOnHumanDownloaded(
  downloaded: boolean,
): Promise<void> {
  await setMetaValue(PLAY_ON_HUMAN_DOWNLOADED_KEY, downloaded ? "1" : "");
  const difficulty = await readPlayOnDifficulty();
  dispatchPlayOnPrefs({ difficulty, humanReady: downloaded });
}
