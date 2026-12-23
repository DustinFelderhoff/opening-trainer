// Builds app/content/plans/checkpoints.json ("find the plan" checkpoint quiz).
//
// Source of every position, answer move and legal options: the bundled repertoire
// app/src/data/repertoire.json, generated from the CC0 lichess-org/chess-openings
// dataset. Prompts, options and explanations were written for this project; every
// option is replayed with chess.js and the whole set must pass the Stockfish gate in
// scripts/lib/checkpoint-gate.mjs (see validate.mjs) or the item is not shippable.
//
// Stored output is compact: schema + 10 checkpoints with id, lineId, fen, prompt,
// options, answer, explanation only. Runtime checkpoints.ts derives lineName/eco/color
// from repertoire.json via findLine(lineId), and validate.mjs re-derives the ply from
// the repertoire position/FEN. Provenance (CC0 repertoire positions + original text)
// and gate facts (Stockfish 17.1 lite-single depth 12, 50 cp tolerance, 150 cp gap)
// live in this header and the validator rather than in the payload.
//
// Distractor policy: each distractor is a legal move that the shared gate scores at
// least GATE_DISTRACTOR_GAP_CP (150 cp) worse than the answer, and the answer must be
// within GATE_ACCEPT_TOLERANCE_CP (50 cp) of the best option. This keeps the quiz
// unambiguous without claiming that the book move is the only playable move.
//
// Usage:
//   node scripts/build-plans.mjs
//   node scripts/build-plans.mjs --check   # fail if the file differs on disk

import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { readRepertoire } from "./lib/opening-repertoire.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const REPERTOIRE_FILE = path.resolve(HERE, "../../src/data/repertoire.json");
const OUTPUT_FILE = path.join(CONTENT_ROOT, "plans", "checkpoints.json");
const SCHEMA_VERSION = 1;

// Each checkpoint: repertoire line id, 0-based ply of the user's move to ask, the
// answer is taken from the line (never typed here), three legal distractors, and
// original prompt/explanation text. Every explanation states only facts checkable
// from the position (piece moves, occupied squares, attacked pawns/squares).
export const CHECKPOINTS = [
  {
    id: "london-poisoned-e3",
    lineId: "d02-london-system-poisoned-pawn-variation",
    ply: 6,
    distractors: ["Bh6", "Bc7", "Bd6"],
    prompt:
      "White to move after ...c5. Which move does this London System line play to support d4 and the bishop on f4?",
    explanation:
      "e3 moves the e-pawn from e2 to e3. The pawn on e3 defends the d4 pawn and the bishop on f4, and vacating e2 opens the f1 bishop's diagonal toward b5.",
  },
  {
    id: "london-poisoned-nc3",
    lineId: "d02-london-system-poisoned-pawn-variation",
    ply: 8,
    distractors: ["Qe2", "g4", "Nh4"],
    prompt:
      "White to move after ...Qb6. The queen on b6 attacks the b2 pawn. Which move does this London System Poisoned Pawn line play?",
    explanation:
      "Nc3 develops the b1 knight to c3, where it attacks the d5 pawn. The b2 pawn stays on b2, attacked by the queen on b6 along the b-file (b5, b4 and b3 are empty).",
  },
  {
    id: "london-nbd2",
    lineId: "d02-queen-s-pawn-game-london-system-3",
    ply: 8,
    distractors: ["Ke2", "g4", "e4"],
    prompt:
      "White to move. Which move does this London System line play to develop the b1 knight?",
    explanation:
      "Nbd2 develops the b1 knight to d2. From d2 the knight defends the knight on f3 and controls the c4 and e4 squares.",
  },
  {
    id: "london-be2",
    lineId: "a48-london-system-with-be2",
    ply: 8,
    distractors: ["g4", "Ne5", "Be5"],
    prompt:
      "White to move after ...d6. Which move does this London System line play to develop the f1 bishop?",
    explanation:
      "Be2 develops the f1 bishop to e2; the diagonal is open because the e-pawn moved to e3. From e2 the bishop eyes the b5 square along e2-d3-c4-b5 (d3 and c4 are empty).",
  },
  {
    id: "london-steinitz-dxc5",
    lineId: "d00-queen-s-pawn-game-accelerated-london-system-steinitz-countergambit-accepted",
    ply: 4,
    distractors: ["Bh6", "Bc7", "Bd6"],
    prompt:
      "White to move after 1.d4 d5 2.Bf4 c5. Black's c5 pawn attacks your d4 pawn. Which move does this Accelerated London System line play?",
    explanation:
      "dxc5 captures the c5 pawn with the d4 pawn. With the c7 square now empty (the c-pawn moved to c5), the bishop on f4 attacks the knight on b8 along f4-e5-d6-c7-b8.",
  },
  {
    id: "caro-exchange-cxd5",
    lineId: "b13-caro-kann-defense-exchange-variation-2",
    ply: 5,
    distractors: ["b6", "f5", "g5"],
    prompt:
      "White has captured on d5. Which move does this Caro-Kann Exchange line play to recapture?",
    explanation:
      "cxd5 recaptures with the c6 pawn on d5, restoring material. The d-pawn left d7 when it advanced to d5, so d7 and d6 are empty and the queen on d8 defends the pawn on d5.",
  },
  {
    id: "caro-classical-dxe4",
    lineId: "b18-caro-kann-defense-classical-variation",
    ply: 5,
    distractors: ["Bg4", "Bf5", "Bh3"],
    prompt:
      "Black to move after 1.e4 c6 2.d4 d5 3.Nd2. Which move does this Caro-Kann Classical line play?",
    explanation:
      "dxe4 captures the e4 pawn with the d5 pawn. The line continues Nxe4, when the knight recaptures the pawn on e4 and material is level again.",
  },
  {
    id: "caro-van-weersel-cxd5",
    lineId: "b10-caro-kann-defense-accelerated-panov-attack-van-weersel-attack",
    ply: 5,
    distractors: ["Na6", "Bg4", "Bf5"],
    prompt:
      "White captured on d5 with the c4 pawn. Which move does this Caro-Kann Accelerated Panov line play?",
    explanation:
      "cxd5 recaptures with the c6 pawn on d5, restoring material. The white queen on d1 is still blocked by the d2 pawn, so the d-file is not available for a queen recapture.",
  },
  {
    id: "caro-pseudo-scandinavian-qxd5",
    lineId: "b10-caro-kann-defense-accelerated-panov-attack-pseudo-scandinavian",
    ply: 7,
    distractors: ["Qd7", "f6", "b5"],
    prompt:
      "White recaptured on d5 with the c-pawn. Which move does this line play?",
    explanation:
      "Qxd5 recaptures the pawn on d5 with the queen on d8, restoring material. The d-file is open for the queen because the d7 and d6 squares are empty.",
  },
  {
    id: "caro-karpov-nxe4",
    lineId: "b17-caro-kann-defense-karpov-variation-modern-main-line",
    ply: 17,
    distractors: ["O-O", "Bc5", "c5"],
    prompt:
      "Black to move. White's knight has just moved to e4, where it attacks your knight on f6. Which move does this Caro-Kann Karpov line play?",
    explanation:
      "Nxe4 captures the knight on e4 with the knight from f6. The line continues Qxe4, trading knights on e4.",
  },
];

function positionBefore(line, ply) {
  const chess = new Chess();
  for (let i = 0; i < ply; i += 1) {
    chess.move(line.moves[i]);
  }
  return chess;
}

function buildCheckpoint(line, def) {
  if (def.ply >= line.moves.length) {
    throw new Error(`${def.id}: ply ${def.ply} is beyond line length ${line.moves.length}`);
  }
  const answer = line.moves[def.ply];
  const expectedColor = line.color === "white" ? "w" : "b";
  const chess = positionBefore(line, def.ply);
  if (chess.turn() !== expectedColor) {
    throw new Error(`${def.id}: ply ${def.ply} is not a move by ${line.color}`);
  }
  const legal = new Set(chess.moves());
  if (!legal.has(answer)) {
    throw new Error(`${def.id}: answer ${answer} is not legal in the generated position`);
  }
  const distractors = def.distractors ?? [];
  if (distractors.length !== 3 || new Set(distractors).size !== 3) {
    throw new Error(`${def.id}: exactly 3 distinct distractors are required`);
  }
  for (const san of distractors) {
    if (san === answer) throw new Error(`${def.id}: distractor equals answer (${san})`);
    if (!legal.has(san)) throw new Error(`${def.id}: distractor ${san} is not legal`);
  }
  const options = [...distractors, answer].sort((a, b) => a.localeCompare(b));
  return {
    id: def.id,
    lineId: line.id,
    fen: chess.fen(),
    prompt: def.prompt,
    options,
    answer,
    explanation: def.explanation,
  };
}

async function main() {
  const check = process.argv.includes("--check");
  const repertoire = { openings: await readRepertoire(REPERTOIRE_FILE) };
  const byId = new Map(repertoire.openings.map((line) => [line.id, line]));
  const checkpoints = [];
  for (const def of CHECKPOINTS) {
    const line = byId.get(def.lineId);
    if (!line) throw new Error(`${def.id}: line ${def.lineId} not found in repertoire`);
    checkpoints.push(buildCheckpoint(line, def));
  }
  // Compact output: provenance and gate facts stay in this generator/validator;
  // runtime derives lineName/eco/color from repertoire.json via each lineId.
  // Gate facts: Stockfish 17.1 lite-single, depth 12, accept tolerance 50 cp,
  // distractor gap 150 cp (scripts/lib/checkpoint-gate.mjs).
  const output = {
    schema: SCHEMA_VERSION,
    checkpoints,
  };
  const json = `${JSON.stringify(output, null, 2)}\n`;
  if (check) {
    let existing = "";
    try {
      existing = await readFile(OUTPUT_FILE, "utf8");
    } catch {
      // missing
    }
    if (existing !== json) {
      console.error("checkpoints.json is stale; run node scripts/build-plans.mjs");
      process.exit(1);
    }
    console.log(`checkpoints.json is up to date (${checkpoints.length} checkpoints)`);
    return;
  }
  await mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
  await writeFile(OUTPUT_FILE, json, "utf8");
  console.log(`Wrote ${checkpoints.length} checkpoints to ${path.relative(process.cwd(), OUTPUT_FILE)}`);
  for (const cp of checkpoints) {
    console.log(`  ${cp.id}: ${cp.answer} | options ${cp.options.join(" ")}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
