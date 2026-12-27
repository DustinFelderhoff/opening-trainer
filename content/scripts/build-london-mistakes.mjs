// Common mistakes Black can make at early London book positions, with the move
// that punishes each one. Offline build step: the app only reads the result.
//
// For every book position up to learner move MAX_MOVE (after White's taught
// move, Black to move) the engine ranks Black's ten best replies. A reply that is
// not already in the book and costs Black at least SLIP_WIN_PCT_LOSS win chance
// is a "tempting mistake". The two cheapest (most natural-looking) are kept when
// White's winning reply is clearly best. Original data derived from our own tree
// and Stockfish; nothing is copied from another product.
//
// Usage: node scripts/build-london-mistakes.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";
import { Engine, ENGINE_LABEL, CONTENT_ROOT } from "./lib/engine.mjs";

const MAX_MOVE = 6;
const DEPTH = 14;
const BLACK_LINES = 10;
const PER_POSITION = 3;
const SLIP_WIN_PCT_LOSS = 12; // same cut-off the coach uses for puzzles
const UNIQUE_WIN_GAP = 5;
const UNIQUE_CP_GAP = 80;
const PV_PLIES = 4;

const tree = JSON.parse(
  readFileSync(path.join(CONTENT_ROOT, "london", "next", "tree.json"), "utf8"),
);

const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const toCp = (score) =>
  score.type === "cp"
    ? score.value
    : (score.value >= 0 ? 1 : -1) * (10000 - Math.min(Math.abs(score.value), 100));

const engine = new Engine();
await engine.start();

const items = [];
const nodes = Object.values(tree.nodes).filter(
  (node) =>
    typeof node.fen === "string" &&
    !node.id.startsWith("side:") &&
    Math.floor(node.path.length / 2) + 1 <= MAX_MOVE,
);

let searched = 0;
for (const node of nodes) {
  const chess = new Chess(node.fen);
  try {
    chess.move(node.correct);
  } catch {
    continue;
  }
  if (chess.isGameOver()) continue;
  const fenBlack = chess.fen();
  const book = new Set(
    node.replies.map((reply) => {
      const c = new Chess(fenBlack);
      const m = c.move(reply.san);
      return `${m.from}${m.to}${m.promotion ?? ""}`;
    }),
  );
  const blackSearch = await engine.analyse(fenBlack, { depth: DEPTH, multipv: BLACK_LINES });
  searched += 1;
  const lines = blackSearch.lines;
  if (lines.length < 2) continue;
  const best = winPct(toCp(lines[0].score));
  const tempting = lines
    .slice(1)
    .map((line) => ({
      uci: line.pvUci[0],
      loss: best - winPct(toCp(line.score)),
    }))
    .filter((c) => !book.has(c.uci) && c.loss >= SLIP_WIN_PCT_LOSS)
    .sort((a, b) => a.loss - b.loss);
  let kept = 0;
  for (const candidate of tempting) {
    if (kept >= PER_POSITION) break;
    const after = new Chess(fenBlack);
    after.move({
      from: candidate.uci.slice(0, 2),
      to: candidate.uci.slice(2, 4),
      ...(candidate.uci.length > 4 ? { promotion: candidate.uci[4] } : {}),
    });
    if (after.isGameOver()) continue;
    const white = await engine.analyse(after.fen(), { depth: DEPTH, multipv: 2 });
    searched += 1;
    if (white.lines.length === 0) continue;
    if (white.lines.length > 1) {
      const gapWin = winPct(toCp(white.lines[0].score)) - winPct(toCp(white.lines[1].score));
      const gapCp = toCp(white.lines[0].score) - toCp(white.lines[1].score);
      if (gapWin < UNIQUE_WIN_GAP && gapCp < UNIQUE_CP_GAP) continue;
    }
    const pv = white.lines[0].pvUci.slice(0, PV_PLIES);
    // The line must replay legally.
    const check = new Chess(after.fen());
    let legal = true;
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
    if (!legal || pv.length === 0) continue;
    items.push([
      node.id,
      candidate.uci,
      pv.join(" "),
      Math.round(candidate.loss * 10) / 10,
      node.correct,
    ]);
    kept += 1;
  }
}

await engine.close();

const out = {
  schema: 1,
  engine: ENGINE_LABEL,
  depth: DEPTH,
  maxMove: MAX_MOVE,
  slipWinPctLoss: SLIP_WIN_PCT_LOSS,
  note: "[nodeId, Black's tempting mistake (UCI), White's winning line (UCI, space separated), win% Black gives up, White's move before it (SAN)]",
  items,
};
const file = path.join(CONTENT_ROOT, "london", "mistakes.json");
writeFileSync(file, `${JSON.stringify(out)}\n`);
console.log(
  `positions ${nodes.length}, searches ${searched}, mistakes ${items.length}, bytes ${JSON.stringify(out).length}`,
);
