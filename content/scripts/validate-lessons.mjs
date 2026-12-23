// Token-free validation of the lesson content in app/content/lessons/.
//
// Checks:
//   - main-lines.json and explanations.json: schema, source/licence text, no duplicates;
//   - every main line id exists in app/src/data/repertoire.json, and opening/color/name/eco/
//     moves match the repertoire line exactly; one main line per opening group;
//   - every moves array replays legally with chess.js (independent replay);
//   - every main-line ply passes the line gate: Stockfish 17.1 lite-single at depth 14,
//     played move within 50 cp of the engine's best; stored engine evidence must match the
//     recomputed numbers, and the chosen line must be within 50 cp of the best clean
//     (every ply <= 25 cp) candidate of its opening;
//   - explanations: one per main line, keyed by lineId, `moves` identical to the line,
//     `reasons.length === moves.length`, every reason a non-empty string, no duplicate
//     reason text anywhere.
//
// Engine evaluations are served from the FEN cache app/content/.cache/line-engine-d14.json
// (written by verify-lines.mjs / build-lessons.mjs); any missing position is searched now.
// Usage: node app/content/scripts/validate-lessons.mjs   (exit 0 = pass, 1 = fail)

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import {
  LineEvaluator,
  checkRepertoireLine,
  CONTENT_ROOT,
  LINE_GATE_ENGINE,
  LINE_GATE_DEPTH,
  LINE_GATE_TOLERANCE_CP,
} from "./lib/line-engine.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../..");
const REPERTOIRE_FILE = path.join(REPO_ROOT, "app/src/data/repertoire.json");
const MAIN_LINES_FILE = path.join(CONTENT_ROOT, "lessons", "main-lines.json");
const EXPLANATIONS_FILE = path.join(CONTENT_ROOT, "lessons", "explanations.json");

const MIN_PLIES = 6;
const MAX_PLIES = 12;
const CLEAN_MAX_LOSS_CP = 25;
const EQUAL_TOLERANCE_CP = 50;

const errors = [];
function fail(message) {
  errors.push(message);
}
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

async function readJson(file, label) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    fail(`${label}: cannot read/parse ${path.relative(REPO_ROOT, file)}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

function replay(moves, label) {
  if (!Array.isArray(moves) || moves.length === 0) {
    fail(`${label}: moves must be a non-empty array`);
    return false;
  }
  const chess = new Chess();
  for (let i = 0; i < moves.length; i += 1) {
    if (!isNonEmptyString(moves[i])) {
      fail(`${label}: move ${i + 1} is not a non-empty SAN string`);
      return false;
    }
    try {
      chess.move(moves[i]);
    } catch (error) {
      fail(`${label}: illegal move at ply ${i + 1} (${moves[i]}): ${error instanceof Error ? error.message : error}`);
      return false;
    }
  }
  return true;
}

async function main() {
  const [repertoire, mainLines, explanations] = await Promise.all([
    readJson(REPERTOIRE_FILE, "repertoire"),
    readJson(MAIN_LINES_FILE, "main-lines"),
    readJson(EXPLANATIONS_FILE, "explanations"),
  ]);
  if (!repertoire || !mainLines || !explanations) {
    report();
    return;
  }

  for (const [label, data] of [
    ["main-lines", mainLines],
    ["explanations", explanations],
  ]) {
    if (data.schema !== 1) fail(`${label}: schema must be 1`);
    if (!isNonEmptyString(data.source) || !/CC0/i.test(data.source)) {
      fail(`${label}: source must state the sources and CC0 licence`);
    }
  }

  const byId = new Map(repertoire.openings.map((line) => [line.id, line]));
  const evaluator = await new LineEvaluator().load();

  // ---- main lines ---------------------------------------------------------
  const lines = Array.isArray(mainLines.lines) ? mainLines.lines : [];
  if (lines.length === 0) fail("main-lines: lines must be a non-empty array");
  const seenIds = new Set();
  const groupToLine = new Map();
  const mainById = new Map();
  for (let index = 0; index < lines.length; index += 1) {
    const entry = lines[index];
    const label = `main-lines[${index}] ${entry?.lineId ?? "?"}`;
    if (!isNonEmptyString(entry?.lineId)) {
      fail(`${label}: missing lineId`);
      continue;
    }
    if (seenIds.has(entry.lineId)) fail(`${label}: duplicate lineId`);
    seenIds.add(entry.lineId);
    mainById.set(entry.lineId, entry);
    const line = byId.get(entry.lineId);
    if (!line) {
      fail(`${label}: lineId is not in the repertoire`);
      continue;
    }
    if (!isNonEmptyString(entry.opening)) fail(`${label}: missing opening`);
    if (entry.opening !== line.group) fail(`${label}: opening "${entry.opening}" != repertoire group "${line.group}"`);
    if (entry.color !== line.color) fail(`${label}: color "${entry.color}" != repertoire color "${line.color}"`);
    if (entry.name !== line.name) fail(`${label}: name does not match repertoire`);
    if (entry.eco !== line.eco) fail(`${label}: eco does not match repertoire`);
    if (!Array.isArray(entry.moves) || entry.moves.length !== line.moves.length || entry.moves.some((m, i) => m !== line.moves[i])) {
      fail(`${label}: moves differ from the repertoire line`);
      continue;
    }
    if (groupToLine.has(line.group)) fail(`${label}: more than one main line for opening "${line.group}"`);
    groupToLine.set(line.group, entry.lineId);
    if (line.moves.length < MIN_PLIES || line.moves.length > MAX_PLIES) {
      fail(`${label}: ${line.moves.length} plies is outside ${MIN_PLIES}..${MAX_PLIES}`);
    }
    if (!replay(line.moves, label)) continue;

    const result = await checkRepertoireLine(line, (fen) => evaluator.rawEval(fen));
    const ev = entry.engineEvidence ?? {};
    if (ev.engine !== LINE_GATE_ENGINE) fail(`${label}: engineEvidence.engine must be "${LINE_GATE_ENGINE}"`);
    if (ev.depth !== LINE_GATE_DEPTH) fail(`${label}: engineEvidence.depth must be ${LINE_GATE_DEPTH}`);
    if (ev.toleranceCp !== LINE_GATE_TOLERANCE_CP) fail(`${label}: engineEvidence.toleranceCp must be ${LINE_GATE_TOLERANCE_CP}`);
    if (ev.pass !== true) fail(`${label}: engineEvidence.pass must be true`);
    if (!result.pass) {
      const bad = result.plies.filter((p) => !p.pass).map((p) => `ply ${p.ply} ${p.san} loses ${p.lossCp} cp`).join("; ");
      fail(`${label}: fails the engine tolerance (${LINE_GATE_TOLERANCE_CP} cp): ${bad}`);
    }
    if (ev.maxLossCp !== result.maxLossCp) fail(`${label}: engineEvidence.maxLossCp ${ev.maxLossCp} != recomputed ${result.maxLossCp}`);
    if (ev.finalEvalUserCp !== result.finalEvalUserCp) {
      fail(`${label}: engineEvidence.finalEvalUserCp ${ev.finalEvalUserCp} != recomputed ${result.finalEvalUserCp}`);
    }
    if (ev.pliesChecked !== result.plies.length) fail(`${label}: engineEvidence.pliesChecked must be ${result.plies.length}`);
    if (!Array.isArray(ev.plies) || ev.plies.length !== result.plies.length) {
      fail(`${label}: engineEvidence.plies must list all ${result.plies.length} plies`);
    } else {
      for (let i = 0; i < result.plies.length; i += 1) {
        const a = ev.plies[i];
        const b = result.plies[i];
        if (a?.ply !== b.ply || a?.san !== b.san || a?.side !== b.side) {
          fail(`${label}: engineEvidence.plies[${i}] does not match ply ${b.ply} (${b.san})`);
          break;
        }
        if (a.bestCp !== b.bestCp || a.playedCp !== b.playedCp || a.lossCp !== b.lossCp) {
          fail(`${label}: engineEvidence.plies[${i}] numbers ${a.bestCp}/${a.playedCp}/${a.lossCp} != recomputed ${b.bestCp}/${b.playedCp}/${b.lossCp}`);
          break;
        }
      }
    }

    // Selection rule: within EQUAL_TOLERANCE_CP of the best clean candidate of the opening.
    const groupCandidates = [];
    for (const candidate of repertoire.openings) {
      if (candidate.group !== line.group) continue;
      if (candidate.moves.length < MIN_PLIES || candidate.moves.length > MAX_PLIES) continue;
      const r = await checkRepertoireLine(candidate, (fen) => evaluator.rawEval(fen));
      if (!r.pass) continue;
      groupCandidates.push({ lineId: candidate.id, finalEvalUserCp: r.finalEvalUserCp, maxLossCp: r.maxLossCp });
    }
    const clean = groupCandidates.filter((c) => c.maxLossCp <= CLEAN_MAX_LOSS_CP);
    if (clean.length > 0) {
      const bestClean = Math.max(...clean.map((c) => c.finalEvalUserCp));
      if (result.finalEvalUserCp < bestClean - EQUAL_TOLERANCE_CP) {
        fail(`${label}: final eval ${result.finalEvalUserCp} cp is more than ${EQUAL_TOLERANCE_CP} cp below the best clean candidate (${bestClean} cp)`);
      }
    }
  }
  for (const group of new Set(repertoire.openings.map((l) => l.group))) {
    if (!groupToLine.has(group)) fail(`main-lines: no main line for opening "${group}"`);
  }
  await evaluator.close();

  // ---- explanations -------------------------------------------------------
  const exps = explanations.explanations;
  if (!exps || typeof exps !== "object" || Array.isArray(exps)) {
    fail("explanations: `explanations` must be an object keyed by lineId");
  } else {
    for (const key of Object.keys(exps)) {
      if (!mainById.has(key)) fail(`explanations: entry "${key}" is not a main line`);
    }
    const seenText = new Map();
    for (const [lineId, main] of mainById) {
      const entry = exps[lineId];
      if (!entry) {
        fail(`explanations: missing entry for main line ${lineId}`);
        continue;
      }
      if (!Array.isArray(entry.moves) || entry.moves.length !== main.moves.length || entry.moves.some((m, i) => m !== main.moves[i])) {
        fail(`explanations ${lineId}: moves array does not match the main line`);
      }
      if (!Array.isArray(entry.reasons)) {
        fail(`explanations ${lineId}: reasons must be an array`);
        continue;
      }
      if (entry.reasons.length !== main.moves.length) {
        fail(`explanations ${lineId}: reasons.length ${entry.reasons.length} != moves.length ${main.moves.length}`);
      }
      entry.reasons.forEach((reason, index) => {
        if (!isNonEmptyString(reason)) {
          fail(`explanations ${lineId} ply ${index + 1}: reason must be a non-empty string`);
          return;
        }
        const key = reason.trim();
        if (seenText.has(key)) {
          fail(`explanations ${lineId} ply ${index + 1}: duplicate reason text (also at ${seenText.get(key)})`);
        } else {
          seenText.set(key, `${lineId} ply ${index + 1}`);
        }
      });
    }
  }

  report({ mainLineCount: lines.length, explanationCount: exps ? Object.keys(exps).length : 0, searches: evaluator.searches });
}

function report(info) {
  if (errors.length > 0) {
    for (const message of errors) console.error(`FAIL ${message}`);
    console.error(`validate-lessons: ${errors.length} error(s)`);
    process.exit(1);
  }
  console.log(`validate-lessons: PASS - ${info.mainLineCount} main lines, ${info.explanationCount} explanations, all main-line plies within ${LINE_GATE_TOLERANCE_CP} cp at depth ${LINE_GATE_DEPTH} (engine ${LINE_GATE_ENGINE}); explanations complete and unique; all moves replay legally. Engine searches needed: ${info.searches}.`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
