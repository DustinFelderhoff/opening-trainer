// Builds src/data/repertoire.json from the CC0 lichess-org/chess-openings dataset.
//
//   npm run repertoire
//
// Keeps every named line for the user's two original openings:
//   - names containing "London System"     -> user plays White (group "London System")
//   - names starting with "Caro-Kann Defense" -> user plays Black (group "Caro-Kann Defense")
//   (these two groups are processed first, in dataset order, so every existing line id
//    stays byte-identical; saved progress keys on those ids)
// Plus a curated, dataset-verified set of 8 lines for each additional opening
// (NEW_OPENINGS below: exact eco|name|pgn rows from the CC0 dataset; the script fails
// if any row is missing). Each PGN is parsed and replayed with chess.js before the SAN
// move list is kept.
//
// Output: compact tuple rows (name, eco, colour bit, group index, space-joined moves)
// decoded by src/data/index.ts / src/data/compact.ts; line ids are derived in array
// order with numeric suffixes on collisions and the 3 Maróczy ids patched by idFix.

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

function groupFor(name) {
  if (name.includes("London System")) return "London System";
  if (name.startsWith("Caro-Kann Defense")) return "Caro-Kann Defense";
  return null;
}

// Additional openings (curated from the same CC0 dataset, 2026-12-22). Rows are exact
// "ECO|name|pgn" keys; every key must exist in the fetched TSV files.
export const NEW_OPENINGS = [
  {
    group: "Italian Game",
    color: "white",
    rows: [
      "C50|Italian Game|1. e4 e5 2. Nf3 Nc6 3. Bc4",
      "C50|Italian Game: Giuoco Piano|1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5",
      "C50|Italian Game: Giuoco Pianissimo|1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3",
      "C50|Italian Game: Giuoco Pianissimo, Normal|1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5",
      "C53|Italian Game: Classical Variation|1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3",
      "C54|Italian Game: Classical Variation, Giuoco Pianissimo|1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3",
      "C55|Italian Game: Two Knights Defense|1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6",
      "C51|Italian Game: Evans Gambit|1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. b4",
    ],
  },
  {
    group: "Queen's Gambit",
    color: "white",
    rows: [
      "D06|Queen's Gambit|1. d4 d5 2. c4",
      "D30|Queen's Gambit Declined|1. d4 d5 2. c4 e6",
      "D50|Queen's Gambit Declined: Modern Variation|1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5",
      "D53|Queen's Gambit Declined|1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7",
      "D35|Queen's Gambit Declined: Exchange Variation|1. d4 Nf6 2. c4 e6 3. Nc3 d5 4. cxd5",
      "D35|Queen's Gambit Declined: Exchange Variation, Positional Variation|1. d4 Nf6 2. c4 e6 3. Nc3 d5 4. cxd5 exd5 5. Bg5",
      "D20|Queen's Gambit Accepted|1. d4 d5 2. c4 dxc4",
      "D23|Queen's Gambit Accepted|1. d4 d5 2. c4 dxc4 3. Nf3 Nf6",
    ],
  },
  {
    group: "French Defense",
    color: "black",
    rows: [
      "C00|French Defense|1. e4 e6",
      "C00|French Defense|1. e4 e6 2. d4 d5",
      "C01|French Defense: Exchange Variation|1. e4 e6 2. d4 d5 3. exd5",
      "C02|French Defense: Advance Variation|1. e4 e6 2. d4 d5 3. e5",
      "C02|French Defense: Advance Variation|1. e4 e6 2. d4 d5 3. e5 c5",
      "C03|French Defense: Tarrasch Variation|1. e4 e6 2. d4 d5 3. Nd2",
      "C11|French Defense: Classical Variation|1. e4 e6 2. d4 d5 3. Nc3 Nf6",
      "C15|French Defense: Winawer Variation|1. e4 e6 2. d4 d5 3. Nc3 Bb4",
    ],
  },
  {
    group: "Sicilian Defense",
    color: "black",
    rows: [
      "B20|Sicilian Defense|1. e4 c5",
      "B27|Sicilian Defense|1. e4 c5 2. Nf3",
      "B50|Sicilian Defense|1. e4 c5 2. Nf3 d6 3. d4",
      "B30|Sicilian Defense: Old Sicilian|1. e4 c5 2. Nf3 Nc6",
      "B22|Sicilian Defense: Alapin Variation|1. e4 c5 2. c3",
      "B23|Sicilian Defense: Closed|1. e4 c5 2. Nc3",
      "B32|Sicilian Defense: Accelerated Dragon|1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6",
      "B90|Sicilian Defense: Najdorf Variation|1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6",
    ],
  },
  {
    group: "Scandinavian Defense",
    color: "black",
    rows: [
      "B01|Scandinavian Defense|1. e4 d5",
      "B01|Scandinavian Defense: Main Line|1. e4 d5 2. exd5 Qxd5 3. Nc3 Qa5",
      "B01|Scandinavian Defense: Modern Variation|1. e4 d5 2. exd5 Nf6",
      "B01|Scandinavian Defense: Modern Variation|1. e4 d5 2. exd5 Nf6 3. d4",
      "B01|Scandinavian Defense: Gubinsky-Melts Defense|1. e4 d5 2. exd5 Qxd5 3. Nc3 Qd6",
      "B01|Scandinavian Defense: Valencian Variation|1. e4 d5 2. exd5 Qxd5 3. Nc3 Qd8",
      "B01|Scandinavian Defense: Valencian Variation, Main Line|1. e4 d5 2. exd5 Qxd5 3. Nc3 Qd8 4. d4 Nf6 5. Nf3 Bg4",
      "B01|Scandinavian Defense: Richter Variation|1. e4 d5 2. exd5 Nf6 3. d4 g6",
    ],
  },
];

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

// Smaller id slug used by the runtime loader (no NFKD): non-ASCII characters
// collapse to "-", so the 3 Maróczy lines are recovered through idFix.
function compactSlug(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function compactRepertoire(repertoire) {
  const groups = [];
  const groupIndex = new Map();
  for (const opening of repertoire.openings) {
    if (!groupIndex.has(opening.group)) {
      groupIndex.set(opening.group, groups.length);
      groups.push(opening.group);
    }
  }
  const used = new Map();
  const idFix = {};
  for (const opening of repertoire.openings) {
    const base = `${opening.eco.toLowerCase()}-${compactSlug(opening.name)}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const derived = count === 1 ? base : `${base}-${count}`;
    if (derived !== opening.id) {
      idFix[derived] = opening.id;
    }
  }
  return {
    source: repertoire.source,
    generated: repertoire.generated,
    groups,
    idFix,
    openings: repertoire.openings.map((opening) => [
      opening.name,
      opening.eco,
      opening.color === "black" ? 1 : 0,
      groupIndex.get(opening.group),
      opening.moves.join(" "),
    ]),
  };
}

function expandCompact(compact) {
  const used = new Map();
  return compact.openings.map(([name, eco, colorBit, groupIndex, moves]) => {
    const base = `${eco.toLowerCase()}-${compactSlug(name)}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const derived = count === 1 ? base : `${base}-${count}`;
    const id = compact.idFix[derived] ?? derived;
    const group = compact.groups[groupIndex];
    return {
      id,
      name,
      eco,
      color: colorBit === 1 ? "black" : "white",
      ...(typeof group === "string" ? { group } : {}),
      moves: moves.split(" "),
    };
  });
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
  // Pass 1: London System + Caro-Kann Defense, every matching row, unchanged rules.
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
        group: groupFor(row.name),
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
  // Pass 2: curated additional openings (exact eco|name|pgn rows).
  const rowIndex = new Map();
  for (const row of rows) {
    const key = `${row.eco}|${row.name}|${row.pgn}`;
    const list = rowIndex.get(key) ?? [];
    list.push(row);
    rowIndex.set(key, list);
  }
  for (const spec of NEW_OPENINGS) {
    for (const key of spec.rows) {
      const matches = rowIndex.get(key);
      if (!matches || matches.length !== 1) {
        throw new Error(
          `NEW_OPENINGS ${spec.group}: expected exactly one dataset row for "${key}", found ${matches?.length ?? 0}`,
        );
      }
      const row = matches[0];
      const moves = validatePgn(row.pgn);
      openings.push({
        id: makeId(row.eco, row.name),
        name: row.name,
        eco: row.eco,
        color: spec.color,
        group: spec.group,
        moves,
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

  // Compact tuple rows; readable diffs, smaller bundle; decoded by src/data/compact.ts.
  const compact = compactRepertoire(repertoire);
  const rows = compact.openings.map((row) => `    ${JSON.stringify(row)}`);
  const fixes = Object.entries(compact.idFix).map(
    ([from, to]) => `    ${JSON.stringify(from)}: ${JSON.stringify(to)}`,
  );
  const text = `{\n  "source": ${JSON.stringify(compact.source)},\n  "generated": ${JSON.stringify(compact.generated)},\n  "groups": ${JSON.stringify(compact.groups)},\n  "idFix": {\n${fixes.join(",\n")}\n  },\n  "openings": [\n${rows.join(",\n")}\n  ]\n}\n`;
  // Round-trip check: the compact text must decode to the exact openings (all ids/fields).
  const parsed = JSON.parse(text);
  const decoded = expandCompact(parsed);
  if (JSON.stringify(decoded) !== JSON.stringify(openings)) {
    throw new Error("repertoire serialisation round-trip mismatch");
  }
  await mkdir(path.dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, text, "utf8");

  const byGroup = new Map();
  for (const opening of openings) {
    byGroup.set(opening.group, (byGroup.get(opening.group) ?? 0) + 1);
  }
  console.log("");
  for (const [group, count] of byGroup) {
    const color = openings.find((opening) => opening.group === group).color;
    console.log(`${group} (${color === "white" ? "White" : "Black"}): ${count} lines`);
  }
  console.log(`Total: ${openings.length} lines (${openings.filter((o) => o.color === "white").length} White / ${openings.filter((o) => o.color === "black").length} Black)`);
  console.log(`Bytes written: ${Buffer.byteLength(text, "utf8")}`);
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
