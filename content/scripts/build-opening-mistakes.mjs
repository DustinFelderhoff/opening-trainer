// Common mistakes an opponent can make at early book positions of a generated opening tree,
// with the line that punishes each one. Offline build step: the app only reads the result.
//
//   node scripts/build-opening-mistakes.mjs --spec openings/<id>/spec.json
//
// Same method as the London list: at each book position (after your taught move) the engine ranks the
// opponent's ten best replies. A reply that is not already in the book and costs the opponent at least
// SLIP_WIN_PCT_LOSS win chance is a tempting mistake. The cheapest few are kept when your winning reply is
// clearly best. Original data from our own tree and Stockfish.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { Engine, ENGINE_LABEL } from "./lib/engine.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const args = process.argv.slice(2);
const at = args.indexOf("--spec");
if (at === -1) throw new Error("Usage: build-opening-mistakes.mjs --spec openings/<id>/spec.json");
const specPath = path.resolve(ROOT, args[at + 1]);
const dir = path.dirname(specPath);
const SPEC = JSON.parse(readFileSync(specPath, "utf8"));

// Defaults match the London method; a spec with a short tree can loosen them under "mistakes".
const TUNE = SPEC.mistakes ?? {};
const MAX_PLIES = TUNE.maxPlies ?? 10; // positions up to this many half-moves deep
const DEPTH = 14;
const OPPONENT_LINES = TUNE.opponentLines ?? 10;
const PER_POSITION = TUNE.perPosition ?? 3;
const SLIP_WIN_PCT_LOSS = TUNE.slipWinPctLoss ?? 12; // same cut-off the coach uses for puzzles
const UNIQUE_WIN_GAP = TUNE.uniqueWinGap ?? 5;
const UNIQUE_CP_GAP = TUNE.uniqueCpGap ?? 80;
const PV_PLIES = 4;

const tree = JSON.parse(readFileSync(path.join(dir, "tree.json"), "utf8"));
const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const toCp = (score) =>
  score.type === "cp"
    ? score.value
    : (score.value >= 0 ? 1 : -1) * (10000 - Math.min(Math.abs(score.value), 100));
const uciOf = (move) => `${move.from}${move.to}${move.promotion ?? ""}`;

const engine = new Engine();
await engine.start();

const items = [];
const nodes = Object.entries(tree.nodes).filter(([, node]) => node.m.length <= MAX_PLIES);
let searched = 0;
for (const [id, node] of nodes) {
  const chess = new Chess();
  for (const san of node.m) chess.move(san);
  try {
    chess.move(node.c);
  } catch {
    continue;
  }
  if (chess.isGameOver()) continue;
  const fenOpp = chess.fen();
  const book = new Set(
    node.r.map(([san]) => {
      const c = new Chess(fenOpp);
      return uciOf(c.move(san));
    }),
  );
  const search = await engine.analyse(fenOpp, { depth: DEPTH, multipv: OPPONENT_LINES });
  searched += 1;
  const lines = search.lines;
  if (lines.length < 2) continue;
  const best = winPct(toCp(lines[0].score));
  const tempting = lines
    .slice(1)
    .map((line) => ({ uci: line.pvUci[0], loss: best - winPct(toCp(line.score)) }))
    .filter((c) => !book.has(c.uci) && c.loss >= SLIP_WIN_PCT_LOSS)
    .sort((a, b) => a.loss - b.loss);
  let kept = 0;
  for (const candidate of tempting) {
    if (kept >= PER_POSITION) break;
    const after = new Chess(fenOpp);
    after.move({
      from: candidate.uci.slice(0, 2),
      to: candidate.uci.slice(2, 4),
      ...(candidate.uci.length > 4 ? { promotion: candidate.uci[4] } : {}),
    });
    if (after.isGameOver()) continue;
    const reply = await engine.analyse(after.fen(), { depth: DEPTH, multipv: 2 });
    searched += 1;
    if (reply.lines.length === 0) continue;
    if (reply.lines.length > 1) {
      const gapWin = winPct(toCp(reply.lines[0].score)) - winPct(toCp(reply.lines[1].score));
      const gapCp = toCp(reply.lines[0].score) - toCp(reply.lines[1].score);
      if (gapWin < UNIQUE_WIN_GAP && gapCp < UNIQUE_CP_GAP) continue;
    }
    const pv = reply.lines[0].pvUci.slice(0, PV_PLIES);
    const check = new Chess(after.fen());
    let legal = pv.length > 0;
    for (const uci of pv) {
      try {
        check.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(uci.length > 4 ? { promotion: uci[4] } : {}),
        });
      } catch {
        legal = false;
        break;
      }
    }
    if (!legal) continue;
    items.push([id, candidate.uci, pv.join(" "), Math.round(candidate.loss * 10) / 10, node.c]);
    kept += 1;
  }
}
await engine.close();

const out = {
  schema: 1,
  engine: ENGINE_LABEL,
  depth: DEPTH,
  maxPlies: MAX_PLIES,
  slipWinPctLoss: SLIP_WIN_PCT_LOSS,
  note: "[nodeId, the opponent's tempting mistake (UCI), your winning line (UCI, space separated), win% they give up, your move before it (SAN)]",
  items,
};
writeFileSync(path.join(dir, "mistakes.json"), `${JSON.stringify(out)}\n`);
console.log(
  `${SPEC.id}: positions ${nodes.length}, searches ${searched}, mistakes ${items.length}, bytes ${JSON.stringify(out).length}`,
);
