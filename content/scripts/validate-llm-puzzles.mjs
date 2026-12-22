// Validates LLM-composed puzzle candidates (puzzles/llm-candidates.json) with chess.js
// legality and the same Stockfish uniqueness gate used for the mined-masters source
// (scripts/build-masters-puzzles.mjs), and writes puzzles/llm-verified.json.
//
// Token-free and deterministic given the recorded candidates + engine build. No network.
// Reuses read-only: Engine (scripts/lib/engine.mjs), estimateBand / winPctFromScore
// (scripts/build-masters-puzzles.mjs), weaknessKeyFromParts (scripts/lib/chunks.mjs).
//
// Gate (identical constants to the masters pipeline):
//   legal FEN (both kings present, side to move matches) + legal UCI solution, 1..6 plies
//   Stockfish 17.1 lite-single (WASM), depth 16, MultiPV 4
//   played move (solution[0]) == engine best move
//   best-vs-second: gapWinPct >= 5 OR gapCp >= 80
//   best win% >= 55 (50 + 50*(2/(1+exp(-0.00368208*cp)) - 1), cp clamped +/-1000, mate=100/0)
//   engine PV (first <= 6 plies) replays legally in chess.js
//   band = estimateBand(PV plies, mate for solver, gap) -> rating = band midpoint
//   themes must route to `motif` through scripts/lib/chunks.mjs (weaknessKeyFromParts, middlegame focus)
//
// Source of candidates: original positions composed by the LLM (DeepSeek V4.1 Flash 1214,
// opencode-go free model, 2026-12-22); see puzzles/llm-candidates.json source block.
//
// Usage (from app/content): node scripts/validate-llm-puzzles.mjs
// Exit: 0 on a completed run with >= 1 verified record; 1 on schema/IO error or 0 verified.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { Engine } from "./lib/engine.mjs";
import {
  MASTERS_BANDS,
  MASTERS_ENGINE_DEPTH,
  MASTERS_ENGINE_MULTIPV,
  MASTERS_MAX_PV_PLIES,
  UNIQUE_MIN_CP_GAP,
  UNIQUE_MIN_WIN_PCT_GAP,
  estimateBand,
  winPctFromScore,
} from "./build-masters-puzzles.mjs";
import { WEAKNESS_KEYS, weaknessKeyFromParts } from "./lib/chunks.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const IN_FILE = path.join(CONTENT_ROOT, "puzzles", "llm-candidates.json");
const OUT_FILE = path.join(CONTENT_ROOT, "puzzles", "llm-verified.json");
const WORKERS = 6;
const ENGINE_HASH_MB = 64;
const BAND_MIDPOINT = {
  "800-999": 900,
  "1000-1199": 1100,
  "1200-1399": 1300,
  "1400-1599": 1500,
  "1600-1800": 1700,
};
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function round1(v) {
  return Math.round(v * 10) / 10;
}

function checkLegality(candidate) {
  try {
    const chess = new Chess(candidate.fen);
    const board = chess.board();
    let whiteKings = 0;
    let blackKings = 0;
    for (const row of board) {
      for (const cell of row) {
        if (cell && cell.type === "k") {
          if (cell.color === "w") whiteKings += 1;
          else blackKings += 1;
        }
      }
    }
    if (whiteKings !== 1 || blackKings !== 1) return "fen: must contain exactly one king per side";
    if (chess.turn() !== candidate.sideToMove) return "sideToMove does not match the FEN";
    if (!Array.isArray(candidate.solution) || candidate.solution.length === 0) return "solution: empty";
    if (candidate.solution.length > MASTERS_MAX_PV_PLIES) return `solution: ${candidate.solution.length} plies > ${MASTERS_MAX_PV_PLIES}`;
    const replay = new Chess(candidate.fen);
    for (const [index, uci] of candidate.solution.entries()) {
      if (typeof uci !== "string" || !UCI_RE.test(uci)) return `solution[${index}]: bad UCI ${JSON.stringify(uci)}`;
      const move = replay.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci.length > 4 ? { promotion: uci[4] } : {}),
      });
      if (!move) return `solution[${index}]: illegal move ${uci}`;
    }
    if (!WEAKNESS_KEYS.includes(candidate.motif)) return `motif: unknown ${JSON.stringify(candidate.motif)}`;
    if (!Array.isArray(candidate.themes) || candidate.themes.length === 0 || candidate.themes.some((t) => typeof t !== "string")) {
      return "themes: must be a non-empty array of strings";
    }
    const routed = weaknessKeyFromParts("middlegame-tactics", candidate.themes, candidate.fen, candidate.solution[0]);
    if (routed !== candidate.motif) return `themes ${JSON.stringify(candidate.themes)} route to ${routed}, not ${candidate.motif}`;
    return null;
  } catch (error) {
    return `illegal FEN: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function replayPv(fen, pvUci) {
  const replay = new Chess(fen);
  for (const uci of pvUci) {
    const move = replay.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci.length > 4 ? { promotion: uci[4] } : {}),
    });
    if (!move) return null;
  }
  return replay.fen();
}

async function evaluateAll(candidates) {
  const results = new Array(candidates.length).fill(null);
  let next = 0;
  let done = 0;
  const started = Date.now();
  async function worker() {
    const engine = new Engine({ hashMb: ENGINE_HASH_MB });
    try {
      await engine.start();
      while (next < candidates.length) {
        const index = next;
        next += 1;
        try {
          results[index] = await engine.analyse(candidates[index].fen, {
            depth: MASTERS_ENGINE_DEPTH,
            multipv: MASTERS_ENGINE_MULTIPV,
            timeoutMs: 60000,
          });
        } catch (error) {
          results[index] = { error: String(error?.message ?? error) };
        }
        done += 1;
        if (done % 20 === 0 || done === candidates.length) {
          console.log(`  evaluated ${done}/${candidates.length} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
        }
      }
    } finally {
      await engine.close();
    }
  }
  await Promise.all(Array.from({ length: Math.min(WORKERS, candidates.length) }, () => worker()));
  return results;
}

const doc = JSON.parse(await readFile(IN_FILE, "utf8"));
if (doc?.schema !== 1 || !Array.isArray(doc.candidates) || !doc.source?.id) {
  console.error("llm-candidates.json: schema error (expected { schema: 1, source: { id }, candidates: [] })");
  process.exit(1);
}
const seenIds = new Set();
for (const c of doc.candidates) {
  if (!c || typeof c.id !== "string" || seenIds.has(c.id)) {
    console.error(`llm-candidates.json: missing/duplicate candidate id ${JSON.stringify(c?.id)}`);
    process.exit(1);
  }
  seenIds.add(c.id);
}

const counters = {
  generated: doc.candidates.length,
  rejectedIllegal: 0,
  rejectedEngineError: 0,
  rejectedMissingPvLines: 0,
  rejectedPlayedNotBest: 0,
  rejectedNotUnique: 0,
  rejectedWinPct: 0,
  rejectedPv: 0,
  rejectedBand: 0,
  accepted: 0,
};
const rejected = [];
const records = [];
const meta = [];
const legal = [];
for (const candidate of doc.candidates) {
  const problem = checkLegality(candidate);
  if (problem) {
    counters.rejectedIllegal += 1;
    rejected.push({ id: candidate.id, stage: "legality", reason: problem });
  } else {
    legal.push(candidate);
  }
}

const analyses = await evaluateAll(legal);
for (let i = 0; i < legal.length; i += 1) {
  const candidate = legal[i];
  const analysis = analyses[i];
  const reject = (counter, reason) => {
    counters[counter] += 1;
    rejected.push({ id: candidate.id, stage: "engine-gate", reason });
  };
  if (!analysis || analysis.error) {
    reject("rejectedEngineError", `engine: ${analysis?.error ?? "no result"}`);
    continue;
  }
  const lines = (analysis.lines ?? []).filter((line) => line.pvUci?.length > 0);
  if (lines.length < 2) {
    reject("rejectedMissingPvLines", `engine returned ${lines.length} PV line(s)`);
    continue;
  }
  const best = lines[0];
  const second = lines[1];
  const played = candidate.solution[0];
  if (best.pvUci[0] !== played) {
    reject("rejectedPlayedNotBest", `played ${played} but engine best is ${best.pvUci[0]}`);
    continue;
  }
  const bestWin = winPctFromScore(best.score);
  const secondWin = winPctFromScore(second.score);
  const gapWinPct = round1(bestWin - secondWin);
  const gapCp = best.score.type === "cp" && second.score.type === "cp" ? best.score.value - second.score.value : null;
  const unique = gapWinPct >= UNIQUE_MIN_WIN_PCT_GAP || (gapCp !== null && gapCp >= UNIQUE_MIN_CP_GAP);
  if (!unique) {
    reject("rejectedNotUnique", `gap ${gapWinPct} win% / ${gapCp ?? "n/a"} cp below gate (best ${best.score.type} ${best.score.value}, second ${second.score.type} ${second.score.value})`);
    continue;
  }
  if (bestWin < 55) {
    reject("rejectedWinPct", `best win% ${round1(bestWin)} < 55`);
    continue;
  }
  const pvUci = best.pvUci.slice(0, MASTERS_MAX_PV_PLIES);
  const pvEnd = replayPv(candidate.fen, pvUci);
  if (!pvEnd) {
    reject("rejectedPv", "engine PV does not replay in chess.js");
    continue;
  }
  const mateForSolver = best.score.type === "mate" && best.score.value > 0;
  const band = estimateBand(pvUci.length, mateForSolver, gapWinPct, gapCp);
  if (!MASTERS_BANDS.includes(band)) {
    reject("rejectedBand", `estimated band ${band} not in ${MASTERS_BANDS.join(", ")}`);
    continue;
  }
  counters.accepted += 1;
  const id = `lm-${candidate.id.replace(/^llm-/, "")}`;
  records.push({
    id,
    fen: candidate.fen,
    moves: pvUci,
    rating: BAND_MIDPOINT[band],
    band,
    focus: "middlegame-tactics",
    themes: [...candidate.themes],
    openingTags: [],
    popularity: 0,
    nbPlays: 0,
  });
  const secondMoveSan = (() => {
    try {
      const replay = new Chess(candidate.fen);
      const m = replay.move({
        from: second.pvUci[0].slice(0, 2),
        to: second.pvUci[0].slice(2, 4),
        ...(second.pvUci[0].length > 4 ? { promotion: second.pvUci[0][4] } : {}),
      });
      return m ? m.san : null;
    } catch {
      return null;
    }
  })();
  meta.push({
    id,
    sourceId: candidate.id,
    motif: candidate.motif,
    authorTheme: candidate.theme ?? null,
    model: candidate.model ?? doc.source.model,
    date: candidate.date ?? doc.source.date,
    authoredSolution: candidate.solution,
    playedMoveUci: candidate.solution[0],
    pvFirstMoveUci: pvUci[0],
    llmEstimatedBand: candidate.estimatedBand ?? null,
    gateBand: band,
    bandAgreed: candidate.estimatedBand === band,
    engine: {
      depth: MASTERS_ENGINE_DEPTH,
      multipv: MASTERS_ENGINE_MULTIPV,
      pvPlies: pvUci.length,
      bestScore: best.score,
      secondScore: second.score,
      bestWinPct: round1(bestWin),
      secondWinPct: round1(secondWin),
      gapWinPct,
      gapCp,
      secondBestMoveSan: secondMoveSan,
      mateForSolver,
    },
  });
}

records.sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));
meta.sort((a, b) => a.id.localeCompare(b.id));
const byMotif = {};
const byBand = {};
const metaById = new Map(meta.map((entry) => [entry.id, entry]));
for (const r of records) {
  const m = metaById.get(r.id);
  byMotif[m.motif] = (byMotif[m.motif] ?? 0) + 1;
  byBand[r.band] = (byBand[r.band] ?? 0) + 1;
}
const out = {
  schema: 1,
  source: {
    id: "llm-generated",
    name: `${doc.source.name} - verified subset`,
    model: doc.source.model,
    date: doc.source.date,
    license: doc.source.license,
    generator: "app/content/scripts/validate-llm-puzzles.mjs",
    candidatesFile: "puzzles/llm-candidates.json",
    note: "rating is an estimate (band midpoint from the same estimateBand rule as the mined-masters source), not a measured rating. Engine gate values are in meta[].",
  },
  gate: {
    engine: "Stockfish 17.1 lite-single (WASM)",
    depth: MASTERS_ENGINE_DEPTH,
    multipv: MASTERS_ENGINE_MULTIPV,
    maxPvPlies: MASTERS_MAX_PV_PLIES,
    playedMoveIsEngineBest: true,
    uniqueMinWinPctGap: UNIQUE_MIN_WIN_PCT_GAP,
    uniqueMinCpGap: UNIQUE_MIN_CP_GAP,
    minBestWinPct: 55,
    winPctModel: "50 + 50*(2/(1+exp(-0.00368208*cp)) - 1); cp clamped +/-1000; mate = 100/0",
    bandEstimate: "same estimateBand() as build-masters-puzzles.mjs (heuristic, NOT a measured rating); rating = band midpoint",
  },
  counters,
  acceptanceRate: `${counters.accepted}/${counters.generated} = ${((100 * counters.accepted) / counters.generated).toFixed(1)}%`,
  counts: { verified: records.length, byMotif, byBand },
  rejected,
  records,
  meta,
};
await writeFile(OUT_FILE, `${JSON.stringify(out)}\n`, "utf8");
console.log(`generated ${counters.generated}, legal ${legal.length}, verified ${counters.accepted} (${out.acceptanceRate})`);
console.log("counters:", counters);
console.log("rejected reasons:", rejected.map((r) => `${r.id}: ${r.reason}`));
console.log(`wrote ${path.relative(process.cwd(), OUT_FILE)} (${records.length} records)`);
if (records.length === 0) process.exit(1);
