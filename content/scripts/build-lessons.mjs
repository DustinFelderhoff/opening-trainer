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
      "Move the pawn to d4: take the centre and open the c1 bishop's diagonal.",
      "Black mirrors in the centre: the pawn controls c4 and e4 and stops e2-e4.",
      "Move the knight to f3: defend d4 and cover e5 so Black cannot jump a knight there.",
      "Black develops the knight to f6: it attacks e4 and clears the way to castle short.",
      "Move the bishop to f4: the London bishop outside the pawn chain, aiming at c7 past empty e5 and d6.",
      "Black plays c5: attacks d4 from the side and challenges the London centre.",
      "Move the pawn to e3: defend d4 and the bishop on f4, and open the f1 bishop's diagonal.",
      "Black develops the knight to c6: adds a second attacker to d4 and covers e5.",
      "Move the b1 knight to d2: defend f3 and cover c4 and e4, keeping c2 free for c3.",
      "Black plays e6: defends d5 and opens the f8 bishop's diagonal to develop and castle.",
      "Move the pawn to c3: add a third defender to d4 and keep the centre solid.",
    ],
  },
  "c54-italian-game-classical-variation-giuoco-pianissimo": {
    reasons: [
      "Move the pawn to e4: take the centre, open the f1 bishop's diagonal and free the d1 queen.",
      "Black mirrors in the centre: the pawn controls d4 and f4.",
      "Move the knight to f3: develop with tempo, attack e5 and cover d4.",
      "Black develops the knight to c6: defend e5 and cover d4.",
      "Move the bishop to c4: aim at f7, the pawn defended only by the king.",
      "Black mirrors with the bishop on c5, eyeing f2 and preparing to castle.",
      "Move the pawn to c3: prepare d4 with pawn support and build a big centre.",
      "Black develops the knight to f6: attacks e4 and clears the way to castle.",
      "Move the pawn to d3: defend e4 and open the c1 bishop's diagonal in the slow Italian.",
    ],
  },
  "d23-queen-s-gambit-accepted": {
    reasons: [
      "Move the pawn to d4: take the centre and open the c1 bishop's diagonal.",
      "Black mirrors in the centre and controls e4 and c4.",
      "Move the pawn to c4: attack d5 and make Black choose: defend, trade or take on c4.",
      "Black takes on c4: gains a pawn for now but gives up the d5 pawn's grip on e4 and c4.",
      "Move the knight to f3: control e5 and get ready for e3 and Bxc4 to win the pawn back.",
      "Black develops the knight to f6: covers e4 and d5 and prepares to develop and hold c4.",
    ],
  },
  "b18-caro-kann-defense-classical-variation": {
    reasons: [
      "Move the pawn to e4: take the centre and open the f1 bishop's diagonal.",
      "Black plays c6: prepares d5 with pawn support and keeps the c8 bishop's diagonal open.",
      "Move the pawn to d4: build a two-pawn centre and open the c1 bishop's diagonal.",
      "Black plays d5: strikes at e4, defended by the c6 pawn and the queen on d8.",
      "Move the knight to d2: defend e4 without allowing a ...Bb4 pin and keep c2 free for c3.",
      "Black takes on e4: removes the e4 pawn, and after the knight takes back Black can develop the c8 bishop.",
      "Move the knight to e4: recapture the pawn and put the knight actively in the centre.",
      "Black develops the bishop to f5: attacks the knight on e4 and forces it to move again.",
    ],
  },
  "c11-french-defense-classical-variation": {
    reasons: [
      "Move the pawn to e4: take the centre and open the f1 bishop's diagonal.",
      "Black plays e6: prepares d5 with pawn support and keeps a solid, flexible centre.",
      "Move the pawn to d4: support e4 and open the c1 bishop's diagonal.",
      "Black plays d5: strikes at e4, defended by the e6 pawn.",
      "Move the knight to c3: develop it and defend e4 against the d5 pawn.",
      "Black develops the knight to f6: attacks e4 again and clears the way to castle.",
    ],
  },
  "b90-sicilian-defense-najdorf-variation": {
    reasons: [
      "Move the pawn to e4: take the centre and open the f1 bishop's diagonal.",
      "Black plays c5: strikes at d4 from the side and stops White building d4 and e4 freely.",
      "Move the knight to f3: develop it, control e5 and support d4.",
      "Black plays d6: controls e5 and opens the c8 bishop's diagonal.",
      "Move the pawn to d4: take the centre with both pawns and attack c5.",
      "Black takes on d4: trades the c-pawn for White's d-pawn and opens the c-file.",
      "Move the knight to d4: recapture in the centre and attack c6 and e6.",
      "Black develops the knight to f6: attacks e4 and covers d5.",
      "Move the knight to c3: develop it and defend e4 with a piece.",
      "Black plays a6: covers b5 and prepares b5 to gain space on the queenside.",
    ],
  },
  "b01-scandinavian-defense-main-line": {
    reasons: [
      "Move the pawn to e4: take the centre and open the f1 bishop's diagonal.",
      "Black plays d5 at once: if White takes, the d-file opens for the queen to recapture.",
      "Move the pawn to d5: take the pawn for now; Black's queen will take it back.",
      "Black recaptures with the queen on d5: material is level and the queen is active in the centre.",
      "Move the knight to c3: develop with tempo and attack the queen on d5.",
      "Black moves the queen to a5: steps out of reach, eyes c3 along b4 and prepares ...Nf6 and ...e6.",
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
