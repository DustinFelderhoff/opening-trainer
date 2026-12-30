import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { parseLondonContent } from "./londonContent";
import { judgeMove, teachingSequence } from "./londonTree";
import { OPENING_SPECS } from "./openingSpec";
import {
  branchScenarios,
  runAttempt,
  runNode,
  runReply,
  scenarioById,
  startRun,
} from "./branchDrill";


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

  it("expanded alternate branches are tagged, reachable and kept after main lines", () => {
    for (const spec of OPENING_SPECS) {
      const tree = load(spec.contentFolder)!.tree;
      const altNodes = Object.values(tree.nodes).filter((node) => node.alt);
      expect(altNodes.length, spec.id).toBeGreaterThan(0);
      for (const node of Object.values(tree.nodes)) {
        for (const branch of node.alternateBranches ?? []) {
          expect(node.lineAlternatives, `${node.id} ${branch.san}`).toContain(branch.san);
          expect(branch.replies.length, `${node.id} ${branch.san}`).toBeGreaterThan(0);
          for (const reply of branch.replies) {
            expect(tree.nodes[reply.child], `${node.id} ${branch.san} ${reply.san}`).toBeTruthy();
          }
        }
      }
      const ordered = teachingSequence(tree);
      const lastMain = ordered.map((node) => Boolean(node.alt)).lastIndexOf(false);
      const firstAlt = ordered.map((node) => Boolean(node.alt)).indexOf(true);
      expect(firstAlt, spec.id).toBeGreaterThan(lastMain);
      // The appended family comes after every main-line family.
      const lastFamily = tree.families[tree.families.length - 1];
      expect(lastFamily.id).toBe("other-lines");
      expect(lastFamily.label).toBe("Other lines");
      expect(lastFamily.teachingOrder).toBe(tree.families.length);
      for (const node of altNodes) {
        expect(node.families, node.id).toContain("other-lines");
        expect(node.positionKey.length).toBeGreaterThan(0);
        if (node.id !== "root") {
          const expected = `x-${createHash("sha1").update(node.positionKey).digest("hex").slice(0, 8)}`;
          expect(node.id, node.id).toBe(expected);
        }
      }
    }
  });

  it("the replies drill continues into the alternate subtree after the opponent replies", () => {
    let found: {
      tree: typeof caro.tree;
      scenario: ReturnType<typeof branchScenarios>[number];
      index: number;
      san: string;
      childId: string;
    } | null = null;
    for (const spec of OPENING_SPECS) {
      const tree = load(spec.contentFolder)!.tree;
      for (const scenario of branchScenarios(tree, 8)) {
        for (let index = 0; index < scenario.nodes.length; index += 1) {
          const node = tree.nodes[scenario.nodes[index]];
          for (const branch of node.alternateBranches ?? []) {
            if (branch.replies.length > 0) {
              found = { tree, scenario, index, san: branch.san, childId: branch.replies[0].child };
              break;
            }
          }
          if (found) break;
        }
        if (found) break;
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    const { tree, scenario, index, san, childId } = found!;
    const depth = 8;
    let run = startRun(tree, scenario, depth);
    for (let step = 0; step < index; step += 1) {
      const node = tree.nodes[scenario.nodes[step]];
      const move = new Chess(node.fen).move(node.correct);
      const played = runAttempt(tree, scenario, run, move.from, move.to);
      run = runReply(tree, scenario, played.run);
    }
    const node = tree.nodes[scenario.nodes[index]];
    const alt = new Chess(node.fen).move(san);
    const played = runAttempt(tree, scenario, run, alt.from, alt.to);
    expect(played.outcome).toBe("correct");
    expect(played.run.engine).toBe(false);
    expect(played.run.phase).toBe("reply");
    const next = scenarioById(tree, played.run.scenarioId, depth);
    expect(next).not.toBeNull();
    expect(next!.nodes[next!.nodes.length - 1]).toBe(childId);
    const replied = runReply(tree, next!, played.run);
    expect(runNode(tree, next!, replied)?.id).toBe(childId);
  });
});

function fenAfter(fen: string, san: string): string {
  const board = new Chess(fen);
  board.move(san);
  return board.fen();
}
