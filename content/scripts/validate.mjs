// Token-free validation of all content in app/content and the bundled repertoire.
//
//   node app/content/scripts/validate.mjs
//
// Exits 0 when everything is valid, 1 otherwise. No network access, no API tokens.
// Checks:
//   1. app/src/data/repertoire.json - CC0 source, legal FEN/SAN moves, unique ids
//   2. app/content/plans/checkpoints.json - schema, compact fields only, legal FEN/options/answer,
//      position/answer matches the repertoire line (lineName/eco/color derived at runtime), parity
//      matches the user's colour, AND the shared Stockfish gate (scripts/lib/checkpoint-gate.mjs)
//   3. app/content/puzzles/puzzles.json - schema 3 with LPK1 record fields only,
//      source/licence statements, legal FEN/solution, band/focus/chunk consistency,
//      unique ids and positions, counts match
//   4. app/content/puzzles/masters-meta.json - provenance + gate evidence matches
//      every mined ("lx-") puzzle and no others
//   4b. app/content/puzzles/llm-verified.json - provenance + Stockfish gate evidence
//      matches every LLM ("lm-") puzzle and no others (candidates/verified files)
//   5. app/content/packs/puzzles/*.lpk - decode every pack with the reference LPK2
//      decoder; the chunks must reassemble in originalIndex order to exactly
//      puzzles.json; core holds the 366-day puzzle-of-the-day pool + manifest and
//      matches manifest counts/rawBytes/ratings/motifs; required weakness chunks
//      (8 coach motifs x bands 800-999..1600-1800) exist, >= 150 puzzles each except
//      the supply-bound hanging_pawn/800-999 (>= 80)
//   6. Original-work check: no "Lotus" branding in authored content text.

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { createRequire } from "node:module";
import { Engine, ENGINE_LABEL } from "./lib/engine.mjs";
import {
  gateCheckpoint,
  GATE_ACCEPT_TOLERANCE_CP,
  GATE_DISTRACTOR_GAP_CP,
  GATE_DEPTH,
  GATE_LABEL,
} from "./lib/checkpoint-gate.mjs";
import { expandRepertoire } from "./lib/opening-repertoire.mjs";
import {
  BANDS as CHUNK_BANDS,
  COACH_WEAKNESS_KEYS,
  FOCUSES,
  chunkBaseKeyOf,
  chunkKeyOf,
  primaryWeaknessKeyOf,
  weaknessKeyOf,
} from "./lib/chunks.mjs";
import { decodePuzzlePack } from "../../../tools/size/lib/codec.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(CONTENT_ROOT, "../..");
const REPERTOIRE_FILE = path.join(REPO_ROOT, "app/src/data/repertoire.json");
const PUZZLES_FILE = path.join(CONTENT_ROOT, "puzzles/puzzles.json");
const MASTERS_META_FILE = path.join(CONTENT_ROOT, "puzzles/masters-meta.json");
const LLM_META_FILE = path.join(CONTENT_ROOT, "puzzles/llm-verified.json");
const CHECKPOINTS_FILE = path.join(CONTENT_ROOT, "plans/checkpoints.json");
const PACKS_DIR = path.join(CONTENT_ROOT, "packs/puzzles");

const errors = [];
function fail(message) {
  errors.push(message);
}

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const BANDS = [
  { id: "800-999", min: 800, max: 999 },
  { id: "1000-1199", min: 1000, max: 1199 },
  { id: "1200-1399", min: 1200, max: 1399 },
  { id: "1400-1599", min: 1400, max: 1599 },
  { id: "1600-1800", min: 1600, max: 1800 },
];
const PUZZLE_SOURCES = ["lichess-puzzle-db", "lichess-open-masters", "llm-generated"];
const PUZZLE_RECORD_FIELDS = [
  "id",
  "fen",
  "moves",
  "rating",
  "band",
  "focus",
  "themes",
  "openingTags",
  "popularity",
  "nbPlays",
];
const MASTERS_MONTH = "2026-11";
const MASTERS_MIN_ELO = 2200;
const WEAKNESS_BANDS = ["800-999", "1000-1199", "1200-1399", "1400-1599", "1600-1800"];
const WEAKNESS_MIN_COUNT = 80; // supply-bound cell floor (hanging_pawn/800-999 = 86)
const WEAKNESS_CELL_FLOOR = 150; // every other weakness cell must reach the quota
const SUPPLY_BOUND_CELLS = new Set(["hanging_pawn/800-999"]);
const BAND_MIDPOINTS = [900, 1100, 1300, 1500];
const DAILY_COUNT = 365;
const LONDON_OPENING_RE = /^London_System($|_)/;
const CARO_OPENING_RE = /^Caro-Kann_Defense($|_)/;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isInt(value) {
  return typeof value === "number" && Number.isInteger(value);
}

function bandForRating(rating) {
  return BANDS.find((band) => rating >= band.min && rating <= band.max) ?? null;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function replaySan(moves, startFen) {
  const chess = startFen ? new Chess(startFen) : new Chess();
  const fens = [];
  for (let i = 0; i < moves.length; i += 1) {
    try {
      chess.move(moves[i]);
    } catch (error) {
      throw new Error(`illegal SAN "${moves[i]}" at index ${i}: ${error instanceof Error ? error.message : error}`);
    }
    fens.push(chess.fen());
  }
  return fens;
}

function sanityCheckFen(fen, label) {
  let chess;
  try {
    chess = new Chess(fen);
  } catch (error) {
    fail(`${label}: illegal FEN "${fen}" (${error instanceof Error ? error.message : error})`);
    return null;
  }
  if (fen !== chess.fen()) {
    fail(`${label}: FEN is not canonical: "${fen}" -> "${chess.fen()}"`);
  }
  return chess;
}

function checkNoBrand(text, label) {
  if (typeof text === "string" && /lotus/i.test(text)) {
    fail(`${label}: authored text mentions "Lotus" (original-work rule)`);
  }
}

function replayUci(fen, moves) {
  const chess = new Chess(fen);
  const sans = [];
  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    if (typeof move !== "string" || !UCI_RE.test(move)) {
      throw new Error(`moves[${i}] is not UCI: ${JSON.stringify(move)}`);
    }
    const from = move.slice(0, 2);
    const to = move.slice(2, 4);
    const promotion = move.length > 4 ? move.slice(4, 5) : undefined;
    let played;
    try {
      played = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
    } catch (error) {
      throw new Error(`moves[${i}] "${move}" illegal (${error instanceof Error ? error.message : error})`);
    }
    if (!played) throw new Error(`moves[${i}] "${move}" illegal`);
    sans.push(played.san);
  }
  return { sans, fen: chess.fen() };
}

// ---------------------------------------------------------------- repertoire
async function validateRepertoire() {
  let data;
  try {
    data = JSON.parse(await readFile(REPERTOIRE_FILE, "utf8"));
  } catch (error) {
    fail(`repertoire: cannot read ${REPERTOIRE_FILE}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
  if (!isNonEmptyString(data.source) || !/CC0/i.test(data.source)) {
    fail("repertoire: source must name the CC0 lichess-org/chess-openings dataset");
  }
  if (!Array.isArray(data.openings) || data.openings.length === 0) {
    fail("repertoire: openings must be a non-empty array");
    return null;
  }
  const openings = expandRepertoire(data);
  if (!Array.isArray(openings) || openings.length === 0) {
    fail("repertoire: expanded openings must be a non-empty array");
    return null;
  }
  const byId = new Map();
  const counts = { white: 0, black: 0, maxPly: 0 };
  openings.forEach((line, index) => {
    const label = `repertoire line[${index}] ${line?.id ?? "?"}`;
    if (!isNonEmptyString(line?.id)) return fail(`${label}: missing id`);
    if (byId.has(line.id)) fail(`${label}: duplicate id`);
    if (!isNonEmptyString(line?.name)) fail(`${label}: missing name`);
    if (!isNonEmptyString(line?.eco)) fail(`${label}: missing eco`);
    if (line?.color !== "white" && line?.color !== "black") fail(`${label}: color must be white or black`);
    if (!Array.isArray(line?.moves) || line.moves.length === 0) return fail(`${label}: moves must be non-empty`);
    try {
      replaySan(line.moves);
    } catch (error) {
      fail(`${label}: ${error instanceof Error ? error.message : error}`);
      return;
    }
    counts[line.color] += 1;
    counts.maxPly = Math.max(counts.maxPly, line.moves.length);
    byId.set(line.id, line);
  });
  return { byId, counts };
}

// ---------------------------------------------------------------- checkpoints
async function validateCheckpoints(repertoire) {
  let data;
  try {
    data = JSON.parse(await readFile(CHECKPOINTS_FILE, "utf8"));
  } catch (error) {
    fail(`checkpoints: cannot read ${CHECKPOINTS_FILE}: ${error instanceof Error ? error.message : error}`);
    return { count: 0, gatePassed: 0 };
  }
  if (data.schema !== 1) fail(`checkpoints: schema must be 1, got ${JSON.stringify(data.schema)}`);
  for (const key of ["source", "generator", "gate"]) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      fail(`checkpoints: unused top-level field "${key}" must not be stored`);
    }
  }
  if (!Array.isArray(data.checkpoints) || data.checkpoints.length === 0) {
    fail("checkpoints: checkpoints must be a non-empty array");
    return { count: 0, gatePassed: 0 };
  }
  const seen = new Set();
  const runtimeCheckpoints = [];
  const positionsByLine = new Map();
  const positionsFor = (line) => {
    let positions = positionsByLine.get(line.id);
    if (!positions) {
      positions = [new Chess().fen(), ...replaySan(line.moves)];
      positionsByLine.set(line.id, positions);
    }
    return positions;
  };
  data.checkpoints.forEach((cp, index) => {
    const label = `checkpoint[${index}] ${cp?.id ?? "?"}`;
    if (!isNonEmptyString(cp?.id)) return fail(`${label}: missing id`);
    if (seen.has(cp.id)) fail(`${label}: duplicate id`);
    seen.add(cp.id);
    for (const key of ["lineName", "eco", "color", "ply", "movesPrefix"]) {
      if (Object.prototype.hasOwnProperty.call(cp, key)) {
        fail(`${label}: unused field "${key}" must not be stored; runtime derives it from repertoire`);
      }
    }
    if (!isNonEmptyString(cp.lineId)) return fail(`${label}: missing lineId`);
    const line = repertoire?.byId.get(cp.lineId);
    if (!line) return fail(`${label}: lineId "${cp.lineId}" not found in repertoire`);
    // Repertoire-derived lineName/eco/color are the runtime values (checkpoints.ts).
    if (!isNonEmptyString(line.name) || !isNonEmptyString(line.eco)) {
      return fail(`${label}: repertoire line metadata is incomplete`);
    }
    if (line.color !== "white" && line.color !== "black") {
      return fail(`${label}: repertoire line color is invalid`);
    }
    if (typeof cp.fen !== "string") return fail(`${label}: missing fen`);
    const positions = positionsFor(line);
    const matchingPlies = [];
    for (let ply = 0; ply < line.moves.length; ply += 1) {
      if (positions[ply] === cp.fen) matchingPlies.push(ply);
    }
    if (matchingPlies.length === 0) {
      return fail(`${label}: fen does not match a position on repertoire line ${line.id}`);
    }
    const expectedParity = line.color === "white" ? 0 : 1;
    const ply = matchingPlies.find((candidate) => candidate % 2 === expectedParity);
    if (ply === undefined) {
      return fail(`${label}: fen position is not a move by ${line.color} on ${line.id}`);
    }
    const answer = line.moves[ply];
    const chess = sanityCheckFen(cp.fen, label);
    if (!chess) return;
    const side = line.color === "white" ? "w" : "b";
    if (chess.turn() !== side) fail(`${label}: side to move in fen is not ${line.color}`);
    if (cp.answer !== answer) {
      fail(`${label}: answer "${cp.answer}" is not the repertoire move "${answer}" at the fen position`);
    }
    if (!isNonEmptyString(cp.prompt)) fail(`${label}: prompt missing`);
    if (!isNonEmptyString(cp.explanation)) fail(`${label}: explanation missing`);
    checkNoBrand(cp.prompt, label);
    checkNoBrand(cp.explanation, label);
    const legal = new Set(chess.moves());
    if (!legal.has(cp.answer)) fail(`${label}: answer "${cp.answer}" is not legal in fen`);
    if (!Array.isArray(cp.options) || cp.options.length !== 4) {
      fail(`${label}: options must contain exactly 4 moves`);
      return;
    }
    if (new Set(cp.options).size !== 4) fail(`${label}: options must be distinct`);
    if (!cp.options.includes(cp.answer)) fail(`${label}: options must include the answer`);
    for (const option of cp.options) {
      if (!legal.has(option)) fail(`${label}: option "${option}" is not legal in fen`);
    }
    runtimeCheckpoints.push({
      id: cp.id,
      lineId: cp.lineId,
      lineName: line.name,
      eco: line.eco,
      color: line.color,
      fen: cp.fen,
      prompt: cp.prompt,
      options: cp.options,
      answer: cp.answer,
      explanation: cp.explanation,
    });
  });

  // Shared Stockfish gate: the same rules the app uses to hide checkpoints on-device.
  const engine = new Engine({ hashMb: 64 });
  let gatePassed = 0;
  try {
    if (errors.length === 0) {
      await engine.start();
      for (const cp of runtimeCheckpoints) {
        let result;
        try {
          result = await gateCheckpoint(cp, async (fen) => {
            const analysis = await engine.analyse(fen, { depth: GATE_DEPTH, multipv: 1 });
            if (analysis.lines.length === 0) throw new Error("no engine line");
            return analysis.lines[0].score;
          });
        } catch (error) {
          fail(`gate ${cp.id}: engine error: ${error instanceof Error ? error.message : error}`);
          continue;
        }
        if (result.passed) {
          gatePassed += 1;
        } else {
          fail(`gate ${cp.id}: would be hidden on device: ${result.failures.join("; ")}`);
        }
      }
    }
  } finally {
    await engine.close();
  }
  return { count: data.checkpoints.length, gatePassed };
}
// ---------------------------------------------------------------- puzzles
async function validatePuzzles() {
  let data;
  try {
    data = JSON.parse(await readFile(PUZZLES_FILE, "utf8"));
  } catch (error) {
    fail(`puzzles: cannot read ${PUZZLES_FILE}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
  if (data.schema !== 3) fail(`puzzles: schema must be 3, got ${JSON.stringify(data.schema)}`);
  if (!isInt(data.selectionVersion) || data.selectionVersion < 3) {
    fail("puzzles: selectionVersion must be an integer >= 3");
  }
  if (!isNonEmptyString(data.generator)) fail("puzzles: generator missing");
  if (!Array.isArray(data.sources)) {
    fail("puzzles: sources must be an array");
  } else {
    const ids = data.sources.map((source) => source?.id);
    for (const required of PUZZLE_SOURCES) {
      if (!ids.includes(required)) fail(`puzzles: sources must include "${required}"`);
    }
    for (const source of data.sources) {
      const label = `puzzles: source[${source?.id ?? "?"}]`;
      if (!isNonEmptyString(source?.license) || !/CC0/i.test(source.license)) {
        fail(`${label}: license must state CC0`);
      }
      if (!isNonEmptyString(source?.licenseUrl)) fail(`${label}: licenseUrl missing`);
      if (source.id === "llm-generated") {
        if (!isNonEmptyString(source?.name) || !isNonEmptyString(source?.model) || !isNonEmptyString(source?.date)) {
          fail(`${label}: name, model and date are required`);
        }
        if (source.verifiedFile !== "puzzles/llm-verified.json") {
          fail(`${label}: verifiedFile must be puzzles/llm-verified.json`);
        }
        continue;
      }
      if (!isNonEmptyString(source?.name) || !isNonEmptyString(source?.url) || !isNonEmptyString(source?.page)) {
        fail(`${label}: name, url and page are required`);
      }
      if (source.id === "lichess-open-masters" && source.month !== MASTERS_MONTH) {
        fail(`${label}: month must be ${MASTERS_MONTH}`);
      }
    }
  }
  if (!Array.isArray(data.puzzles) || data.puzzles.length === 0) {
    fail("puzzles: puzzles must be a non-empty array");
    return null;
  }
  const allowedKeys = new Set(PUZZLE_RECORD_FIELDS);
  const ids = new Set();
  const positionKeys = new Set();
  const sourceCounts = {};
  const focusCounts = {};
  const bandCounts = {};
  const chunkCounts = {};
  data.puzzles.forEach((record, index) => {
    const label = `puzzle[${index}] ${record?.id ?? "?"}`;
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      return fail(`${label}: not an object`);
    }
    const keys = Object.keys(record);
    if (keys.length !== PUZZLE_RECORD_FIELDS.length || keys.some((key) => !allowedKeys.has(key))) {
      return fail(`${label}: record must have exactly the LPK1 fields ${PUZZLE_RECORD_FIELDS.join(",")}; got ${keys.join(",")}`);
    }
    if (!isNonEmptyString(record.id)) return fail(`${label}: missing id`);
    if (ids.has(record.id)) fail(`${label}: duplicate id`);
    ids.add(record.id);
    const isLichess = record.id.startsWith("li-");
    const isMined = record.id.startsWith("lx-");
    const isLlm = record.id.startsWith("lm-");
    if (!isLichess && !isMined && !isLlm) return fail(`${label}: id must start with li-, lx- or lm-`);
    if (!isNonEmptyString(record.fen)) return fail(`${label}: missing fen`);
    const chess = sanityCheckFen(record.fen, label);
    if (!chess) return;
    if (!Array.isArray(record.moves) || record.moves.length === 0) {
      return fail(`${label}: moves must be a non-empty UCI array`);
    }
    try {
      replayUci(record.fen, record.moves);
    } catch (error) {
      return fail(`${label}: ${error instanceof Error ? error.message : error}`);
    }
    const posKey = `${record.fen}|${record.moves.join(" ")}`;
    if (positionKeys.has(posKey)) fail(`${label}: duplicate position+solution`);
    positionKeys.add(posKey);
    if (!isInt(record.rating) || record.rating < 800 || record.rating > 1800) {
      fail(`${label}: rating ${record.rating} outside 800..1800`);
    }
    const band = bandForRating(record.rating);
    if (!band) return;
    if (isMined || isLlm) {
      if (!BAND_MIDPOINTS.includes(record.rating)) {
        fail(`${label}: ${isMined ? "mined" : "llm"} rating must be a band midpoint (900/1100/1300/1500)`);
      }
    }
    if (record.band !== band.id) fail(`${label}: band "${record.band}" does not match rating ${record.rating}`);
    if (!FOCUSES.includes(record.focus)) return fail(`${label}: invalid focus "${record.focus}"`);
    if (!Array.isArray(record.themes) || record.themes.some((theme) => !isNonEmptyString(theme))) {
      fail(`${label}: themes must be a string array`);
    }
    if (!Array.isArray(record.openingTags) || record.openingTags.some((tag) => !isNonEmptyString(tag))) {
      fail(`${label}: openingTags must be a string array`);
    }
    if (!isInt(record.popularity) || record.popularity < -100 || record.popularity > 100) {
      fail(`${label}: popularity must be an integer in -100..100`);
    }
    if (!isInt(record.nbPlays) || record.nbPlays < 0) fail(`${label}: nbPlays must be a non-negative integer`);
    const themes = Array.isArray(record.themes) ? record.themes : [];
    const openingTags = Array.isArray(record.openingTags) ? record.openingTags : [];
    if (record.focus === "london" && !openingTags.some((tag) => LONDON_OPENING_RE.test(tag))) {
      fail(`${label}: focus london requires a London_System opening tag`);
    }
    if (record.focus === "caro-kann" && !openingTags.some((tag) => CARO_OPENING_RE.test(tag))) {
      fail(`${label}: focus caro-kann requires a Caro-Kann_Defense opening tag`);
    }
    if (isLichess) {
      if (themes.length > 5) fail(`${label}: at most 5 kept themes`);
      if (openingTags.length > 1) fail(`${label}: at most 1 kept opening tag`);
    }
    if (isMined) {
      if (record.focus !== "middlegame-tactics") fail(`${label}: mined focus must be middlegame-tactics`);
      if (openingTags.length !== 0) fail(`${label}: mined openingTags must be []`);
      if (record.popularity !== 0 || record.nbPlays !== 0) fail(`${label}: mined popularity/nbPlays must be 0`);
    }
    if (isLlm) {
      if (record.focus !== "middlegame-tactics") fail(`${label}: llm focus must be middlegame-tactics`);
      if (openingTags.length !== 0) fail(`${label}: llm openingTags must be []`);
      if (record.popularity !== 0 || record.nbPlays !== 0) fail(`${label}: llm popularity/nbPlays must be 0`);
      if (themes.length > 5) fail(`${label}: at most 5 themes`);
    }
    const chunkKey = chunkKeyOf(record);
    const base = chunkBaseKeyOf(record);
    if (base !== chunkKey.split("/")[0] || record.band !== chunkKey.split("/")[1]) {
      fail(`${label}: chunk key ${chunkKey} inconsistent`);
    }
    if (!CHUNK_BANDS.includes(record.band)) fail(`${label}: invalid chunk band`);
    if (isMined && !COACH_WEAKNESS_KEYS.includes(base)) {
      fail(`${label}: mined puzzle must map to a coach weakness key, got ${base}`);
    }
    const source = isLichess ? "lichess-puzzle-db" : isMined ? "lichess-open-masters" : "llm-generated";
    sourceCounts[source] = (sourceCounts[source] ?? 0) + 1;
    focusCounts[record.focus] = (focusCounts[record.focus] ?? 0) + 1;
    bandCounts[record.band] = (bandCounts[record.band] ?? 0) + 1;
    chunkCounts[chunkKey] = (chunkCounts[chunkKey] ?? 0) + 1;
  });

  // Every required weakness chunk (8 coach motifs x bands 800-1599) must exist with
  // at least WEAKNESS_MIN_COUNT puzzles.
  for (const base of COACH_WEAKNESS_KEYS) {
    for (const band of WEAKNESS_BANDS) {
      const key = `${base}/${band}`;
      const count = chunkCounts[key] ?? 0;
      const floor = SUPPLY_BOUND_CELLS.has(key) ? WEAKNESS_MIN_COUNT : WEAKNESS_CELL_FLOOR;
      if (count < floor) {
        fail(`puzzles: weakness chunk ${key} has ${count} < ${floor}`);
      }
    }
  }

  // Counts block must agree with the data.
  const counts = data.counts ?? {};
  const compareMap = (name, actual) => {
    const listed = counts[name] ?? {};
    const keys = new Set([...Object.keys(listed), ...Object.keys(actual)]);
    for (const key of keys) {
      if ((listed[key] ?? 0) !== (actual[key] ?? 0)) {
        fail(`puzzles: counts.${name}["${key}"] ${listed[key] ?? 0} != ${actual[key] ?? 0}`);
      }
    }
  };
  if (counts.total !== data.puzzles.length) {
    fail(`puzzles: counts.total ${counts.total} != puzzles.length ${data.puzzles.length}`);
  }
  compareMap("bySource", sourceCounts);
  compareMap("byFocus", focusCounts);
  compareMap("byBand", bandCounts);
  compareMap("byChunk", chunkCounts);

  // Provenance sidecar for mined puzzles.
  try {
    const sidecar = JSON.parse(await readFile(MASTERS_META_FILE, "utf8"));
    if (sidecar.schema !== 1) fail("masters-meta: schema must be 1");
    if (!isNonEmptyString(sidecar.source?.license) || !/CC0/i.test(sidecar.source.license)) {
      fail("masters-meta: source.license must state CC0");
    }
    const entries = Array.isArray(sidecar.entries) ? sidecar.entries : [];
    const metaIds = new Set();
    const puzzleById = new Map(data.puzzles.map((p) => [p.id, p]));
    for (const entry of entries) {
      const label = `masters-meta ${entry?.id ?? "?"}`;
      if (!isNonEmptyString(entry?.id)) {
        fail(`${label}: missing id`);
        continue;
      }
      if (metaIds.has(entry.id)) fail(`${label}: duplicate id`);
      metaIds.add(entry.id);
      const puzzle = puzzleById.get(entry.id);
      if (!puzzle || !entry.id.startsWith("lx-")) {
        fail(`${label}: does not match a mined puzzle in puzzles.json`);
        continue;
      }
      if (entry.month !== MASTERS_MONTH) fail(`${label}: month must be ${MASTERS_MONTH}`);
      if (!isNonEmptyString(entry.gameUrl) || !/^https:\/\/lichess\.org\//.test(entry.gameUrl)) {
        fail(`${label}: gameUrl must be a lichess.org URL`);
      }
      const gameId = entry.gameUrl.split(/[/-]/).filter(Boolean).pop();
      if (entry.id !== `lx-${gameId}-p${entry.ply}`) fail(`${label}: id must be lx-<gameId>-p<ply>`);
      if (entry.sourceId !== `${MASTERS_MONTH}:${gameId}:${entry.ply}`) fail(`${label}: sourceId mismatch`);
      if (!isInt(entry.ply) || entry.ply < 16) fail(`${label}: ply must be an integer >= 16`);
      if (!isNonEmptyString(entry.white) || !isNonEmptyString(entry.black)) fail(`${label}: players missing`);
      if (!isInt(entry.whiteElo) || entry.whiteElo < MASTERS_MIN_ELO) fail(`${label}: whiteElo below ${MASTERS_MIN_ELO}`);
      if (!isInt(entry.blackElo) || entry.blackElo < MASTERS_MIN_ELO) fail(`${label}: blackElo below ${MASTERS_MIN_ELO}`);
      if (entry.result !== "1-0" && entry.result !== "0-1") fail(`${label}: result must be decisive`);
      if (!isNonEmptyString(entry.san)) fail(`${label}: san missing`);
      if (entry.weakness !== weaknessKeyOf(puzzle)) {
        fail(`${label}: weakness "${entry.weakness}" != recorded chunk base "${weaknessKeyOf(puzzle)}"`);
      }
      const eng = entry.engine;
      if (!eng || eng.depth !== 16 || eng.multipv !== 4) fail(`${label}: engine must be depth 16, multipv 4`);
      else {
        if (typeof eng.bestWinPct !== "number" || eng.bestWinPct < 55) fail(`${label}: engine.bestWinPct must be >= 55`);
        const unique = eng.gapWinPct >= 5 || (typeof eng.gapCp === "number" && eng.gapCp >= 80);
        if (!unique) fail(`${label}: engine numbers do not satisfy the uniqueness gate`);
        if (Math.abs(eng.gapWinPct - Math.round((eng.bestWinPct - eng.secondWinPct) * 10) / 10) > 0.11) {
          fail(`${label}: gapWinPct does not match bestWinPct - secondWinPct`);
        }
      }
      try {
        const first = replayUci(puzzle.fen, [puzzle.moves[0]]).sans[0];
        if (first !== entry.san) fail(`${label}: san "${entry.san}" != solution first move "${first}"`);
      } catch {
        // solution legality already reported above
      }
    }
    for (const id of puzzleById.keys()) {
      if (id.startsWith("lx-") && !metaIds.has(id)) fail(`masters-meta: missing entry for ${id}`);
    }
  } catch (error) {
    if (error instanceof Error && error.code === "ENOENT") {
      fail("masters-meta: file missing");
    } else {
      fail(`masters-meta: ${error instanceof Error ? error.message : error}`);
    }
  }

  // Provenance sidecar for LLM-generated puzzles (puzzles/llm-verified.json):
  // every lm- puzzle must carry passing Stockfish gate numbers, and no others.
  try {
    const llm = JSON.parse(await readFile(LLM_META_FILE, "utf8"));
    if (llm.schema !== 1) fail("llm-verified: schema must be 1");
    if (llm.source?.id !== "llm-generated") fail("llm-verified: source.id must be llm-generated");
    if (!isNonEmptyString(llm.source?.license) || !/CC0/i.test(llm.source.license)) {
      fail("llm-verified: source.license must state CC0");
    }
    if (!isNonEmptyString(llm.source?.model) || !isNonEmptyString(llm.source?.date)) {
      fail("llm-verified: source.model and source.date are required");
    }
    const entries = Array.isArray(llm.meta) ? llm.meta : [];
    const metaIds = new Set();
    const puzzleById = new Map(data.puzzles.map((p) => [p.id, p]));
    for (const entry of entries) {
      const label = `llm-verified ${entry?.id ?? "?"}`;
      if (!isNonEmptyString(entry?.id) || !entry.id.startsWith("lm-")) {
        fail(`${label}: id must start with lm-`);
        continue;
      }
      if (metaIds.has(entry.id)) fail(`${label}: duplicate id`);
      metaIds.add(entry.id);
      const puzzle = puzzleById.get(entry.id);
      if (!puzzle) {
        fail(`${label}: does not match an llm puzzle in puzzles.json`);
        continue;
      }
      if (entry.motif !== weaknessKeyOf(puzzle)) {
        fail(`${label}: motif "${entry.motif}" != chunk base "${weaknessKeyOf(puzzle)}"`);
      }
      if (entry.gateBand !== puzzle.band) fail(`${label}: gateBand != puzzle band`);
      if (entry.playedMoveUci !== puzzle.moves[0]) fail(`${label}: playedMoveUci != solution first move`);
      if (entry.pvFirstMoveUci !== undefined && entry.pvFirstMoveUci !== puzzle.moves[0]) {
        fail(`${label}: pvFirstMoveUci != solution first move`);
      }
      const eng = entry.engine;
      if (!eng || eng.depth !== 16 || eng.multipv !== 4) {
        fail(`${label}: engine must be depth 16, multipv 4`);
      } else {
        if (typeof eng.bestWinPct !== "number" || eng.bestWinPct < 55) {
          fail(`${label}: engine.bestWinPct must be >= 55`);
        }
        const unique = eng.gapWinPct >= 5 || (typeof eng.gapCp === "number" && eng.gapCp >= 80);
        if (!unique) fail(`${label}: engine numbers do not satisfy the uniqueness gate`);
        if (Math.abs(eng.gapWinPct - Math.round((eng.bestWinPct - eng.secondWinPct) * 10) / 10) > 0.11) {
          fail(`${label}: gapWinPct does not match bestWinPct - secondWinPct`);
        }
      }
    }
    for (const id of puzzleById.keys()) {
      if (id.startsWith("lm-") && !metaIds.has(id)) fail(`llm-verified: missing entry for ${id}`);
    }
    const recordIds = new Set((llm.records ?? []).map((r) => r?.id));
    for (const id of metaIds) if (!recordIds.has(id)) fail(`llm-verified: meta entry ${id} missing from records[]`);
    for (const id of recordIds) if (metaIds.size > 0 && !metaIds.has(id)) fail(`llm-verified: records[] id ${id} missing from meta[]`);
  } catch (error) {
    if (error instanceof Error && error.code === "ENOENT") {
      fail("llm-verified: file missing (run scripts/validate-llm-puzzles.mjs)");
    } else {
      fail(`llm-verified: ${error instanceof Error ? error.message : error}`);
    }
  }

  return {
    doc: data,
    total: data.puzzles.length,
    sourceCounts,
    focusCounts,
    bandCounts,
    chunkCounts,
  };
}

// ---------------------------------------------------------------- packs
async function validatePacks(puzzleResult) {
  if (!puzzleResult) return null;
  const doc = puzzleResult.doc;
  let names;
  try {
    names = (await readdir(PACKS_DIR)).filter((name) => name.endsWith(".lpk")).sort();
  } catch (error) {
    fail(`packs: cannot read ${PACKS_DIR}: ${error instanceof Error ? error.message : error}`);
    return null;
  }
  if (names.length === 0) {
    fail("packs: no .lpk files found");
    return null;
  }
  const packExpected = (p) => {
    const { openingTags, popularity, nbPlays, ...rest } = p;
    void openingTags;
    void popularity;
    void nbPlays;
    return rest;
  };
  const readPack = async (name) => {
    const buf = await readFile(path.join(PACKS_DIR, name));
    try {
      return { buf, decoded: decodePuzzlePack(buf) };
    } catch (error) {
      fail(`packs/${name}: decode failed: ${error instanceof Error ? error.message : error}`);
      return null;
    }
  };

  const coreFile = await readPack("core.lpk");
  if (!coreFile) return null;
  const core = coreFile.decoded;
  if (core.packType !== "puzzle-core") fail("packs/core.lpk: packType must be puzzle-core");
  if (!isInt(core.dailyCount) || core.dailyCount < 1) fail("packs/core.lpk: dailyCount missing");
  if (!Array.isArray(core.dailyIndexes) || core.dailyIndexes.length !== core.dailyCount) {
    fail("packs/core.lpk: dailyIndexes length must equal dailyCount");
  }
  const expectedDailyCount = Math.min(DAILY_COUNT, doc.puzzles.length);
  if (core.dailyCount !== expectedDailyCount) {
    fail(`packs/core.lpk: dailyCount ${core.dailyCount} != ${expectedDailyCount}`);
  }
  if (core.puzzles.length !== core.dailyCount) fail("packs/core.lpk: core must contain only the daily puzzles");
  if (!Array.isArray(core.manifest) || core.manifest.length === 0) {
    fail("packs/core.lpk: manifest missing");
    return null;
  }
  for (let d = 0; d < core.dailyIndexes.length; d += 1) {
    const idx = core.dailyIndexes[d];
    if (!isInt(idx) || idx < 0 || idx >= doc.puzzles.length) {
      fail(`packs/core.lpk: dailyIndexes[${d}] out of range`);
      continue;
    }
    if (!deepEqual(core.puzzles[d], packExpected(doc.puzzles[idx]))) {
      fail(`packs/core.lpk: daily puzzle ${d} does not equal puzzles[${idx}]`);
    }
    if (d > 0 && idx <= core.dailyIndexes[d - 1]) fail("packs/core.lpk: dailyIndexes must be strictly increasing");
  }

  // Manifest vs chunk files.
  const manifestFiles = new Set();
  const reassembled = new Array(doc.puzzles.length).fill(null);
  const seenChunkKeys = new Set();
  for (const entry of core.manifest) {
    const label = `packs manifest ${entry?.key ?? "?"}`;
    if (!isNonEmptyString(entry?.key) || !isNonEmptyString(entry?.base) || !isNonEmptyString(entry?.band)) {
      fail(`${label}: key/base/band required`);
      continue;
    }
    if (seenChunkKeys.has(entry.key)) fail(`${label}: duplicate manifest key`);
    seenChunkKeys.add(entry.key);
    const expectedFile = `${entry.base}__${entry.band}.lpk`;
    manifestFiles.add(expectedFile);
    const pack = await readPack(expectedFile);
    if (!pack) continue;
    const { buf, decoded } = pack;
    if (decoded.packType !== "puzzle-chunk") fail(`${label}: packType must be puzzle-chunk`);
    if (decoded.chunkKey !== entry.key) fail(`${label}: chunkKey ${decoded.chunkKey} != ${entry.key}`);
    if (decoded.chunkBase !== entry.base) fail(`${label}: chunkBase ${decoded.chunkBase} != ${entry.base}`);
    if (decoded.chunkBand !== entry.band) fail(`${label}: chunkBand ${decoded.chunkBand} != ${entry.band}`);
    if (decoded.source !== "puzzle-pack-core") fail(`${label}: source must be puzzle-pack-core`);
    if (decoded.schema !== doc.schema) fail(`${label}: schema mismatch`);
    if (!Array.isArray(decoded.__indexes)) {
      fail(`${label}: chunk has no originalIndex data`);
      continue;
    }
    if (decoded.puzzles.length !== entry.count || decoded.__indexes.length !== entry.count) {
      fail(`${label}: count ${entry.count} != ${decoded.puzzles.length}`);
    }
    if (buf.length !== entry.rawBytes) fail(`${label}: rawBytes ${entry.rawBytes} != file size ${buf.length}`);
    const ratings = decoded.puzzles.map((p) => p.rating);
    const expectedRatings = [Math.min(...ratings), Math.max(...ratings)];
    if (!deepEqual(entry.ratings, expectedRatings)) {
      fail(`${label}: ratings ${JSON.stringify(entry.ratings)} != ${JSON.stringify(expectedRatings)}`);
    }
    const histogram = {};
    for (const puzzle of decoded.puzzles) {
      const motif = primaryWeaknessKeyOf(puzzle);
      histogram[motif] = (histogram[motif] ?? 0) + 1;
      if (chunkKeyOf(puzzle) !== entry.key) {
        fail(`${label}: record ${puzzle.id} classifies as ${chunkKeyOf(puzzle)}`);
      }
    }
    const sortedHistogram = Object.fromEntries(Object.entries(histogram).sort(([a], [b]) => a.localeCompare(b)));
    if (!deepEqual(entry.motifs, sortedHistogram)) {
      fail(`${label}: motifs histogram mismatch`);
    }
    decoded.puzzles.forEach((puzzle, j) => {
      const originalIndex = decoded.__indexes[j];
      if (!isInt(originalIndex) || originalIndex < 0 || originalIndex >= doc.puzzles.length) {
        fail(`${label}: originalIndex out of range`);
        return;
      }
      if (reassembled[originalIndex] !== null) fail(`${label}: originalIndex ${originalIndex} appears in two chunks`);
      reassembled[originalIndex] = puzzle;
      if (!deepEqual(puzzle, packExpected(doc.puzzles[originalIndex]))) {
        fail(`${label}: record at originalIndex ${originalIndex} differs from puzzles.json`);
      }
    });
  }
  const diskChunks = names.filter((name) => name !== "core.lpk");
  for (const name of manifestFiles) {
    if (!names.includes(name)) fail(`packs: manifest chunk ${name} missing on disk`);
  }
  for (const name of diskChunks) {
    if (!manifestFiles.has(name)) fail(`packs: ${name} is not listed in the core manifest`);
  }
  if (reassembled.some((puzzle) => puzzle === null)) {
    fail("packs: reassembly is missing puzzles (chunks do not cover every originalIndex)");
  } else if (!deepEqual(reassembled, doc.puzzles.map(packExpected))) {
    fail("packs: reassembled chunks differ from puzzles.json");
  }

  const chunkRaw = diskChunks.length
    ? (await Promise.all(diskChunks.map(async (name) => (await readFile(path.join(PACKS_DIR, name))).length))).reduce(
        (a, b) => a + b,
        0,
      )
    : 0;
  return {
    coreRaw: coreFile.buf.length,
    dailyCount: core.dailyCount,
    chunkCount: diskChunks.length,
    chunkRaw,
  };
}

// ---------------------------------------------------------------- main
async function main() {
  const require = createRequire(import.meta.url);
  let chessVersion = "unknown";
  let chessLicense = "unknown";
  try {
    const chessPkg = require("chess.js/package.json");
    chessVersion = chessPkg.version ?? chessVersion;
    chessLicense = chessPkg.license ?? chessLicense;
  } catch {
    // package.json not exported; version is informational only
  }

  const repertoire = await validateRepertoire();
  const checkpointResult = await validateCheckpoints(repertoire);
  const puzzleResult = await validatePuzzles();
  const packResult = await validatePacks(puzzleResult);

  if (errors.length > 0) {
    for (const error of errors.slice(0, 60)) console.error(`FAIL: ${error}`);
    if (errors.length > 60) console.error(`... and ${errors.length - 60} more`);
    console.error(`\nValidation FAILED: ${errors.length} error(s).`);
    process.exit(1);
  }

  console.log(`PASS: content valid (chess.js ${chessVersion}, ${chessLicense})`);
  if (repertoire) {
    console.log(
      `  repertoire: ${repertoire.counts.white + repertoire.counts.black} lines (${repertoire.counts.white} White / ${repertoire.counts.black} Black), longest ${repertoire.counts.maxPly} plies`,
    );
  }
  console.log(
    `  checkpoints: ${checkpointResult.count} (gate pass ${checkpointResult.gatePassed}/${checkpointResult.count}; ${GATE_LABEL} depth ${GATE_DEPTH}, accept ${GATE_ACCEPT_TOLERANCE_CP} cp, distractor gap ${GATE_DISTRACTOR_GAP_CP} cp)`,
  );
  if (puzzleResult) {
    console.log(`  puzzles: ${puzzleResult.total}`);
    console.log(`    by source: ${JSON.stringify(puzzleResult.sourceCounts)}`);
    console.log(`    by focus: ${JSON.stringify(puzzleResult.focusCounts)}`);
    console.log(`    by band: ${JSON.stringify(puzzleResult.bandCounts)}`);
    const chunkSummary = Object.fromEntries(
      Object.entries(puzzleResult.chunkCounts).sort(([a], [b]) => a.localeCompare(b)),
    );
    console.log(`    by chunk: ${JSON.stringify(chunkSummary)}`);
    for (const base of COACH_WEAKNESS_KEYS) {
      const row = WEAKNESS_BANDS.map((band) => chunkSummary[`${base}/${band}`] ?? 0);
      console.log(`    ${base.padEnd(18)} ${row.join(" ")} (bands 800-999..1600-1800)`);
    }
  }
  if (packResult) {
    console.log(
      `  packs: core ${packResult.coreRaw} B (dailyCount ${packResult.dailyCount}), ${packResult.chunkCount} chunks (${packResult.chunkRaw} B raw); reassembly equals puzzles.json`,
    );
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(`FAIL: validator crashed: ${error instanceof Error ? error.stack : error}`);
  process.exit(1);
});
