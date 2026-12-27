import {
  runEngineLines,
  runEngineReply,
  type BranchRun,
  type EngineLine,
} from "./branchDrill";

/** Opponent strength once the book ends. */
export const ENGINE_ELO = 1500;
/** Candidate moves the engine reports for grading, and the fixed search depth. */
export const ENGINE_LINES = 6;
export const ENGINE_DEPTH = 12;

export interface EngineApi {
  playMove(
    fen: string,
    options: { elo: number; signal?: AbortSignal },
  ): Promise<string>;
  analyseLines(
    fen: string,
    options: { multiPv: number; depth: number; signal?: AbortSignal },
  ): Promise<{ lines: EngineLine[] }>;
  dispose(): void;
}

/** Loads the lazy engine session (runtime-cached chunk; starts its worker on first use). */
export async function loadEngineApi(): Promise<EngineApi> {
  const module = await import("./engineSession");
  return {
    playMove: (fen, options) => module.playMove(fen, options),
    analyseLines: (fen, options) => module.analyseLines(fen, options),
    dispose: () => module.dispose(),
  };
}

/**
 * Moves an off-book run forward by one engine step: Black's reply (as a ~1500
 * opponent), then the candidate moves used to grade the learner. Any engine
 * failure ends the run with `engineError` set so the board never hangs.
 */
export async function engineAdvance(
  run: BranchRun,
  api: EngineApi,
  signal?: AbortSignal,
): Promise<BranchRun> {
  try {
    let current = run;
    if (current.phase === "reply" && current.engine) {
      const uci = await api.playMove(current.fen, { elo: ENGINE_ELO, signal });
      current = runEngineReply(current, uci);
    }
    if (current.phase === "think") {
      const result = await api.analyseLines(current.fen, {
        multiPv: ENGINE_LINES,
        depth: ENGINE_DEPTH,
        signal,
      });
      current = runEngineLines(current, result.lines);
    }
    return current;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return { ...run, phase: "done", engineError: true };
  }
}
