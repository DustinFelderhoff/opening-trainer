// @ts-nocheck
// Single source of truth for every threshold and engine setting.
// Documented in work/coach/SCHEMA.md and echoed into summary.json / coach-pack.json
// so results can always be re-interpreted when settings change.

export const ENGINE_LABEL =
  "Stockfish 17.1 lite-single (stockfish npm package, WASM, single-thread, NNUE built in)";

export const ANALYSIS_SETTINGS = {
  engine: ENGINE_LABEL,
  mainPassDepth: 14,
  mainPassMultiPv: 1,
  puzzlePassDepth: 16,
  puzzlePassMultiPv: 4,
  maxPuzzleSolutionPlies: 6,
  maxPvStoredPlies: 8,
  winPctModel:
    "50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1); cp clamped to +/-1000; mate = 100/0; terminal draw = 50",
  classification: {
    note: "A user move is classified by the WORSE of the win%-loss band and the cp-loss band. cpLoss is only computed when both before and after evals are centipawn (not mate/terminal) and both are clamped to +/-1000 cp.",
    winPctLoss: { inaccuracy: 5, mistake: 10, blunder: 20 },
    cpLoss: { inaccuracy: 60, mistake: 150, blunder: 300 },
  },
  puzzleGate: {
    note: "Puzzle emitted for a user mistake/blunder when the gap between the engine's best move and the move played is at least puzzleWinPctLoss win% OR puzzleCpLoss cp, the best move is unique enough, and the line validates in chess.js.",
    puzzleWinPctLoss: 12,
    puzzleCpLoss: 200,
    uniqueMinWinPctGap: 5,
    uniqueMinCpGap: 80,
    noteUniqueness:
      "Uniqueness compares the MultiPV=4 best line with the MultiPV=4 second line evaluated for the side to move: gap must be >= 5 win% OR >= 80 cp (clamped +/-1000). If only one legal move exists the position is skipped.",
  },
  phases: {
    opening: "moveNumber <= 10 (plies 1-20) and not endgame",
    endgame: "total non-pawn, non-king material on both sides <= 13 pawn units (queen=9, rook=5, minor=3)",
    middlegame: "everything else",
  },
  timePressure: {
    lowClockFractionOfInitial: 0.2,
    quickMoveSeconds: 3,
  },
  clock: {
    dailyCutoffInitialSeconds: 86400,
    note: "Clock/time-spent statistics are only computed for games whose initial time control is <= 86400 s. Chess.com daily games (e.g. time_control \"1/259200\") are excluded because PGN clock stamps there are not move think-time. secondsSpent = previous clock for that colour + increment - clock after the move (clamped >= 0).",
  },
  recurringWeaknessThreshold: {
    note: "A pattern is called recurring only when it appears at least minEvents times AND in at least minDistinctGames games of the analysed sample.",
    minEvents: 3,
    minDistinctGames: 2,
  },
};
