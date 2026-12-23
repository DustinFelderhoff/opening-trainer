// Builds the Opening Trainer lesson content for the recommended main line of each
// opening: app/content/lessons/main-lines.json + app/content/lessons/explanations.json,
// and the human-readable work/curriculum/lessons/MAIN-LINES.md.
//
// Source of positions and moves: app/src/data/repertoire.json (lichess-org/chess-openings,
// CC0). The "why" text below was written for this project (original wording); every
// sentence states only what can be checked from the position (piece placement, attacked
// squares, pawn structure, engine score). No text is copied from any book, site or course.
//
// Main-line selection rule (deterministic; checked here, re-checked by validate-lessons.mjs):
//   1. Line must exist in the repertoire and belong to the opening group named here.
//   2. Length 6..12 plies ("reasonably short").
//   3. Every ply passes the line gate: Stockfish 17.1 lite-single, depth 14, the played
//      move is within LINE_GATE_TOLERANCE_CP (50 cp) of the engine's best move.
//   4. "Clean" = every ply within CLEAN_MAX_LOSS_CP (25 cp).
//   5. The chosen line's final evaluation (learner's colour POV) must be within 50 cp of
//      the best final evaluation among all clean passing candidates of the opening, i.e.
//      the engine rates it equal to the strongest clean candidate. Among equal candidates
//      we take the canonical main variation (the one the opening's main move order
//      reaches), preferring the deeper line. The full candidate table is stored in
//      engineEvidence.comparison so the choice can be audited.
//
// Usage:
//   node scripts/build-lessons.mjs
//   node scripts/build-lessons.mjs --check   # fail if any output file is stale

import { readFile, writeFile, mkdir } from "node:fs/promises";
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
const LESSONS_DIR = path.join(CONTENT_ROOT, "lessons");
const MAIN_LINES_FILE = path.join(LESSONS_DIR, "main-lines.json");
const EXPLANATIONS_FILE = path.join(LESSONS_DIR, "explanations.json");
const MAIN_LINES_MD = path.join(REPO_ROOT, "work/curriculum/lessons/MAIN-LINES.md");

const SCHEMA_VERSION = 1;
const MIN_PLIES = 6;
const MAX_PLIES = 12;
const CLEAN_MAX_LOSS_CP = 25;
const EQUAL_TOLERANCE_CP = 50;

const AUTHORED_AT = "2026-12-22";
const SOURCE =
  "Positions/moves: lichess-org/chess-openings (CC0) via app/src/data/repertoire.json; engine evidence: Stockfish 17.1 lite-single depth 14; explanations: original text written for this project (CC0 dedication, no third-party text)";

// Recommended main line per opening, with the editorial rationale (kept in MAIN-LINES.md).
export const MAIN_LINES = [
  {
    group: "London System",
    lineId: "d02-queen-s-pawn-game-london-system-4",
    color: "white",
    rationale:
      "Canonical d4/d5 London System: 11 plies, every move within 21 cp of the engine's best, final position +12 cp for White (dead equal). Every clean London line evaluates between -10 and +27 cp; the only higher number (+50, Pterodactyl line) is a rare 1...g6/...c5 sideline with one 49 cp move. The chosen line is the deepest clean main-order line.",
  },
  {
    group: "Italian Game",
    lineId: "c54-italian-game-classical-variation-giuoco-pianissimo",
    color: "white",
    rationale:
      "Highest final evaluation of all 8 Italian lines (+33 cp for White), tied with the 7-ply C53 line it extends; every move within 14 cp. Gives the full slow Italian setup: Bc4, c3, Nf6, d3.",
  },
  {
    group: "Queen's Gambit",
    lineId: "d23-queen-s-gambit-accepted",
    color: "white",
    rationale:
      "Highest final evaluation of all 8 Queen's Gambit lines (+48 cp for White), every move within 21 cp. The Queen's Gambit Accepted main line: ...dxc4 is met by Nf3, and White regains the pawn with e3/Bxc4 next.",
  },
  {
    group: "Caro-Kann Defense",
    lineId: "b18-caro-kann-defense-classical-variation",
    color: "black",
    rationale:
      "Best clean main line for Black: -37 cp from Black's POV (about equal), every move within 4 cp; the 7-ply B15 main line is -39 cp (equal within 2 cp) and the B19 Classical 14-ply continuation is -30 cp. Higher-scoring lines for Black are White sidelines (Gunderam +19, Exchange Variation Bf4 -12) that White must choose; the Classical is the main-system line after 3.Nd2.",
  },
  {
    group: "French Defense",
    lineId: "c11-french-defense-classical-variation",
    color: "black",
    rationale:
      "Highest final evaluation from Black's POV of all 8 French lines (-21 cp, i.e. White only +0.21), every move within 6 cp.",
  },
  {
    group: "Sicilian Defense",
    lineId: "b90-sicilian-defense-najdorf-variation",
    color: "black",
    rationale:
      "Deepest main variation (10 plies), -51 cp from Black's POV (about +0.5 for White), every move within 27 cp; the clean 8-ply Accelerated Dragon is -38 cp (13 cp apart, engine-equal). The Najdorf is the main line of the Open Sicilian repertoire: 1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6.",
  },
  {
    group: "Scandinavian Defense",
    lineId: "b01-scandinavian-defense-main-line",
    color: "black",
    rationale:
      "Highest final evaluation from Black's POV among the clean 6-ply lines (-68 cp), every move within 8 cp; the Valencian main line (10 plies, -97 cp) is 29 cp worse for Black. Main line of the Scandinavian: 2...Qxd5 3.Nc3 Qa5.",
  },
];

// Per-ply explanations ("why" text). One string per ply; opponent moves get a short note.
// Every reason states only checkable facts about the position after/before the move.
export const EXPLANATIONS = {
  "d02-queen-s-pawn-game-london-system-4": {
    reasons: [
      "d4 takes space in the centre and opens the c1 bishop's diagonal, so the London bishop can develop to f4 next.",
      "d5 mirrors in the centre: the pawn controls c4 and e4 and stops White from playing the e-pawn two squares.",
      "Nf3 develops the g1 knight and defends the d4 pawn, while controlling e5 so Black cannot jump a knight there.",
      "Nf6 develops the g8 knight to its best square, attacks the e4 square and prepares kingside castling.",
      "Bf4 is the London bishop: it develops outside the pawn chain and eyes the c7 pawn along e5-d6-c7 (e5 and d6 are empty).",
      "c5 attacks d4 from the side, the standard way Black challenges the London centre before White finishes developing.",
      "e3 defends both the d4 pawn and the bishop on f4, and opens the f1 bishop's diagonal for its development.",
      "Nc6 develops the b8 knight and adds a second attacker to d4 (with the c5 pawn), while controlling the e5 square.",
      "Nbd2 develops the b1 knight to d2, where it defends the f3 knight and covers c4 and e4; the c-pawn stays free to play c3.",
      "e6 defends the d5 pawn and opens the f8 bishop's diagonal, preparing to develop the bishop and castle.",
      "c3 puts a third defender on d4 (with Nf3 and e3), so the pressure from the c5 pawn and the c6 knight is answered and the centre stays solid.",
    ],
  },
  "c54-italian-game-classical-variation-giuoco-pianissimo": {
    reasons: [
      "e4 claims the centre with a pawn, opens the f1 bishop's diagonal so Bc4 can come out, and frees the d1 queen toward h5.",
      "e5 mirrors in the centre: the pawn controls d4 and f4, taking the d4 square under control before White can advance there.",
      "Nf3 develops the g1 knight with tempo: it attacks the e5 pawn and controls d4 and e5.",
      "Nc6 develops the b8 knight and defends the e5 pawn, while also covering the d4 square.",
      "Bc4 develops the f1 bishop to its most active square, aiming at f7, the pawn defended only by the king.",
      "Bc5 mirrors the bishop: develops the f8 bishop, eyes f2 the same way and prepares to castle.",
      "c3 prepares d4: the c3 pawn will support the d4 pawn, building a big centre (the Classical Italian).",
      "Nf6 develops the g8 knight, attacks the e4 pawn and clears the path for castling.",
      "d3 is the slow Italian (Giuoco Pianissimo): it defends the e4 pawn with the d3 pawn and opens the c1 bishop's diagonal.",
    ],
  },
  "d23-queen-s-gambit-accepted": {
    reasons: [
      "d4 claims the centre and opens the c1 bishop's diagonal.",
      "d5 mirrors in the centre and controls e4 and c4.",
      "c4 offers the c-pawn: it attacks d5, so Black must decide whether to support the pawn, trade on c4 or capture on c4.",
      "dxc4 accepts the gambit pawn. Black gains a pawn for now but gives up the d5 pawn's grip on e4 and c4.",
      "Nf3 develops the g1 knight, controls e5 so Black cannot free the position with ...e5, and prepares e3 and Bxc4 to win the pawn back.",
      "Nf6 develops the g8 knight, controls e4 and d5, and prepares ...b5 or ...e6 to develop and hold the extra pawn on c4.",
    ],
  },
  "b18-caro-kann-defense-classical-variation": {
    reasons: [
      "e4 claims the centre with a pawn and opens the f1 bishop's diagonal; Black will answer with ...c6, aiming for ...d5 without blocking the c8 bishop.",
      "c6 prepares ...d5 with the c6 pawn backing the d-pawn, and keeps the c8 bishop's diagonal open (unlike ...e6 in the French).",
      "d4 builds the two-pawn centre and opens the c1 bishop's diagonal.",
      "d5 strikes at e4 with a pawn defended by the c6 pawn and the queen on d8.",
      "Nd2 defends the e4 pawn and develops the knight without putting it on c3, so Black cannot pin it with ...Bb4; it also keeps the c-pawn free to support d4.",
      "dxe4 removes White's e4 pawn; after the knight recaptures on e4, Black gets a free move to develop the c8 bishop with tempo.",
      "Nxe4 recaptures the pawn with the knight, restoring material; the knight is active in the centre, but it can be attacked again.",
      "Bf5 develops the c8 bishop outside the pawn chain and attacks the knight on e4, so White must spend another move to move the knight.",
    ],
  },
  "c11-french-defense-classical-variation": {
    reasons: [
      "e4 claims the centre with a pawn and opens the f1 bishop's diagonal; Black's ...e6 sets up a direct ...d5 strike at the e4 pawn.",
      "e6 prepares ...d5 with the e6 pawn backing the d-pawn and keeps a solid, flexible pawn structure; the f8 bishop's diagonal stays open.",
      "d4 supports the centre next to the e4 pawn and opens the c1 bishop's diagonal; Black will hit e4 with ...d5 at once.",
      "d5 strikes at e4 with a pawn defended by the e6 pawn, challenging White's centre at once.",
      "Nc3 develops the b1 knight and defends the e4 pawn, which is now attacked by the d5 pawn.",
      "Nf6 develops the g8 knight and attacks e4 a second time, so White must decide how to resolve the tension on e4; it also clears the way for castling.",
    ],
  },
  "b90-sicilian-defense-najdorf-variation": {
    reasons: [
      "e4 claims the centre with a pawn and opens the f1 bishop's diagonal; Black answers from the flank with ...c5 instead of mirroring in the centre.",
      "c5 strikes at d4 from the flank: the c5 pawn controls d4, so White cannot set up the d4/e4 pawn pair without a fight.",
      "Nf3 develops the g1 knight, controls e5 and supports the d4 advance.",
      "d6 prepares ...Nf6 and controls the e5 square with a pawn, so White's knight cannot jump there; it also opens the c8 bishop's diagonal.",
      "d4 claims the centre with both pawns and attacks the c5 pawn, forcing Black to decide in the centre.",
      "cxd4 exchanges the c-pawn for White's d-pawn, removing one central pawn and leaving Black with the half-open c-file.",
      "Nxd4 recaptures with the knight, which now stands in the centre on d4 and attacks c6 and e6.",
      "Nf6 develops the g8 knight and attacks the e4 pawn; it also covers d5 so the white knight cannot hop there freely.",
      "Nc3 develops the b1 knight and defends the e4 pawn with a piece, so the attack on e4 is answered.",
      "a6 is the Najdorf move: it covers b5 so the ...e5 advance cannot be met by Nb5, and prepares ...b5 to gain space on the queenside.",
    ],
  },
  "b01-scandinavian-defense-main-line": {
    reasons: [
      "e4 claims the centre with a pawn and opens the f1 bishop's diagonal; Black challenges it immediately with ...d5.",
      "d5 challenges the e4 pawn immediately; if White captures, the d-file is open for the queen to recapture on d5.",
      "exd5 captures the pawn; White wins a pawn for now, but Black's queen will take it back at once.",
      "Qxd5 recaptures with the queen, restoring material and bringing the queen to an active central square.",
      "Nc3 develops the b1 knight with tempo: the knight on c3 attacks the queen on d5, so Black must move it again.",
      "Qa5 steps out of the knight's reach to an active square: from a5 the queen eyes the c3 knight along b4 and controls e5 along the fifth rank, and it prepares ...Nf6 and ...e6.",
    ],
  },
};

function positionAfter(moves, plies) {
  const chess = new Chess();
  for (let i = 0; i < plies; i += 1) chess.move(moves[i]);
  return chess;
}

function replayLegality(moves) {
  const chess = new Chess();
  for (const san of moves) chess.move(san);
  return chess.fen();
}

async function main() {
  const check = process.argv.includes("--check");
  const repertoire = JSON.parse(await readFile(REPERTOIRE_FILE, "utf8"));
  const byId = new Map(repertoire.openings.map((line) => [line.id, line]));
  const evaluator = await new LineEvaluator().load();

  // Engine check every repertoire line in the groups that have a main line, for the candidate table.
  const groupNames = [...new Set(MAIN_LINES.map((entry) => entry.group))];
  const groupLines = new Map();
  for (const line of repertoire.openings) {
    if (!groupNames.includes(line.group)) continue;
    if (!groupLines.has(line.group)) groupLines.set(line.group, []);
    groupLines.get(line.group).push(line);
  }
  const checked = new Map();
  for (const [group, lines] of groupLines) {
    for (const line of lines) {
      const result = await checkRepertoireLine(line, (fen) => evaluator.rawEval(fen));
      checked.set(line.id, { line, result });
    }
  }
  await evaluator.close();

  const mainLines = [];
  const explanationsOut = {};
  const problems = [];
  const mdBlocks = [];

  for (const entry of MAIN_LINES) {
    const line = byId.get(entry.lineId);
    if (!line) {
      problems.push(`${entry.group}: main line ${entry.lineId} is not in the repertoire`);
      continue;
    }
    if (line.group !== entry.group) {
      problems.push(`${entry.lineId}: group is "${line.group}", expected "${entry.group}"`);
      continue;
    }
    if (line.color !== entry.color) {
      problems.push(`${entry.lineId}: color is "${line.color}", expected "${entry.color}"`);
      continue;
    }
    const { result } = checked.get(entry.lineId);
    if (line.moves.length < MIN_PLIES || line.moves.length > MAX_PLIES) {
      problems.push(`${entry.lineId}: ${line.moves.length} plies is outside ${MIN_PLIES}..${MAX_PLIES}`);
    }
    if (!result.pass) {
      problems.push(`${entry.lineId}: fails the line gate (maxLossCp ${result.maxLossCp})`);
    }

    // Candidate comparison across the opening group.
    const candidates = [...groupLines.get(entry.group)]
      .map((candidate) => ({ candidate, r: checked.get(candidate.id).result }))
      .filter(({ candidate, r }) => candidate.moves.length >= MIN_PLIES && candidate.moves.length <= MAX_PLIES && r.pass)
      .map(({ candidate, r }) => ({
        lineId: candidate.id,
        plies: candidate.moves.length,
        finalEvalUserCp: r.finalEvalUserCp,
        maxLossCp: r.maxLossCp,
        clean: r.maxLossCp <= CLEAN_MAX_LOSS_CP,
      }))
      .sort((a, b) => b.finalEvalUserCp - a.finalEvalUserCp || a.maxLossCp - b.maxLossCp || a.lineId.localeCompare(b.lineId));
    const cleanCandidates = candidates.filter((c) => c.clean);
    const bestClean = cleanCandidates[0] ?? null;
    const bestOverall = candidates[0] ?? null;
    if (bestClean && result.finalEvalUserCp < bestClean.finalEvalUserCp - EQUAL_TOLERANCE_CP) {
      problems.push(
        `${entry.lineId}: final eval ${result.finalEvalUserCp} cp is more than ${EQUAL_TOLERANCE_CP} cp below the best clean candidate ${bestClean.lineId} (${bestClean.finalEvalUserCp} cp)`,
      );
    }

    const engineEvidence = {
      engine: LINE_GATE_ENGINE,
      depth: LINE_GATE_DEPTH,
      toleranceCp: LINE_GATE_TOLERANCE_CP,
      cleanMaxLossCp: CLEAN_MAX_LOSS_CP,
      checkedAt: AUTHORED_AT,
      pliesChecked: line.moves.length,
      maxLossCp: result.maxLossCp,
      finalEvalUserCp: result.finalEvalUserCp,
      pass: result.pass,
      plies: result.plies.map((p) => ({
        ply: p.ply,
        side: p.side,
        san: p.san,
        bestCp: p.bestCp,
        playedCp: p.playedCp,
        lossCp: p.lossCp,
        bestMoveUci: p.bestMoveUci,
      })),
      comparison: {
        candidates: candidates.slice(0, 10),
        candidateCount: candidates.length,
        cleanCount: cleanCandidates.length,
        bestCleanLineId: bestClean?.lineId ?? null,
        bestCleanFinalEvalUserCp: bestClean?.finalEvalUserCp ?? null,
        bestOverallLineId: bestOverall?.lineId ?? null,
        bestOverallFinalEvalUserCp: bestOverall?.finalEvalUserCp ?? null,
      },
    };

    mainLines.push({
      lineId: line.id,
      opening: entry.group,
      color: line.color,
      name: line.name,
      eco: line.eco,
      moves: line.moves,
      engineEvidence,
    });

    const text = EXPLANATIONS[entry.lineId];
    if (!text) {
      problems.push(`${entry.lineId}: missing authored explanations`);
    } else {
      if (!Array.isArray(text.reasons) || text.reasons.length !== line.moves.length) {
        problems.push(`${entry.lineId}: explanations length mismatch`);
      }
      replayLegality(line.moves);
      explanationsOut[line.id] = { moves: [...line.moves], reasons: [...text.reasons] };
    }

    // Markdown block.
    const rows = result.plies
      .map((p) => {
        const why = text?.reasons?.[p.ply - 1] ?? "";
        return `| ${p.ply} | ${p.side === "white" ? "White" : "Black"} | \`${p.san}\` | ${p.bestCp} | ${p.playedCp} | ${p.lossCp} | ${why} |`;
      })
      .join("\n");
    const candRows = candidates
      .slice(0, 8)
      .map((c) => `| \`${c.lineId}\` | ${c.plies} | ${c.finalEvalUserCp} | ${c.maxLossCp} | ${c.clean ? "clean" : "passes"} |`)
      .join("\n");
    mdBlocks.push(
      `## ${entry.group} (${line.color === "white" ? "White" : "Black"}) - \`${line.id}\`\n\n` +
        `**Moves:** ${line.moves.join(" ")}\n\n` +
        `**Engine evidence:** ${LINE_GATE_ENGINE}, depth ${LINE_GATE_DEPTH}, per-ply tolerance ${LINE_GATE_TOLERANCE_CP} cp. ` +
        `Every move passes; max loss ${result.maxLossCp} cp; final evaluation ${result.finalEvalUserCp >= 0 ? "+" : ""}${result.finalEvalUserCp} cp from ${line.color}'s point of view ` +
        `(best clean candidate: \`${bestClean?.lineId}\` ${bestClean?.finalEvalUserCp} cp; best overall: \`${bestOverall?.lineId}\` ${bestOverall?.finalEvalUserCp} cp).\n\n` +
        `**Why this line:** ${entry.rationale}\n\n` +
        `| Ply | Side | Move | Best cp | Played cp | Loss cp | Why (lesson text) |\n|---|---|---|---|---|---|---|\n${rows}\n\n` +
        `Top candidates in this opening (passing gate, ${MIN_PLIES}..${MAX_PLIES} plies, sorted by final eval from the learner's POV; \`clean\` = every ply within ${CLEAN_MAX_LOSS_CP} cp):\n\n` +
        `| Line id | Plies | Final eval (user cp) | Max loss cp | Class |\n|---|---|---|---|---|\n${candRows}\n`,
    );
  }

  // Authoring checks: every explanation entry is used, no empty or duplicate reason text.
  for (const id of Object.keys(EXPLANATIONS)) {
    if (!MAIN_LINES.some((entry) => entry.lineId === id)) {
      problems.push(`EXPLANATIONS has unused entry ${id}`);
    }
  }
  const seen = new Map();
  for (const [id, entry] of Object.entries(explanationsOut)) {
    entry.reasons.forEach((reason, index) => {
      if (typeof reason !== "string" || reason.trim().length === 0) {
        problems.push(`${id} ply ${index + 1}: empty reason`);
        return;
      }
      if (seen.has(reason)) {
        problems.push(`${id} ply ${index + 1}: duplicate reason text (also in ${seen.get(reason)})`);
      }
      seen.set(reason, `${id} ply ${index + 1}`);
    });
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(`ERROR: ${p}`);
    process.exit(1);
  }

  // main-lines.json: header pretty, one compact line object per main line (smaller file).
  const mainLinesHeader = {
    schema: SCHEMA_VERSION,
    source: SOURCE,
    generator: "app/content/scripts/build-lessons.mjs",
    authoredAt: AUTHORED_AT,
    gate: {
      engine: LINE_GATE_ENGINE,
      depth: LINE_GATE_DEPTH,
      toleranceCp: LINE_GATE_TOLERANCE_CP,
      cleanMaxLossCp: CLEAN_MAX_LOSS_CP,
      selection: "pass line gate, 6..12 plies, final eval within 50 cp of the best clean candidate, canonical main variation, deeper line on ties",
    },
  };
  const mainLinesJson = `${JSON.stringify(mainLinesHeader, null, 2).replace(/\n}$/, "")},\n  "lines": [\n${mainLines
    .map((line) => `    ${JSON.stringify(line)}`)
    .join(",\n")}\n  ]\n}\n`;
  // Round-trip check.
  if (JSON.parse(mainLinesJson).lines.length !== mainLines.length) {
    throw new Error("main-lines.json serialisation mismatch");
  }

  const explanationsJson = `${JSON.stringify(
    {
      schema: SCHEMA_VERSION,
      source: SOURCE,
      generator: "app/content/scripts/build-lessons.mjs",
      authoredAt: AUTHORED_AT,
      note: "explanations[lineId] = { moves, reasons }; reasons[i] is the 'why' text for moves[i] (one reason per ply). The moves array guards against mismatches with the repertoire line.",
      explanations: explanationsOut,
    },
    null,
    2,
  )}\n`;

  const md = `# Recommended main lines per opening (engine-verified)

Generated by \`app/content/scripts/build-lessons.mjs\` on ${AUTHORED_AT}. Do not hand-edit; edit
the script (MAIN_LINES / EXPLANATIONS) and re-run.

Source of lines: \`lichess-org/chess-openings\` (CC0) via \`app/src/data/repertoire.json\`.
Engine: Stockfish 17.1 lite-single (WASM) at fixed depth ${LINE_GATE_DEPTH} (single PV per position).
Score conventions follow \`app/content/scripts/lib/checkpoint-gate.mjs\`: the position after a move is
evaluated from the opponent's point of view and negated to the mover's point of view, clamped to
+/-1000 cp (mate for the mover = +1000).

**Gate per ply:** \`bestCp\` is the engine score of the position before the move (side to move = the
mover), \`playedCp\` is the mover-POV score after the move, \`lossCp = max(0, bestCp - playedCp)\`.
A move passes when lossCp <= ${LINE_GATE_TOLERANCE_CP} cp. "Clean" = every ply within ${CLEAN_MAX_LOSS_CP} cp.
\`finalEvalUserCp\` is the evaluation of the position after the last move from the learner's colour
point of view (positive = good for the learner).

**Whole-repertoire scan:** \`work/curriculum/lessons/engine-scan.json\` (\`node app/content/scripts/verify-lines.mjs\`)
checks every repertoire line the same way; \`node app/content/scripts/validate-lessons.mjs\` re-checks every
main-line move against the engine and exits non-zero on any failure.

Machine-readable: \`app/content/lessons/main-lines.json\`, \`app/content/lessons/explanations.json\`.

${mdBlocks.join("\n")}`;

  const outputs = [
    [MAIN_LINES_FILE, mainLinesJson],
    [EXPLANATIONS_FILE, explanationsJson],
    [MAIN_LINES_MD, md],
  ];
  if (check) {
    for (const [file, content] of outputs) {
      let existing = "";
      try {
        existing = await readFile(file, "utf8");
      } catch {
        // missing
      }
      if (existing !== content) {
        console.error(`${path.relative(REPO_ROOT, file)} is stale; run node scripts/build-lessons.mjs`);
        process.exit(1);
      }
    }
    console.log(`Lessons content up to date (${mainLines.length} main lines)`);
    return;
  }
  for (const [file, content] of outputs) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content, "utf8");
  }
  console.log(`Wrote ${mainLines.length} main lines:`);
  for (const m of mainLines) {
    console.log(
      `  ${m.opening} (${m.color}): ${m.lineId} | ${m.moves.length} plies | maxLoss ${m.engineEvidence.maxLossCp} cp | final ${m.engineEvidence.finalEvalUserCp} cp`,
    );
  }
  console.log(`Files: ${path.relative(REPO_ROOT, MAIN_LINES_FILE)}, ${path.relative(REPO_ROOT, EXPLANATIONS_FILE)}, ${path.relative(REPO_ROOT, MAIN_LINES_MD)}`);
  console.log(`Ply checks run with the engine: ${evaluator.searches} uncached searches`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
