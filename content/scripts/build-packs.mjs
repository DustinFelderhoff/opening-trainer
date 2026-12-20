// Builds the LPK1 puzzle packs for the app:
//   app/content/packs/puzzles/core.lpk            always-precached core
//   app/content/packs/puzzles/<base>__<band>.lpk  one lazy chunk per (area, band)
//
// Offline, token-free, deterministic: reads app/content/puzzles/puzzles.json (schema 3,
// LPK1 record fields) and writes the packs. Encoding uses the reference LPK1 codec in
// tools/size/lib/codec.mjs (read-only import).
//
// Chunk areas: london, caro-kann, and the coach weakness motifs
// (missed_mate, hanging_piece, missed_capture, king_safety, hanging_pawn, allowed_fork,
// allowed_pin, opening_pawn_move) plus the fallback middlegame-tactics, per band
// (scripts/lib/chunks.mjs). Every puzzle is in exactly one chunk; each chunk record
// carries its originalIndex so chunks reassemble to puzzles.json exactly.
//
// Core contents (work/size/FORMATS.md 1.3 + user requirement):
//   header metadata, packType "puzzle-core", dailyCount, dailyIndexes, manifest (all
//   chunks: key, base, band, count, rawBytes, ratings [min,max], motifs = primary
//   weakness histogram of the chunk) and the puzzle-of-the-day pool: 365 records.
//   The pool is the documented deterministic subset "365 shortest LPK1-encoded records,
//   ties by source index" (sorted back into source order); dailyCount = 365 and
//   dailyIndexes = their source indexes. The app picks
//   puzzle-of-the-day = core.puzzles[daysSinceEpoch % core.dailyCount], so POTD works
//   offline with no chunk fetched and no puzzle repeats within a 365-day window.
//
// Usage:
//   node scripts/build-packs.mjs

import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodePuzzlePack, decodePuzzlePack } from "../../../tools/size/lib/codec.mjs";
import {
  chunkBaseKeyOf,
  chunkKeyOf,
  primaryWeaknessKeyOf,
  BANDS,
} from "./lib/chunks.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(CONTENT_ROOT, "../..");
const PUZZLES_FILE = path.join(CONTENT_ROOT, "puzzles", "puzzles.json");
const PACKS_DIR = path.join(CONTENT_ROOT, "packs", "puzzles");
export const DAILY_COUNT = 365;

export async function buildPacks() {
  const doc = JSON.parse(await readFile(PUZZLES_FILE, "utf8"));
  const puzzles = doc.puzzles;
  if (!Array.isArray(puzzles) || puzzles.length === 0) throw new Error("puzzles.json has no puzzles");

  // Group every puzzle into exactly one chunk.
  const buckets = new Map();
  puzzles.forEach((puzzle, index) => {
    const key = chunkKeyOf(puzzle);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ puzzle, index });
  });
  const keys = [...buckets.keys()].sort((a, b) => a.localeCompare(b));

  await mkdir(PACKS_DIR, { recursive: true });
  // Remove stale .lpk files so the directory always equals this build.
  for (const name of await readdir(PACKS_DIR)) {
    if (name.endsWith(".lpk")) await unlink(path.join(PACKS_DIR, name));
  }

  const manifest = [];
  const chunkFiles = [];
  for (const key of keys) {
    const entries = buckets.get(key);
    const base = chunkBaseKeyOf(entries[0].puzzle);
    const band = entries[0].puzzle.band;
    const chunkDoc = {
      schema: doc.schema,
      packType: "puzzle-chunk",
      chunkKey: key,
      chunkBase: base,
      chunkBand: band,
      source: "puzzle-pack-core",
      puzzles: entries.map((entry) => entry.puzzle),
    };
    const buf = encodePuzzlePack(chunkDoc, { indexes: entries.map((entry) => entry.index) });
    const decoded = decodePuzzlePack(buf);
    if (decoded.puzzles.length !== entries.length) throw new Error(`encode mismatch for ${key}`);
    const fileName = `${base}__${band}.lpk`;
    await writeFile(path.join(PACKS_DIR, fileName), buf);
    const motifs = {};
    for (const entry of entries) {
      const motif = primaryWeaknessKeyOf(entry.puzzle);
      motifs[motif] = (motifs[motif] ?? 0) + 1;
    }
    manifest.push({
      key,
      base,
      band,
      count: entries.length,
      rawBytes: buf.length,
      ratings: [
        Math.min(...entries.map((entry) => entry.puzzle.rating)),
        Math.max(...entries.map((entry) => entry.puzzle.rating)),
      ],
      motifs: Object.fromEntries(Object.entries(motifs).sort(([a], [b]) => a.localeCompare(b))),
    });
    chunkFiles.push({ key, fileName, rawBytes: buf.length, count: entries.length });
  }

  // Puzzle-of-the-day pool: documented deterministic subset = the 366 shortest
  // LPK1-encoded records (ties by source index), then put back in source order.
  const sized = puzzles.map((puzzle, index) => ({
    index,
    puzzle,
    encodedBytes: encodePuzzlePack({ puzzles: [puzzle] }).length,
  }));
  const dailyCount = Math.min(DAILY_COUNT, puzzles.length);
  const chosen = [...sized]
    .sort((a, b) => a.encodedBytes - b.encodedBytes || a.index - b.index)
    .slice(0, dailyCount)
    .sort((a, b) => a.index - b.index);
  const dailyIndexes = chosen.map((entry) => entry.index);
  const dailyPuzzles = chosen.map((entry) => entry.puzzle);
  const coreDoc = {
    schema: doc.schema,
    selectionVersion: doc.selectionVersion,
    packType: "puzzle-core",
    source: "puzzle-pack-core",
    dailyCount,
    dailyIndexes,
    manifest,
    puzzles: dailyPuzzles,
  };
  // Core has no per-record originalIndex: dailyIndexes is the authoritative mapping.
  const core = encodePuzzlePack(coreDoc);
  const decodedCore = decodePuzzlePack(core);
  if (decodedCore.puzzles.length !== dailyCount) throw new Error("core encode mismatch");
  await writeFile(path.join(PACKS_DIR, "core.lpk"), core);

  return {
    core: { rawBytes: core.length, count: dailyCount, dailyIndexes },
    chunks: chunkFiles,
    manifest,
    totalPuzzles: puzzles.length,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  buildPacks()
    .then((result) => {
      const chunkRaw = result.chunks.reduce((sum, c) => sum + c.rawBytes, 0);
      console.log(
        `Wrote core.lpk (${result.core.rawBytes} B, dailyCount ${result.core.count}) + ${result.chunks.length} chunks (${chunkRaw} B) to ${path.relative(REPO_ROOT, PACKS_DIR)}`,
      );
      for (const entry of result.manifest) {
        console.log(
          `  ${`${entry.base}__${entry.band}.lpk`.padEnd(34)} ${String(entry.count).padStart(4)} puzzles  ${String(entry.rawBytes).padStart(6)} B  ratings ${entry.ratings[0]}-${entry.ratings[1]}  motifs ${JSON.stringify(entry.motifs)}`,
        );
      }
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.stack : error);
      process.exit(1);
    });
}
