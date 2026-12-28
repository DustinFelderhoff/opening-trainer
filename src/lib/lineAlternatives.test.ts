import { existsSync, readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { parseLondonContent } from "./londonContent";
import { judgeMove } from "./londonTree";
import { OPENING_SPECS } from "./openingSpec";
import { branchScenarios, runAttempt, runReply, startRun } from "./branchDrill";

function load(folder: string) {
  const read = (name: string) => {
    const url = new URL(`../../content/${folder}/${name}.json`, import.meta.url);
    return existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : null;
  };
  return parseLondonContent(read("tree"), read("patterns"));
}

describe("other Lichess line moves are accepted", () => {
  for (const spec of OPENING_SPECS) {
    it(`${spec.id}: every alternative is a legal move that differs from the taught one`, () => {
      const content = load(spec.contentFolder)!;
      for (const node of Object.values(content.tree.nodes)) {
        for (const san of node.lineAlternatives ?? []) {
          expect(san, node.id).not.toBe(node.correct);
          expect(() => new Chess(node.fen).move(san), `${node.id} ${san}`).not.toThrow();
        }
      }
    });
  }

  const caro = load("openings/caro-kann")!;
  const withAlt = Object.values(caro.tree.nodes).find((node) => (node.lineAlternatives ?? []).length > 0)!;

  it("judges an alternative as correct and flags it; other moves stay wrong", () => {
    const alt = withAlt.lineAlternatives![0];
    const board = new Chess(withAlt.fen);
    const move = board.move(alt);
    const result = judgeMove(withAlt, move.from, move.to);
    expect(result).toMatchObject({ outcome: "correct", alternative: true, san: alt });
    const legal = new Chess(withAlt.fen)
      .moves({ verbose: true })
      .find((m) => m.san !== withAlt.correct && !withAlt.lineAlternatives!.includes(m.san))!;
    expect(judgeMove(withAlt, legal.from, legal.to).outcome).toBe("wrong");
    const taught = new Chess(withAlt.fen).move(withAlt.correct);
    expect(judgeMove(withAlt, taught.from, taught.to).alternative).toBeUndefined();
  });

  it("the replies drill ends the book on an alternative and hands over to the engine", () => {
    const scenario = branchScenarios(caro.tree, 4).find((s) =>
      s.nodes.some((id) => (caro.tree.nodes[id].lineAlternatives ?? []).length > 0),
    )!;
    const index = scenario.nodes.findIndex(
      (id) => (caro.tree.nodes[id].lineAlternatives ?? []).length > 0,
    );
    let run = startRun(caro.tree, scenario, 4);
    for (let step = 0; step < index; step += 1) {
      const node = caro.tree.nodes[scenario.nodes[step]];
      const move = new Chess(node.fen).move(node.correct);
      run = runReply(caro.tree, scenario, runAttempt(caro.tree, scenario, run, move.from, move.to).run);
    }
    const node = caro.tree.nodes[scenario.nodes[index]];
    const alt = node.lineAlternatives![0];
    const move = new Chess(node.fen).move(alt);
    const result = runAttempt(caro.tree, scenario, run, move.from, move.to);
    expect(result.outcome).toBe("correct");
    expect(result.grade).toBe(true);
    // The position after the alternative, never the taught move.
    expect(result.run.fen).toBe(fenAfter(node.fen, alt));
    expect(result.run.phase === "reply" || result.run.phase === "done").toBe(true);
  });
});

function fenAfter(fen: string, san: string): string {
  const board = new Chess(fen);
  board.move(san);
  return board.fen();
}
