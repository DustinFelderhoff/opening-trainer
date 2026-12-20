import { Chess } from "chess.js";

export const GATE_LABEL = "stockfish-17.1-lite-single";
export const GATE_VERSION = 1;
export const GATE_DEPTH = 12;
export const GATE_ACCEPT_TOLERANCE_CP = 50;
export const GATE_DISTRACTOR_GAP_CP = 150;
export const GATE_CLAMP_CP = 1000;
export const GATE_BUDGET_MS = 20_000;
export const GATE_CACHE_VERSION = `${GATE_LABEL}|d${GATE_DEPTH}|tol${GATE_ACCEPT_TOLERANCE_CP}|gap${GATE_DISTRACTOR_GAP_CP}|v${GATE_VERSION}`;

export interface CheckpointRecord {
  id: string;
  lineId: string;
  lineName: string;
  eco: string;
  color: "white" | "black";
  ply: number;
  movesPrefix: string[];
  fen: string;
  prompt: string;
  options: string[];
  answer: string;
  explanation: string;
}

export interface EngineScore {
  type: "cp" | "mate";
  value: number;
}

export interface GateCheckpointResult {
  id: string;
  passed: boolean;
  scores: Record<string, number | null>;
  best: number | null;
  answerScore: number | null;
  failures: string[];
}

export interface GateCacheEntry {
  hash: string;
  passed: boolean;
  scores: Record<string, number | null>;
  checkedAt: string;
  failures?: string[];
}

export interface CheckpointGateCache {
  cacheVersion: string;
  results: Record<string, GateCacheEntry>;
}

export function emptyGateCache(): CheckpointGateCache {
  return { cacheVersion: GATE_CACHE_VERSION, results: {} };
}

export function clampCp(cp: number): number {
  return Math.max(-GATE_CLAMP_CP, Math.min(GATE_CLAMP_CP, cp));
}

export function solverScoreFromEngine(score: EngineScore): number {
  if (score.type === "mate") {
    return score.value > 0 ? -GATE_CLAMP_CP : GATE_CLAMP_CP;
  }
  return clampCp(-score.value);
}

export function terminalSolverScore(chess: Chess): number | null {
  if (chess.isCheckmate()) return GATE_CLAMP_CP;
  if (chess.isStalemate() || chess.isDraw()) return 0;
  return null;
}

function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function gateHash(checkpoint: CheckpointRecord): string {
  const options = [...(checkpoint.options ?? [])].sort();
  return fnv1a32(
    JSON.stringify({ fen: checkpoint.fen, options, answer: checkpoint.answer }),
  );
}

type Evaluate = (fen: string) => Promise<EngineScore>;

export async function gateCheckpoint(
  checkpoint: CheckpointRecord,
  evaluate: Evaluate,
): Promise<GateCheckpointResult> {
  const id = checkpoint.id;
  const failures: string[] = [];
  const scores: Record<string, number | null> = {};
  let chess: Chess;
  try {
    chess = new Chess(checkpoint.fen);
  } catch (error) {
    return {
      id,
      passed: false,
      scores,
      best: null,
      answerScore: null,
      failures: [`illegal FEN: ${error instanceof Error ? error.message : String(error)}`],
    };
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
      failures.push(
        `engine failed on ${san}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      scores[san] = null;
    }
  }
  const values = options
    .map((san) => scores[san])
    .filter((value): value is number => typeof value === "number");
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

export function gateResultReusable(
  checkpoint: CheckpointRecord,
  cache: CheckpointGateCache | null | undefined,
): boolean {
  const entry = cache?.results?.[checkpoint.id];
  return (
    cache?.cacheVersion === GATE_CACHE_VERSION &&
    entry?.hash === gateHash(checkpoint) &&
    typeof entry?.passed === "boolean"
  );
}

export function visibleCheckpointIds(
  checkpoints: CheckpointRecord[],
  cache: CheckpointGateCache | null | undefined,
): string[] {
  if (!cache || cache.cacheVersion !== GATE_CACHE_VERSION) return [];
  return checkpoints
    .filter((checkpoint) => {
      if (!gateResultReusable(checkpoint, cache)) return false;
      const entry = cache.results[checkpoint.id];
      return entry?.hash === gateHash(checkpoint) && entry.passed === true;
    })
    .map((checkpoint) => checkpoint.id);
}
