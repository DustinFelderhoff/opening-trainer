// Builds src/data/repertoire.json from the CC0 lichess-org/chess-openings dataset.
//
//   npm run repertoire
//
// Keeps every named line for the user's two openings:
//   - names containing "London System"     -> user plays White
//   - names starting with "Caro-Kann Defense" -> user plays Black
// Each PGN is parsed and replayed with chess.js before the SAN move list is kept.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";

const SOURCE = "lichess-org/chess-openings (CC0)";
const BASE_URL = "https://raw.githubusercontent.com/lichess-org/chess-openings/master";
const FILES = ["a", "b", "c", "d", "e"];
const OUTPUT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/data/repertoire.json",
);

async function fetchText(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "opening-trainer-repertoire-builder" },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${url}`);
      }
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      }
    }
  }
  throw lastError;
}

function parseTsv(text) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    return [];
  }
  const header = lines[0].split("\t").map((column) => column.trim());
  const ecoIndex = header.indexOf("eco");
  const nameIndex = header.indexOf("name");
  const pgnIndex = header.indexOf("pgn");
  if (ecoIndex < 0 || nameIndex < 0 || pgnIndex < 0) {
    throw new Error(`Unexpected TSV header: ${header.join(" | ")}`);
  }
  return lines.slice(1).map((line) => {
    const columns = line.split("\t");
    return {
      eco: (columns[ecoIndex] ?? "").trim(),
      name: (columns[nameIndex] ?? "").trim(),
      pgn: (columns[pgnIndex] ?? "").trim(),
    };
  });
}

function colorFor(name) {
  if (name.includes("London System")) {
    return "white";
  }
  if (name.startsWith("Caro-Kann Defense")) {
    return "black";
  }
  return null;
}

function validatePgn(pgn) {
  if (!pgn) {
    throw new Error("empty pgn");
  }
  const chess = new Chess();
  chess.loadPgn(pgn);
  const moves = chess.history();
  if (moves.length === 0) {
    throw new Error("no moves in pgn");
  }
  // Replay the SAN history on a fresh board as an independent legality check.
  const replay = new Chess();
  for (const san of moves) {
    replay.move(san);
  }
  return moves;
}

function slug(value) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const usedIds = new Map();
function makeId(eco, name) {
  const base = `${eco.toLowerCase()}-${slug(name)}`;
  const count = (usedIds.get(base) ?? 0) + 1;
  usedIds.set(base, count);
  return count === 1 ? base : `${base}-${count}`;
}

async function main() {
  const rows = [];
  for (const file of FILES) {
    const url = `${BASE_URL}/${file}.tsv`;
    const text = await fetchText(url);
    rows.push(...parseTsv(text));
    console.log(`Fetched ${file}.tsv (${rows.length} rows so far)`);
  }

  const openings = [];
  const skipped = [];
  for (const row of rows) {
    const color = colorFor(row.name);
    if (!color) {
      continue;
    }
    try {
      const moves = validatePgn(row.pgn);
      openings.push({
        id: makeId(row.eco, row.name),
        name: row.name,
        eco: row.eco,
        color,
        moves,
      });
    } catch (error) {
      skipped.push({
        name: row.name,
        eco: row.eco,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  openings.sort(
    (a, b) =>
      (a.color === b.color ? 0 : a.color === "white" ? -1 : 1) ||
      a.eco.localeCompare(b.eco) ||
      a.name.localeCompare(b.name),
  );

  const repertoire = {
    source: SOURCE,
    generated: new Date().toISOString(),
    openings,
  };

  await mkdir(path.dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, `${JSON.stringify(repertoire, null, 2)}\n`, "utf8");

  const london = openings.filter((opening) => opening.color === "white");
  const caroKann = openings.filter((opening) => opening.color === "black");
  console.log("");
  console.log(`London System (White): ${london.length} lines`);
  console.log(`Caro-Kann Defense (Black): ${caroKann.length} lines`);
  console.log(`Total: ${openings.length} lines`);
  console.log(`Skipped invalid rows: ${skipped.length}`);
  for (const entry of skipped) {
    console.warn(`  skipped ${entry.eco} ${entry.name}: ${entry.reason}`);
  }
  console.log(`Wrote ${path.relative(process.cwd(), OUTPUT)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
