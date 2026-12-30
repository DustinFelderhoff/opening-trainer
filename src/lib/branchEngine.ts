import {
  makeSlip,
  runEngineLines,
  runEngineReply,
  type BranchRun,
  type EngineLine,
} from "./branchDrill";
import { withTimeout } from "./moveTimeout";
import type { OpeningSide } from "./openingSpec";
import type { PlayOnDifficulty } from "./playOnPrefs";

/** Opponent strength once the book ends: a club player, or a weaker one who slips more often. */
export const ENGINE_ELOS = { club: 1500, weaker: 1320 } as const;
export type Opponent = keyof typeof ENGINE_ELOS;
export const ENGINE_ELO = ENGINE_ELOS.club;
/** Candidate moves the engine reports for grading, and the fixed search depth. */
export const ENGINE_LINES = 6;
export const ENGINE_DEPTH = 12;
/** Bounds for a reply / analysis request, and the Easy retry after a stuck reply. */
export const ENGINE_REPLY_TIMEOUT_MS = 18000;
export const ENGINE_REPLY_RETRY_TIMEOUT_MS = 6000;
export const ENGINE_LINES_TIMEOUT_MS = 22000;
/** Last-resort bound for the whole board step, including lazy engine loading. */
export const ENGINE_BOARD_TIMEOUT_MS = 30000;

export interface PlayOnOpponentOptions {
  difficulty: PlayOnDifficulty;
  humanReady?: boolean;
}

export interface EngineApi {
  playMove(
    fen: string,
    options: { elo: number; signal?: AbortSignal },
  ): Promise<string>;
  /** Optional Play on dispatch (Maia when Human-like is ready, fallback Easy). */
  playOpponentMove?(
    fen: string,
    options: PlayOnOpponentOptions & { signal?: AbortSignal },
  ): Promise<string>;
  analyseLines(
    fen: string,
    options: { multiPv: number; depth: number; signal?: AbortSignal },
  ): Promise<{ lines: EngineLine[] }>;
  dispose(): void;
}

/** Loads the lazy engine session (runtime-cached chunk; starts its worker on first use). */
export async function loadEngineApi(): Promise<EngineApi> {
  const [module, opponent] = await Promise.all([
    import("./engineSession"),
    import("./playOnOpponent"),
  ]);
  return {
    playMove: (fen, options) => module.playMove(fen, options),
    playOpponentMove: (fen, options) =>
      opponent.playOnMove(fen, options, {
        engineMove: (position, moveOptions) => module.playMove(position, moveOptions),
        loadMaia: () => import("./maiaSession"),
      }),
    analyseLines: (fen, options) => module.analyseLines(fen, options),
    dispose: () => module.dispose(),
  };
}

/**
 * Moves an off-book run forward by one engine step: the opponent's reply (at
 * the chosen strength), then the candidate moves used to grade the learner. A
 * reply that costs the opponent a lot of win chance is kept as a slip. Any
 * engine failure ends the run with `engineError` set so the board never hangs.
 */
export async function engineAdvance(
  run: BranchRun,
  api: EngineApi,
  signal?: AbortSignal,
  elo: number = ENGINE_ELO,
  playOn?: PlayOnOpponentOptions,
): Promise<BranchRun> {
  try {
    let current = run;
    let before: EngineLine[] | null = null;
    let fenBefore = run.fen;
    let uci = "";
    let learnerSide: OpeningSide = "white";
    if (current.phase === "reply" && current.engine) {
      before = (
        await withTimeout(
          () => api.analyseLines(current.fen, { multiPv: 1, depth: ENGINE_DEPTH, signal }),
          ENGINE_LINES_TIMEOUT_MS,
          signal,
        )
      ).lines;
      fenBefore = current.fen;
      // The opponent is to move here, so the learner has the other colour.
      learnerSide = current.fen.split(" ")[1] === "w" ? "black" : "white";
      const reply = () =>
        playOn?.difficulty === "human" && api.playOpponentMove
          ? api.playOpponentMove(current.fen, {
              difficulty: playOn.difficulty,
              humanReady: playOn.humanReady,
              signal,
            })
          : api.playMove(current.fen, { elo, signal });
      try {
        uci = await withTimeout(reply, ENGINE_REPLY_TIMEOUT_MS, signal);
      } catch (error) {
        if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
        // A stuck Play on dispatch still gets an Easy reply from the plain engine.
        uci = await withTimeout(
          () => api.playMove(current.fen, { elo: ENGINE_ELOS.club, signal }),
          ENGINE_REPLY_RETRY_TIMEOUT_MS,
          signal,
        );
      }
      current = runEngineReply(current, uci);
    }
    if (current.phase === "think") {
      const result = await withTimeout(
        () =>
          api.analyseLines(current.fen, {
            multiPv: ENGINE_LINES,
            depth: ENGINE_DEPTH,
            signal,
          }),
        ENGINE_LINES_TIMEOUT_MS,
        signal,
      );
      const slip = before ? makeSlip(fenBefore, uci, before, result.lines, learnerSide) : null;
      current = runEngineLines(current, result.lines, slip);
    }
    return current;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return { ...run, phase: "done", engineError: true };
  }
}
