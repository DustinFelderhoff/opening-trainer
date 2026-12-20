// Shared checkpoint gate: the exact rules used BOTH by the Node validator
// (app/content/scripts/validate.mjs, with Stockfish in a child process) and by the
// app at load time (Stockfish lite-single in a Web Worker). Keep this file's
// constants and logic identical in both places; app-builder may import this module
// from app/src via a relative path (it has no Node-only imports).
//
// A checkpoint passes the gate only when:
//   1. its FEN, options and answer are legal (chess.js), and
//   2. the answer is engine-acceptable: solver-POV score(answer) is within
//      GATE_ACCEPT_TOLERANCE_CP of the best of the four options, and
//   3. every distractor is clearly worse: solver-POV score(distractor) is at least
//      GATE_DISTRACTOR_GAP_CP below the answer.
// Anything that fails is hidden by the app and fails validate.mjs.
//
// Engine budget: Stockfish 17.1 lite-single, one search per option position,
// fixed depth GATE_DEPTH (no time-based limit so results are reproducible).
// Scores are from the side to move (the opponent, after the solver's option move)
// clamped to +/-1000 cp; mate for the solver = +1000, mate against = -1000.

import { Chess } from "chess.js";

export const GATE_LABEL = "stockfish-17.1-lite-single";
export const GATE_VERSION = 1;
export const GATE_DEPTH = 12;
export const GATE_ACCEPT_TOLERANCE_CP = 50;
export const GATE_DISTRACTOR_GAP_CP = 150;
export const GATE_CLAMP_CP = 1000;

/** Identifies the cache namespace for gate results (engine + parameters). */
export const GATE_CACHE_VERSION = `${GATE_LABEL}|d${GATE_DEPTH}|tol${GATE_ACCEPT_TOLERANCE_CP}|gap${GATE_DISTRACTOR_GAP_CP}|v${GATE_VERSION}`;

export function clampCp(cp) {
  return Math.max(-GATE_CLAMP_CP, Math.min(GATE_CLAMP_CP, cp));
}

/**
 * Converts an engine score from the opponent's (side-to-move) point of view into
 * the solver's point of view in centipawns, clamped to +/-1000.
 */
export function solverScoreFromEngine(score) {
  if (!score) return 0;
  if (score.type === "mate") {
    // Mate value > 0: the side to move (opponent) mates the solver.
    return score.value > 0 ? -GATE_CLAMP_CP : GATE_CLAMP_CP;
  }
  return clampCp(-score.value);
}

/** Solver-POV score for a terminal position after the solver's move, or null if play continues. */
export function terminalSolverScore(chess) {
  if (chess.isCheckmate()) return GATE_CLAMP_CP; // opponent to move is checkmated
  if (chess.isStalemate() || chess.isDraw()) return 0;
  return null;
}

function fnv1a32(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Hash of the parts of a checkpoint the gate result depends on. Cache key =
 * GATE_CACHE_VERSION + "|" + gateHash(checkpoint). Changing an unrelated prompt or
 * explanation does not invalidate the gate result.
 */
export function gateHash(checkpoint) {
  const options = [...(checkpoint.options ?? [])].sort();
  return fnv1a32(JSON.stringify({ fen: checkpoint.fen, options, answer: checkpoint.answer }));
}

/**
 * Runs the gate for one checkpoint.
 * @param {object} checkpoint content record from checkpoints.json
 * @param {(fen: string) => Promise<{type: "cp"|"mate", value: number}>} evaluate
 *        engine evaluation of `fen` for the side to move at GATE_DEPTH (one line)
 * @returns {Promise<{id: string, passed: boolean, scores: Record<string, number|null>,
 *          best: number|null, answerScore: number|null, failures: string[]}>}
 */
export async function gateCheckpoint(checkpoint, evaluate) {
  const id = checkpoint.id;
  const failures = [];
  const scores = {};
  let chess;
  try {
    chess = new Chess(checkpoint.fen);
  } catch (error) {
    return { id, passed: false, scores, best: null, answerScore: null, failures: [`illegal FEN: ${error.message}`] };
  }
  const legal = new Set(chess.moves().map((san) => san));
  const options = Array.isArray(checkpoint.options) ? checkpoint.options : [];
  if (options.length !== 4 || new Set(options).size !== 4) {
    failures.push("options must be 4 distinct moves");
  }
  if (!options.includes(checkpoint.answer)) failures.push("answer is not among options");
  for (const san of options) {
    if (!legal.has(san)) {
      failures.push(`option not legal: ${san}`);
      scores[san] = null;
      continue;
    }
    const board = new Chess(checkpoint.fen);
    board.move(san);
    const terminal = terminalSolverScore(board);
    if (terminal !== null) {
      scores[san] = terminal;
      continue;
    }
    try {
      const raw = await evaluate(board.fen());
      scores[san] = solverScoreFromEngine(raw);
    } catch (error) {
      failures.push(`engine failed on ${san}: ${error.message}`);
      scores[san] = null;
    }
  }
  const values = options.map((san) => scores[san]).filter((value) => typeof value === "number");
  const best = values.length > 0 ? Math.max(...values) : null;
  const answerScore = scores[checkpoint.answer] ?? null;
  if (typeof answerScore === "number" && best !== null) {
    if (answerScore < best - GATE_ACCEPT_TOLERANCE_CP) {
      failures.push(
        `answer ${checkpoint.answer} (${answerScore}) is not engine-acceptable vs best ${best}`,
      );
    }
    for (const san of options) {
      if (san === checkpoint.answer) continue;
      const score = scores[san];
      if (typeof score !== "number") continue;
      if (score > answerScore - GATE_DISTRACTOR_GAP_CP) {
        failures.push(
          `distractor ${san} (${score}) is not clearly worse than answer (${answerScore} - ${GATE_DISTRACTOR_GAP_CP})`,
        );
      }
    }
  }
  return { id, passed: failures.length === 0, scores, best, answerScore, failures };
}

/** True when a cached result can be reused for this checkpoint. */
export function gateResultReusable(checkpoint, cache) {
  const entry = cache?.results?.[checkpoint.id];
  return (
    cache?.cacheVersion === GATE_CACHE_VERSION &&
    entry?.hash === gateHash(checkpoint) &&
    typeof entry?.passed === "boolean"
  );
}
