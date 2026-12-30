import { withTimeout } from "./moveTimeout";
import {
  MAIA_MOVE_TIMEOUT_MS,
  PLAY_ON_ELO,
  PLAY_ON_MOVE_MS,
  PLAY_ON_REPLY_TIMEOUT_MS,
  PLAY_ON_RETRY_TIMEOUT_MS,
  effectivePlayOnDifficulty,
  humanOpponentSupported,
  readPlayOnHumanDownloaded,
  type PlayOnDifficulty,
} from "./playOnPrefs";

/**
 * Pure Play on opponent dispatch: Easy/Hard use Stockfish at the saved Elo;
 * Human-like uses Maia once the download is ready, the browser supports it and
 * at least HUMAN_MIN_PLY plies have been played. Anything else falls back to
 * Stockfish Easy so the board never hangs.
 */

/** Maia-2's training skipped the opening; the first 10 plies use Stockfish/book. */
export const HUMAN_MIN_PLY = 10;

export interface PlayOnMoveOptions {
  difficulty?: PlayOnDifficulty;
  humanReady?: boolean;
  signal?: AbortSignal;
}

export interface MaiaMoveApi {
  maiaPlayMove(
    fen: string,
    elo: number,
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<string>;
}

export interface PlayOnDeps {
  engineMove: (
    fen: string,
    options: { elo: number; movetimeMs: number; signal?: AbortSignal },
  ) => Promise<string>;
  loadMaia: () => Promise<MaiaMoveApi>;
  humanSupported?: () => boolean;
  readHumanReady?: () => Promise<boolean>;
  readDifficulty?: () => Promise<PlayOnDifficulty>;
}

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function makeAbortError(): Error {
  const error = new Error("Play on request aborted.");
  error.name = "AbortError";
  return error;
}

/** Number of plies already played in a FEN (0 for the starting position). */
export function maiaPlyCount(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const turn = parts[1] === "b" ? "b" : "w";
  const parsed = Number.parseInt(parts[5] ?? "1", 10);
  const fullmove = Number.isFinite(parsed) && parsed > 1 ? Math.floor(parsed) : 1;
  return (fullmove - 1) * 2 + (turn === "b" ? 1 : 0);
}

/** True once the position is past the opening plies Maia did not train on. */
export function humanAllowedAtFen(fen: string): boolean {
  return maiaPlyCount(fen) >= HUMAN_MIN_PLY;
}

/**
 * Returns the UCI move for the Play on opponent, within a bounded time. A stuck
 * read, load or engine request falls back to one fresh Easy request (which also
 * clears a stale engine job), so the board always gets a reply or an error.
 * Rethrows AbortError only when the caller aborted.
 */
export async function playOnMove(
  fen: string,
  options: PlayOnMoveOptions,
  deps: PlayOnDeps,
): Promise<string> {
  const { signal } = options;
  if (signal?.aborted) throw makeAbortError();
  const engineEasy = (child?: AbortSignal) =>
    deps.engineMove(fen, {
      elo: PLAY_ON_ELO.easy,
      movetimeMs: PLAY_ON_MOVE_MS,
      signal: child ?? signal,
    });
  try {
    return await withTimeout(
      (child) => dispatchPlayOnMove(fen, options, deps, child),
      PLAY_ON_REPLY_TIMEOUT_MS,
      signal,
    );
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
    return withTimeout((child) => engineEasy(child), PLAY_ON_RETRY_TIMEOUT_MS, signal);
  }
}

async function dispatchPlayOnMove(
  fen: string,
  options: PlayOnMoveOptions,
  deps: PlayOnDeps,
  signal: AbortSignal | undefined,
): Promise<string> {
  const difficulty =
    options.difficulty ?? (deps.readDifficulty ? await deps.readDifficulty() : "easy");
  if (difficulty !== "human") {
    return deps.engineMove(fen, {
      elo: PLAY_ON_ELO[difficulty],
      movetimeMs: PLAY_ON_MOVE_MS,
      signal,
    });
  }

  const supported = (deps.humanSupported ?? humanOpponentSupported)();
  const humanReady =
    options.humanReady ??
    (await (deps.readHumanReady ?? readPlayOnHumanDownloaded)());
  const engineEasy = () =>
    deps.engineMove(fen, {
      elo: PLAY_ON_ELO.easy,
      movetimeMs: PLAY_ON_MOVE_MS,
      signal,
    });

  if (effectivePlayOnDifficulty("human", humanReady, supported) !== "human") {
    return engineEasy();
  }
  if (!humanAllowedAtFen(fen)) {
    return deps.engineMove(fen, {
      elo: PLAY_ON_ELO.human,
      movetimeMs: PLAY_ON_MOVE_MS,
      signal,
    });
  }

  try {
    const maia = await deps.loadMaia();
    const uci = await maia.maiaPlayMove(fen, PLAY_ON_ELO.human, {
      signal,
      timeoutMs: MAIA_MOVE_TIMEOUT_MS,
    });
    if (signal?.aborted) throw makeAbortError();
    if (typeof uci !== "string" || !UCI_RE.test(uci.trim())) {
      throw new Error("Human-like opponent returned no move.");
    }
    return uci.trim();
  } catch (error) {
    if (signal?.aborted) throw error;
    return engineEasy();
  }
}
