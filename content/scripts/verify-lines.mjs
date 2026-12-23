// Engine-scans the whole bundled repertoire with the line gate (Stockfish 17.1
// lite-single, depth 14, 50 cp tolerance per ply; scripts/lib/line-engine.mjs).
//
// Usage:
//   node scripts/verify-lines.mjs                # all lines, writes work/curriculum/lessons/engine-scan.json
//   node scripts/verify-lines.mjs --group "French Defense"
//   node scripts/verify-lines.mjs --max-plies 12 # only list candidates up to 12 plies
//
// Evaluations are cached by FEN in app/content/.cache/line-engine-d14.json.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LineEvaluator,
  checkRepertoireLine,
  LINE_GATE_ENGINE,
  LINE_GATE_DEPTH,
  LINE_GATE_TOLERANCE_CP,
  CONTENT_ROOT,
} from "./lib/line-engine.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const REPERTOIRE_FILE = path.join(REPO_ROOT, "src/data/repertoire.json");
const OUTPUT_FILE = path.resolve(REPO_ROOT, "../work/curriculum/lessons/engine-scan.json");

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : null;
}

async function main() {
  const groupFilter = argValue("--group");
  const maxPlies = Number(argValue("--max-plies") ?? 12);
  const repertoire = JSON.parse(await readFile(REPERTOIRE_FILE, "utf8"));
  const evaluator = await new LineEvaluator().load();
  const lines = [];
  for (const line of repertoire.openings) {
    if (groupFilter && line.group !== groupFilter) continue;
    const result = await checkRepertoireLine(line, (fen) => evaluator.rawEval(fen));
    lines.push({
      id: line.id,
      group: line.group ?? null,
      color: line.color,
      eco: line.eco,
      name: line.name,
      plies: line.moves.length,
      moves: line.moves,
      pass: result.pass,
      maxLossCp: result.maxLossCp,
      finalEvalUserCp: result.finalEvalUserCp,
      failingPlies: result.plies
        .filter((p) => !p.pass)
        .map((p) => ({ ply: p.ply, san: p.san, lossCp: p.lossCp, bestCp: p.bestCp, playedCp: p.playedCp, bestMoveUci: p.bestMoveUci })),
    });
  }
  await evaluator.close();

  const groups = new Map();
  for (const line of lines) {
    const key = line.group ?? "(none)";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  const summary = [];
  for (const [group, items] of groups) {
    const passing = items.filter((l) => l.pass).sort((a, b) => b.finalEvalUserCp - a.finalEvalUserCp);
    const shortPassing = passing.filter((l) => l.plies <= maxPlies);
    summary.push({
      group,
      color: items[0].color,
      lines: items.length,
      passing: passing.length,
      passingUpToMaxPlies: shortPassing.length,
      passingMaxPlies: maxPlies,
      topCandidates: shortPassing.slice(0, 6).map((l) => ({
        id: l.id,
        plies: l.plies,
        finalEvalUserCp: l.finalEvalUserCp,
        maxLossCp: l.maxLossCp,
        moves: l.moves,
      })),
      failing: items
        .filter((l) => !l.pass)
        .slice(0, 12)
        .map((l) => ({ id: l.id, plies: l.plies, maxLossCp: l.maxLossCp, failingPlies: l.failingPlies })),
    });
  }

  if (!groupFilter) {
    const output = {
      schema: 1,
      source: "app/src/data/repertoire.json (lichess-org/chess-openings, CC0)",
      generator: "app/content/scripts/verify-lines.mjs",
      gate: {
        engine: LINE_GATE_ENGINE,
        depth: LINE_GATE_DEPTH,
        toleranceCp: LINE_GATE_TOLERANCE_CP,
        multipv: 1,
        note: "Per ply: bestCp = eval before the move (mover POV), playedCp = eval after the move (mover POV, negated), lossCp = bestCp - playedCp, pass = lossCp <= tolerance. finalEvalUserCp = position after the last move, from the user's colour POV.",
      },
      counts: {
        lines: lines.length,
        passing: lines.filter((l) => l.pass).length,
        failing: lines.filter((l) => !l.pass).length,
      },
      groups: summary,
      lines,
    };
    await mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
    await writeFile(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  }

  console.log(`Engine: ${LINE_GATE_ENGINE}, depth ${LINE_GATE_DEPTH}, tolerance ${LINE_GATE_TOLERANCE_CP} cp/ply`);
  console.log(`Scanned ${lines.length} lines: ${lines.filter((l) => l.pass).length} pass, ${lines.filter((l) => !l.pass).length} fail`);
  for (const g of summary) {
    console.log("");
    console.log(`== ${g.group} (${g.color}) - ${g.lines} lines, ${g.passing} all-moves-pass, ${g.passingUpToMaxPlies} pass and <= ${g.passingMaxPlies} plies`);
    for (const c of g.topCandidates) {
      console.log(`   ${String(c.finalEvalUserCp).padStart(5)} cp user | maxLoss ${String(c.maxLossCp).padStart(3)} | ${c.plies} plies | ${c.id} | ${c.moves.join(" ")}`);
    }
    if (!groupFilter && g.failing.length > 0) {
      console.log(`   failing (first ${g.failing.length}):`);
      for (const f of g.failing) {
        const m = f.failingPlies.slice(0, 3).map((p) => `ply${p.ply} ${p.san} -${p.lossCp}`).join(", ");
        console.log(`     ${f.id} (maxLoss ${f.maxLossCp}): ${m}`);
      }
    }
  }
  if (!groupFilter) console.log(`\nWrote ${path.relative(process.cwd(), OUTPUT_FILE)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
