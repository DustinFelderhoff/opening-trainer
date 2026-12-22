// Builds app/content/puzzles/puzzles.json (schema 3) from three puzzle sources:
//   A. the CC0 Lichess puzzle database (streamed, selected per weakness/focus cell);
//   B. puzzles mined with Stockfish from CC0 Lichess open-database games
//      (scripts/build-masters-puzzles.mjs, cached in .cache/masters-mined.json),
//      provenance sidecar in puzzles/masters-meta.json;
//   C. LLM-generated puzzles (model-authored, Stockfish-gated) from
//      puzzles/llm-verified.json (written by scripts/validate-llm-puzzles.mjs from
//      puzzles/llm-candidates.json), added on top of the cell quotas.
// Personal puzzles from the user's own Chess.com games are added at runtime from the
// coach pack and are not part of these files.
//
// Record shape = the LPK1 puzzle record fields (work/size/FORMATS.md 1.2):
//   { id, fen, moves, rating, band, focus, themes, openingTags, popularity, nbPlays }
// so app/content/packs/puzzles/*.lpk can reassemble to exactly these records.
//
// Selection (deterministic, selectionVersion 4):
//   - london / caro-kann opening chunks keep the band quotas below (20 per band);
//   - each coach weakness cell (8 motifs x bands 800-999..1600-1800) is filled to 150:
//     mined puzzles first (from the cache, capped 24 per cell in bands 800-1599), Lichess
//     puzzles fill the remainder. Lichess puzzles are classified into weakness keys with
//     scripts/lib/chunks.mjs from the dataset's own theme tags (+ first-move facts).
//     A cell short of real supply is left short (never padded); hanging_pawn/800-999 has
//     only 24 mined + 61 Lichess candidates (85).
//   - quality floor for Lichess puzzles: NbPlays >= 80, Popularity >= 50;
//     preference = popularity + 8*log10(nbPlays) + 2*(rule-relevant theme count)
//     + 3*(has London/Caro opening tag), ties by PuzzleId.
//   - verified LLM records (ids lm-*) are appended on top of the quotas (never replacing
//     CC0 picks); duplicates by id or (fen + moves) are skipped.
//
// Usage:
//   node scripts/build-puzzles.mjs                  # build from caches (mines if no cache)
//   node scripts/build-puzzles.mjs --refresh        # re-download the puzzle .zst
//   node scripts/build-puzzles.mjs --refresh-masters # re-mine masters from network
//   node scripts/build-puzzles.mjs --stats          # candidate counts only (no write)

import { createReadStream } from "node:fs";
import { mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createZstdDecompress } from "node:zlib";
import { Chess } from "chess.js";
import {
  loadMastersMined,
  MASTERS_BAND_RULE,
  MASTERS_ENGINE_DEPTH,
  MASTERS_ENGINE_MULTIPV,
  MASTERS_LICENSE,
  MASTERS_MAX_BYTES,
  MASTERS_MAX_PV_PLIES,
  MIN_ELO as MASTERS_MIN_ELO,
  MASTERS_MONTH,
  MASTERS_PAGE,
  MASTERS_SOURCE_ID,
  MASTERS_URL,
  MINED_CELL_CAP,
} from "./build-masters-puzzles.mjs";
import {
  COACH_WEAKNESS_KEYS,
  chunkKeyOf,
  weaknessKeyOf,
  weaknessKeyFromParts,
} from "./lib/chunks.mjs";

const SOURCE_URL = "https://database.lichess.org/lichess_db_puzzle.csv.zst";
const SOURCE_PAGE = "https://database.lichess.org/#puzzles";
const SOURCE_NAME = "Lichess puzzle database (database.lichess.org)";
const SOURCE_LICENSE =
  "CC0 1.0 Public Domain Dedication (stated on https://database.lichess.org/ : 'Database exports are released under the Creative Commons CC0 license.')";
const USER_AGENT = "Mozilla/5.0 opening-trainer-content-builder";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const CACHE_FILE = path.join(CONTENT_ROOT, ".cache", "lichess_db_puzzle.csv.zst");
const OUTPUT_FILE = path.join(CONTENT_ROOT, "puzzles", "puzzles.json");
const MASTERS_META_FILE = path.join(CONTENT_ROOT, "puzzles", "masters-meta.json");
const LLM_CANDIDATES_FILE = path.join(CONTENT_ROOT, "puzzles", "llm-candidates.json");
const LLM_VERIFIED_FILE = path.join(CONTENT_ROOT, "puzzles", "llm-verified.json");
let lichessMeta = null;

export const LICHESS_SOURCE_ID = "lichess-puzzle-db";
export const LLM_SOURCE_ID = "llm-generated";
const SCHEMA_VERSION = 3;
const SELECTION_VERSION = 4;

// Opening chunks: 20 puzzles per band each (100 London + 100 Caro-Kann over 5 bands).
// The repository is dominated by the coach weakness cells below (8 motifs x 5 bands x 150
// = 6000 planned; hanging_pawn/800-999 is supply-bound at 85) plus 42 verified LLM records.
// This keeps puzzles.json inside its source budget and the compact storage inside budget v9.
export const LONDON_QUOTAS = {
  "800-999": 20,
  "1000-1199": 20,
  "1200-1399": 20,
  "1400-1599": 20,
  "1600-1800": 20,
};
export const CARO_QUOTAS = {
  "800-999": 20,
  "1000-1199": 20,
  "1200-1399": 20,
  "1400-1599": 20,
  "1600-1800": 20,
};
export const WEAKNESS_BANDS = ["800-999", "1000-1199", "1200-1399", "1400-1599", "1600-1800"];
export const WEAKNESS_CELL_QUOTA = 150;
const CELL_CAP = 260; // retained top candidates per cell; must exceed WEAKNESS_CELL_QUOTA

const MIN_NB_PLAYS = 80;
const MIN_POPULARITY = 50;

// Themes kept on a Lichess record: the tags used by the weakness rules plus a small
// set of display tags. Everything else is dropped to keep the source JSON compact
// (the chunk classification does not change: it only uses tags kept here).
const KEEP_THEME_TAGS = new Set([
  "opening",
  "mate", "mateIn1", "mateIn2", "mateIn3", "mateIn4", "mateIn5",
  "hangingPiece", "trappedPiece",
  "fork", "pin", "skewer",
  "kingsideAttack", "queensideAttack", "exposedKing", "backRankMate", "smotheredMate", "attackingF2F7",
  "capturingDefender", "deflection", "attraction", "clearance", "xRayAttack", "interference", "discoveredAttack", "doubleCheck",
  "middlegame",
]);

const BANDS = [
  { id: "800-999", min: 800, max: 999 },
  { id: "1000-1199", min: 1000, max: 1199 },
  { id: "1200-1399", min: 1200, max: 1399 },
  { id: "1400-1599", min: 1400, max: 1599 },
  { id: "1600-1800", min: 1600, max: 1800 },
];
const LONDON_OPENING_RE = /^London_System($|_)/;
const CARO_OPENING_RE = /^Caro-Kann_Defense($|_)/;

function bandFor(rating) {
  return BANDS.find((band) => rating >= band.min && rating <= band.max) ?? null;
}

function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      fields.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  fields.push(current);
  return fields;
}

async function head() {
  const response = await fetch(SOURCE_URL, { method: "HEAD", headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`HEAD ${SOURCE_URL} -> HTTP ${response.status}`);
  const size = Number(response.headers.get("content-length"));
  if (!Number.isFinite(size) || size <= 0) throw new Error("Source did not report a content length.");
  return {
    size,
    lastModified: response.headers.get("last-modified"),
    etag: response.headers.get("etag"),
  };
}

async function ensureCache(refresh) {
  // Offline-friendly: a complete-looking cache file is used as-is with no network request.
  if (!refresh) {
    try {
      const info = await stat(CACHE_FILE);
      if (info.size > 0) {
        console.log(`Using cached database (${info.size} bytes, no network check).`);
        return { size: info.size, lastModified: null, etag: null, offline: true };
      }
    } catch {
      // not cached yet
    }
  }
  const meta = await head();
  let have = 0;
  if (!refresh) {
    try {
      const info = await stat(CACHE_FILE);
      if (info.size > 0 && info.size < meta.size) {
        have = info.size;
        console.log(`Resuming download at ${(have / 1048576).toFixed(1)} MB of ${(meta.size / 1048576).toFixed(1)} MB.`);
      }
    } catch {
      // not cached yet
    }
  }
  await mkdir(path.dirname(CACHE_FILE), { recursive: true });
  if (have === 0) await writeFile(CACHE_FILE, new Uint8Array(0));
  const started = Date.now();
  let lastLog = 0;
  let attempt = 0;
  while (have < meta.size) {
    attempt += 1;
    if (attempt > 12) throw new Error("Too many download attempts.");
    try {
      const headers = { "User-Agent": USER_AGENT };
      if (have > 0) headers.Range = `bytes=${have}-`;
      const response = await fetch(SOURCE_URL, { headers });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after"));
        const waitMs = Math.min(60000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000 * attempt);
        console.warn(`  HTTP 429 rate limit, waiting ${Math.round(waitMs / 1000)}s...`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }
      if (response.status !== 206 && !(response.status === 200 && have === 0)) {
        throw new Error(`HTTP ${response.status}`);
      }
      if (response.status === 200 && have > 0) {
        have = 0;
        await writeFile(CACHE_FILE, new Uint8Array(0));
      }
      const out = await open(CACHE_FILE, "r+");
      try {
        for await (const chunk of response.body) {
          const buffer = Buffer.from(chunk);
          await out.write(buffer, 0, buffer.length, have);
          have += buffer.length;
          if (have - lastLog >= 32 * 1024 * 1024 || have >= meta.size) {
            lastLog = have;
            const seconds = Math.max(1, (Date.now() - started) / 1000);
            const speed = (have / 1048576 / seconds).toFixed(2);
            console.log(`  ${(have / 1048576).toFixed(1)} / ${(meta.size / 1048576).toFixed(1)} MB (${speed} MB/s avg)`);
          }
        }
      } finally {
        await out.sync().catch(() => {});
        await out.close();
      }
      if (have < meta.size) throw new Error(`connection ended early at ${have}/${meta.size}`);
      attempt = 0;
    } catch (error) {
      const waitMs = Math.min(60000, 3000 * attempt);
      console.warn(`  download error (${error instanceof Error ? error.message : error}), retrying in ${Math.round(waitMs / 1000)}s...`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  const info = await stat(CACHE_FILE);
  if (info.size !== meta.size) throw new Error(`Cached file size ${info.size} does not match ${meta.size}.`);
  return meta;
}

// The puzzle CSV is a zstd seekable archive: 36 segments, each a 12-byte skippable
// frame then a standard zstd frame. Find segment starts and decode each frame.
const SEG_MAGIC = Buffer.from("502a4d1804000000", "hex");
const FRAME_MAGIC = Buffer.from("28b52ffd", "hex");

async function findSegments() {
  const info = await stat(CACHE_FILE);
  const size = info.size;
  const WINDOW = 4 * 1024 * 1024;
  const OVERLAP = 32;
  const file = await open(CACHE_FILE, "r");
  const buffer = Buffer.alloc(WINDOW + OVERLAP);
  const starts = [];
  try {
    let position = 0;
    let carry = 0;
    while (position < size) {
      const toRead = Math.min(WINDOW, size - position);
      const { bytesRead } = await file.read(buffer, carry, toRead, position);
      const filled = carry + bytesRead;
      for (let i = 0; i + 16 <= filled; i += 1) {
        if (buffer.compare(SEG_MAGIC, 0, 8, i, i + 8) !== 0) continue;
        if (buffer.compare(FRAME_MAGIC, 0, 4, i + 12, i + 16) !== 0) continue;
        const absolute = position - carry + i;
        if (starts.length === 0 || absolute > starts[starts.length - 1]) starts.push(absolute);
      }
      if (bytesRead === 0) break;
      position += bytesRead;
      carry = Math.min(OVERLAP, filled);
      buffer.copy(buffer, 0, filled - carry, filled);
    }
  } finally {
    await file.close();
  }
  if (starts.length === 0 || starts[0] !== 0) {
    throw new Error(`Unexpected cache format: ${starts.length} segment(s), first at ${starts[0]}`);
  }
  return starts.map((start, index) => ({
    start: start + 12,
    end: (index + 1 < starts.length ? starts[index + 1] : size) - 1,
  }));
}

async function streamRows(onRow) {
  const segments = await findSegments();
  let header = null;
  let lineNumber = 0;
  let carry = "";
  const decoder = new TextDecoder();

  function handleLine(rawLine) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    lineNumber += 1;
    if (!header) {
      header = parseCsvLine(lineNumber === 1 ? line.replace(/^\uFEFF/, "") : line);
      const expected = [
        "PuzzleId", "FEN", "Moves", "Rating", "RatingDeviation", "Popularity",
        "NbPlays", "Themes", "GameUrl", "OpeningTags", "DailyDate",
      ];
      if (header.slice(0, 10).join(",") !== expected.slice(0, 10).join(",")) {
        throw new Error(`Unexpected CSV header: ${header.join(",")}`);
      }
      return true;
    }
    if (!line) return true;
    const fields = parseCsvLine(line);
    if (fields.length < 10) return true;
    const row = {
      id: fields[0],
      fen: fields[1],
      moves: fields[2],
      rating: Number(fields[3]),
      popularity: Number(fields[5]),
      nbPlays: Number(fields[6]),
      themes: fields[7] ? fields[7].split(" ").filter(Boolean) : [],
      openingTags: fields[9] ? fields[9].split(" ").filter(Boolean) : [],
    };
    return onRow(row) !== false;
  }

  outer: for (const segment of segments) {
    const raw = createReadStream(CACHE_FILE, { start: segment.start, end: segment.end });
    const unzip = createZstdDecompress();
    raw.pipe(unzip);
    for await (const chunk of unzip) {
      const text = carry + decoder.decode(chunk, { stream: true });
      const lines = text.split("\n");
      carry = lines.pop() ?? "";
      for (const line of lines) {
        if (!handleLine(line)) {
          raw.destroy();
          unzip.destroy();
          break outer;
        }
      }
    }
  }
  if (carry.length > 0) handleLine(carry);
}

function focusFromTags(openingTags) {
  if (openingTags.some((tag) => LONDON_OPENING_RE.test(tag))) return "london";
  if (openingTags.some((tag) => CARO_OPENING_RE.test(tag))) return "caro-kann";
  return "middlegame-tactics";
}

/**
 * Converts a CSV row into an LPK1-shaped record (or null if illegal). `focus`,
 * `themes` and `openingTags` are trimmed for the source JSON; the chunk
 * classification is recomputed by chunks.mjs from the trimmed record.
 */
function toLichessRecord(row, focus) {
  try {
    const uci = row.moves.split(" ").filter(Boolean);
    if (uci.length < 2 || uci.length % 2 !== 0) return null;
    const afterSetup = new Chess(row.fen);
    const setupMove = uci[0];
    const played = afterSetup.move({
      from: setupMove.slice(0, 2),
      to: setupMove.slice(2, 4),
      ...(setupMove.length > 4 ? { promotion: setupMove[4] } : {}),
    });
    if (!played) return null;
    const solverFen = afterSetup.fen();
    const solution = uci.slice(1);
    const replay = new Chess(solverFen);
    for (const move of solution) {
      const result = replay.move({
        from: move.slice(0, 2),
        to: move.slice(2, 4),
        ...(move.length > 4 ? { promotion: move[4] } : {}),
      });
      if (!result) return null;
    }
    const band = bandFor(row.rating);
    if (!band) return null;
    const themes = [...new Set(row.themes.filter((tag) => KEEP_THEME_TAGS.has(tag)))].slice(0, 5);
    // Keep the opening tag that identifies the opening focus (or the first tag).
    let openingTags = row.openingTags.slice(0, 1);
    if (focus === "london") {
      const tag = row.openingTags.find((t) => LONDON_OPENING_RE.test(t));
      if (tag) openingTags = [tag];
    } else if (focus === "caro-kann") {
      const tag = row.openingTags.find((t) => CARO_OPENING_RE.test(t));
      if (tag) openingTags = [tag];
    }
    return {
      id: `li-${row.id}`,
      fen: solverFen,
      moves: solution,
      rating: row.rating,
      band: band.id,
      focus,
      themes,
      openingTags,
      popularity: Number.isFinite(row.popularity) ? row.popularity : 0,
      nbPlays: Number.isFinite(row.nbPlays) ? row.nbPlays : 0,
    };
  } catch {
    return null;
  }
}

/** Fills the top-K candidates of one cell without keeping every candidate. */
class Cell {
  constructor(key, quota, cap = 160) {
    this.key = key;
    this.quota = quota;
    this.cap = cap;
    this.items = [];
    this.seen = 0;
    this.minScore = Number.NEGATIVE_INFINITY;
    this.minIndex = -1;
  }
  /** Cheap check before paying for record validation. */
  wouldAccept(score) {
    if (this.quota <= 0) return false;
    if (this.items.length < this.cap) return true;
    return score > this.minScore;
  }
  offer(score, record) {
    this.seen += 1;
    if (this.quota <= 0) return;
    if (this.items.length < this.cap) {
      this.items.push({ score, record });
      if (this.items.length === this.cap) this._recomputeMin();
      return;
    }
    if (score > this.minScore) {
      this.items[this.minIndex] = { score, record };
      this._recomputeMin();
    }
  }
  _recomputeMin() {
    let worst = 0;
    for (let i = 1; i < this.items.length; i += 1) {
      if (this.items[i].score < this.items[worst].score) worst = i;
    }
    this.minIndex = worst;
    this.minScore = this.items[worst].score;
  }
  take() {
    this.items.sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id));
    return this.items.slice(0, this.quota).map((item) => item.record);
  }
  /** All retained candidates in preference order (used to backfill cell duplicates). */
  takeAll() {
    this.items.sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id));
    return this.items.map((item) => item.record);
  }
}

function preference(row) {
  const plays = Math.log10(Math.max(1, row.nbPlays));
  const motifCount = row.themes.filter((tag) => KEEP_THEME_TAGS.has(tag)).length;
  return row.popularity + 8 * plays + 2 * motifCount;
}

const LLM_RECORD_FIELDS = [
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
const LLM_BAND_MIDPOINT = {
  "800-999": 900,
  "1000-1199": 1100,
  "1200-1399": 1300,
  "1400-1599": 1500,
  "1600-1800": 1700,
};

/**
 * Loads the LLM-verified records written by scripts/validate-llm-puzzles.mjs. They are
 * deterministic data (gate values recorded in `meta`); this function only re-checks the
 * structural invariants and the chunk routing, never re-runs Stockfish.
 */
async function loadLlmVerified() {
  let doc;
  try {
    doc = JSON.parse(await readFile(LLM_VERIFIED_FILE, "utf8"));
  } catch (error) {
    throw new Error(
      `Cannot read ${path.relative(process.cwd(), LLM_VERIFIED_FILE)} (${error instanceof Error ? error.message : error}); run "node scripts/validate-llm-puzzles.mjs" first.`,
    );
  }
  if (doc?.schema !== 1 || doc?.source?.id !== LLM_SOURCE_ID || !Array.isArray(doc.records) || !Array.isArray(doc.meta)) {
    throw new Error("llm-verified.json: unexpected schema (need schema 1, source.id 'llm-generated', records[], meta[])");
  }
  if (!/CC0/i.test(doc.source.license ?? "")) throw new Error("llm-verified.json: source.license must state CC0");
  const metaById = new Map(doc.meta.map((entry) => [entry.id, entry]));
  const records = [];
  const meta = [];
  for (const record of doc.records) {
    const keys = Object.keys(record);
    if (keys.length !== LLM_RECORD_FIELDS.length || LLM_RECORD_FIELDS.some((field) => !keys.includes(field))) {
      throw new Error(`llm-verified.json: record ${record?.id} must have exactly the LPK1 fields`);
    }
    if (typeof record.id !== "string" || !record.id.startsWith("lm-")) {
      throw new Error(`llm-verified.json: record id ${JSON.stringify(record?.id)} must start with "lm-"`);
    }
    const entry = metaById.get(record.id);
    if (!entry) throw new Error(`llm-verified.json: missing meta entry for ${record.id}`);
    if (entry.gateBand !== record.band) throw new Error(`llm-verified.json: ${record.id} band != meta.gateBand`);
    if (record.rating !== LLM_BAND_MIDPOINT[record.band]) {
      throw new Error(`llm-verified.json: ${record.id} rating must be the band midpoint`);
    }
    if (record.focus !== "middlegame-tactics" || record.openingTags.length !== 0) {
      throw new Error(`llm-verified.json: ${record.id} focus/openingTags must be middlegame-tactics / []`);
    }
    const engine = entry.engine ?? {};
    const unique =
      engine.gapWinPct >= 5 || (typeof engine.gapCp === "number" && engine.gapCp >= 80);
    if (engine.depth !== 16 || engine.multipv !== 4 || engine.bestWinPct < 55 || !unique) {
      throw new Error(`llm-verified.json: ${record.id} does not carry passing engine gate values`);
    }
    if (engine.playedMoveUci || engine.pvFirstMoveUci) {
      // optional fields; when present they must agree with the recorded solution
      if (engine.playedMoveUci && engine.playedMoveUci !== record.moves[0]) {
        throw new Error(`llm-verified.json: ${record.id} played move != moves[0]`);
      }
    }
    const chunkKey = chunkKeyOf(record);
    if (chunkKey !== `${entry.motif}/${record.band}`) {
      throw new Error(`llm-verified.json: ${record.id} routes to ${chunkKey}, meta.motif says ${entry.motif}`);
    }
    records.push({ ...record, themes: [...record.themes], openingTags: [] });
    meta.push(entry);
  }
  return { doc, records, meta };
}

async function selectPuzzles({ statsOnly }) {
  // 1. Mined masters puzzles first (they fill weakness cells up to the cell quota).
  const masters = statsOnly ? null : await loadMastersMined({ log: console.log });
  const llm = statsOnly ? null : await loadLlmVerified();
  const minedRecords = [];
  const minedMeta = [];
  const minedCellCounts = {};
  if (masters) {
    const metaById = new Map((masters.meta ?? []).map((entry) => [entry.id, entry]));
    for (const record of masters.records ?? []) {
      if (!WEAKNESS_BANDS.includes(record.band)) continue;
      const base = weaknessKeyOf(record);
      if (!COACH_WEAKNESS_KEYS.includes(base)) continue;
      const cellKey = `${base}/${record.band}`;
      if ((minedCellCounts[cellKey] ?? 0) >= MINED_CELL_CAP) continue;
      minedCellCounts[cellKey] = (minedCellCounts[cellKey] ?? 0) + 1;
      minedRecords.push(record);
      const meta = metaById.get(record.id);
      if (meta) minedMeta.push(meta);
    }
  }

  // 2. Lichess cells: london/caro quotas per band + weakness cells filled to quota.
  const cells = new Map();
  const ensureCell = (key, quota) => {
    let cell = cells.get(key);
    if (!cell || cell.quota < quota) {
      cell = new Cell(key, quota, CELL_CAP);
      if (cells.has(key) && quota > 0) cell.quota = quota;
      cells.set(key, cell);
    }
    return cell;
  };
  for (const band of Object.keys(LONDON_QUOTAS)) ensureCell(`london/${band}`, LONDON_QUOTAS[band]);
  for (const band of Object.keys(CARO_QUOTAS)) ensureCell(`caro-kann/${band}`, CARO_QUOTAS[band]);
  for (const base of COACH_WEAKNESS_KEYS) {
    for (const band of WEAKNESS_BANDS) {
      const key = `${base}/${band}`;
      ensureCell(key, WEAKNESS_CELL_QUOTA - (minedCellCounts[key] ?? 0));
    }
  }

  let rows = 0;
  let candidates = 0;
  await streamRows((row) => {
    rows += 1;
    if (!statsOnly && rows % 1500000 === 0) console.log(`  scanned ${rows} rows...`);
    if (!Number.isFinite(row.rating) || row.rating < 800 || row.rating > 1800) return;
    if (row.nbPlays < MIN_NB_PLAYS || row.popularity < MIN_POPULARITY) return;
    const band = bandFor(row.rating);
    if (!band) return;
    const focus = focusFromTags(row.openingTags);
    if (focus === "london" || focus === "caro-kann") {
      const key = `${focus}/${band.id}`;
      if (!cells.has(key)) return;
      const score = preference(row) + 3;
      if (!cells.get(key).wouldAccept(score)) return;
      const record = toLichessRecord(row, focus);
      if (!record) return;
      candidates += 1;
      cells.get(key).offer(score, record);
      return;
    }
    // Middlegame: only bands 800-1599 have weakness cell quotas. Cheap pure
    // classification first (no chess.js); only promising candidates are validated.
    if (!WEAKNESS_BANDS.includes(band.id)) return;
    const moveParts = row.moves.split(" ");
    if (moveParts.length < 2) return;
    const themes = row.themes.filter((tag) => KEEP_THEME_TAGS.has(tag));
    const base = weaknessKeyFromParts(focus, themes, row.fen, moveParts[1]);
    if (!COACH_WEAKNESS_KEYS.includes(base)) return;
    const key = `${base}/${band.id}`;
    const cell = cells.get(key);
    if (!cell) return;
    const score = preference(row);
    if (!cell.wouldAccept(score)) return;
    const record = toLichessRecord(row, focus);
    if (!record) return;
    if (chunkKeyOf(record) !== key) return;
    candidates += 1;
    cell.offer(score, record);
  });

  const cellSummary = {};
  for (const [key, cell] of [...cells.entries()].sort()) {
    cellSummary[key] = { seen: cell.seen, quota: cell.quota, kept: cell.items.length };
  }
  if (statsOnly) {
    console.log(`rows scanned: ${rows}, candidate records: ${candidates}`);
    for (const [key, s] of Object.entries(cellSummary)) {
      console.log(`  ${key.padEnd(32)} seen ${String(s.seen).padStart(7)} quota ${String(s.quota).padStart(3)} kept ${s.kept}`);
    }
    return null;
  }

  // Combine, dedupe by id and (fen + moves). Mined first, then each cell's candidates in
  // preference order; a duplicate is skipped and the next candidate backfills the cell,
  // so every cell reaches its quota whenever enough unique candidates exist.
  const all = [];
  const seenIds = new Set();
  const seenPos = new Set();
  let duplicatesDropped = 0;
  const addRecord = (record) => {
    const posKey = `${record.fen}|${record.moves.join(" ")}`;
    if (seenIds.has(record.id) || seenPos.has(posKey)) return false;
    seenIds.add(record.id);
    seenPos.add(posKey);
    all.push(record);
    return true;
  };
  for (const record of minedRecords) addRecord(record);

  const cellShortfalls = {};
  for (const [key, cell] of [...cells.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const ordered = cell.takeAll();
    let taken = 0;
    for (const record of ordered) {
      if (taken >= cell.quota) break;
      if (chunkKeyOf(record) !== key) {
        throw new Error(`internal: record ${record.id} classified as ${chunkKeyOf(record)}, expected ${key}`);
      }
      if (addRecord(record)) taken += 1;
      else duplicatesDropped += 1;
    }
    // cell.quota is the Lichess remainder after the mined records already added to the cell.
    if (taken < cell.quota) {
      cellShortfalls[key] = { quota: cell.quota, taken, kept: ordered.length };
    }
  }
  for (const [key, s] of Object.entries(cellShortfalls)) {
    console.warn(
      `  WARNING: ${key} has ${s.taken}/${s.quota} remaining-quota Lichess candidates (supply-bound, not padded)`,
    );
  }
  // Verified LLM records (lm-*) are added on top of the quotas; never replace CC0 picks.
  let llmAdded = 0;
  let llmSkippedDuplicate = 0;
  for (const record of llm?.records ?? []) {
    if (addRecord(record)) llmAdded += 1;
    else llmSkippedDuplicate += 1;
  }
  all.sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));

  const bySource = {};
  const byFocus = {};
  const byBand = {};
  const byChunk = {};
  for (const record of all) {
    const source = record.id.startsWith("li-")
      ? LICHESS_SOURCE_ID
      : record.id.startsWith("lx-")
        ? MASTERS_SOURCE_ID
        : LLM_SOURCE_ID;
    bySource[source] = (bySource[source] ?? 0) + 1;
    byFocus[record.focus] = (byFocus[record.focus] ?? 0) + 1;
    byBand[record.band] = (byBand[record.band] ?? 0) + 1;
    const key = chunkKeyOf(record);
    byChunk[key] = (byChunk[key] ?? 0) + 1;
  }

  const sortedSources = [
    {
      id: LICHESS_SOURCE_ID,
      name: SOURCE_NAME,
      url: SOURCE_URL,
      page: SOURCE_PAGE,
      license: SOURCE_LICENSE,
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      fileLastModified: lichessMeta?.lastModified ?? null,
      fileSizeBytes: lichessMeta?.size ?? null,
      note: "Puzzle id kept as sourceId (id = 'li-' + PuzzleId). Provenance is internal; no attribution is displayed in the app.",
    },
    {
      id: MASTERS_SOURCE_ID,
      name: masters?.source?.name ?? `Lichess open database standard rated games, ${MASTERS_MONTH} (first ${(MASTERS_MAX_BYTES / 1048576).toFixed(0)} MB prefix)`,
      url: MASTERS_URL,
      page: MASTERS_PAGE,
      license: MASTERS_LICENSE,
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      month: MASTERS_MONTH,
      note: "Mined with Stockfish; rating is an estimate (band midpoint), not a measured rating. Details in puzzles/masters-meta.json.",
    },
    {
      id: LLM_SOURCE_ID,
      name: llm?.doc?.source?.name ?? "LLM-generated puzzles (verified subset)",
      generator: "scripts/validate-llm-puzzles.mjs",
      model: llm?.doc?.source?.model ?? null,
      date: llm?.doc?.source?.date ?? null,
      license: llm?.doc?.source?.license ?? "",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      verifiedFile: "puzzles/llm-verified.json",
      candidatesFile: "puzzles/llm-candidates.json",
      counters: llm?.doc?.counters ?? null,
      gate: llm?.doc?.gate ?? null,
      note: "Original positions composed by the model (no third-party source), engine-gated with the same Stockfish uniqueness gate as mined puzzles; added on top of the CC0 cell quotas (ids lm-*). rating is an estimate (band midpoint), not a measured rating. Per-record gate numbers are in puzzles/llm-verified.json meta[].",
    },
  ];

  const output = {
    schema: SCHEMA_VERSION,
    selectionVersion: SELECTION_VERSION,
    sources: sortedSources,
    generator:
      "app/content/scripts/build-puzzles.mjs + scripts/build-masters-puzzles.mjs + scripts/validate-llm-puzzles.mjs",
    selection: {
      lichess: {
        qualityFloor: { minNbPlays: MIN_NB_PLAYS, minPopularity: MIN_POPULARITY },
        londonQuotas: LONDON_QUOTAS,
        caroKannQuotas: CARO_QUOTAS,
        weaknessCellQuota: WEAKNESS_CELL_QUOTA,
        weaknessBands: WEAKNESS_BANDS,
        weaknessKeys: COACH_WEAKNESS_KEYS,
        cellCap: CELL_CAP,
        duplicatesDropped,
        cellShortfalls,
        preference:
          "popularity + 8*log10(nbPlays) + 2*(kept theme count) + 3 for london/caro; ties by PuzzleId",
        supplyRule:
          "a cell short of real supply is left short (no padding); hanging_pawn/800-999 has 85 candidates (24 mined + 61 Lichess)",
        recordFields:
          "LPK1 record fields: id, fen, moves, rating, band, focus, themes, openingTags, popularity, nbPlays; themes = rule-relevant dataset tags only (up to 5), openingTags = first dataset tag (up to 1)",
      },
      masters: masters?.selection ?? null,
      mastersBandEstimate: MASTERS_BAND_RULE,
      llm: llm
        ? {
            addedOnTopOfQuota: true,
            candidatesFile: "puzzles/llm-candidates.json",
            verifiedFile: "puzzles/llm-verified.json",
            generator: "scripts/validate-llm-puzzles.mjs",
            model: llm.doc.source.model,
            date: llm.doc.source.date,
            gate: llm.doc.gate,
            counters: llm.doc.counters,
            verified: llm.records.length,
            added: llmAdded,
            skippedDuplicate: llmSkippedDuplicate,
            bandEstimate: "same estimateBand() as the mined masters source; rating = band midpoint",
          }
        : null,
    },
    counts: { total: all.length, bySource, byFocus, byBand, byChunk },
    puzzles: all,
  };

  await mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
  const json = `${JSON.stringify(output)}\n`;
  await writeFile(OUTPUT_FILE, json, "utf8");

  // Provenance sidecar for the mined records (not packed; licence/audit evidence).
  const acceptedMinedIds = new Set(all.filter((r) => r.id.startsWith("lx-")).map((r) => r.id));
  const sidecar = {
    schema: 1,
    source: sortedSources[1],
    selection: masters?.selection ?? null,
    engine: {
      depth: MASTERS_ENGINE_DEPTH,
      multipv: MASTERS_ENGINE_MULTIPV,
      maxPvPlies: MASTERS_MAX_PV_PLIES,
      minEloBoth: MASTERS_MIN_ELO,
    },
    entries: minedMeta.filter((entry) => acceptedMinedIds.has(entry.id)),
  };
  await writeFile(MASTERS_META_FILE, `${JSON.stringify(sidecar)}\n`, "utf8");
  console.log(`Wrote ${all.length} puzzles (${(json.length / 1024).toFixed(1)} KB) to ${path.relative(process.cwd(), OUTPUT_FILE)}`);
  console.log(`Wrote ${sidecar.entries.length} masters provenance entries to ${path.relative(process.cwd(), MASTERS_META_FILE)}`);
  console.log("bySource:", bySource);
  console.log("byFocus:", byFocus);
  console.log("byBand:", byBand);
  console.log("byChunk:", JSON.stringify(byChunk, null, 1));
  return { all, byChunk };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const statsOnly = args.has("--stats");
  const refresh = args.has("--refresh");
  const meta = await ensureCache(refresh);
  lichessMeta = meta;
  if (!statsOnly) console.log(`Lichess puzzle DB cache: ${meta.size} bytes, last-modified ${meta.lastModified}`);
  await selectPuzzles({ statsOnly });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
