import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import {
  parseLondonContent,
  type LondonContent,
  type LondonNode,
} from "./londonContent";
import {
  correctMove,
  engineLabel,
  familyById,
  familyForNode,
  fenAfterMove,
  formatCp,
  isEngineSays,
  judgeMove,
  legacyReferenceLines,
  missMessage,
  missNote,
  nextFamily,
  nextPosition,
  nodeByPositionKey,
  orderedFamilies,
  patternById,
  patternForNode,
  patternIncludesNode,
  patternNameForNode,
  patternNodes,
  teachingSequence,
} from "./londonTree";

const rawTree = JSON.parse(
  readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8"),
) as unknown;
const rawPatterns = JSON.parse(
  readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8"),
) as unknown;
const content = parseLondonContent(rawTree, rawPatterns) as LondonContent;
const { tree, patterns } = content;
const nodes = Object.values(tree.nodes);

function legalMoves(node: LondonNode) {
  const chess = new Chess(node.fen);
  return chess.moves({ verbose: true });
}

describe("London tree primitives", () => {
  it("formats White-POV cp as pawns with an explicit sign", () => {
    expect(formatCp(28)).toBe("+0.28");
    expect(formatCp(7)).toBe("+0.07");
    expect(formatCp(0)).toBe("0.00");
    expect(formatCp(-42)).toBe("−0.42");
    expect(formatCp(-4)).toBe("−0.04");
    expect(formatCp(Number.NaN)).toBe("0.00");
  });

  it("formats the stored engine and depth label", () => {
    const depth18 = nodes.find((node) => node.engine.depth === 18)!;
    const depth14 = nodes.find((node) => node.engine.depth === 14)!;
    expect(engineLabel(depth18)).toBe(
      "Stockfish 17.1 lite-single, depth 18",
    );
    expect(engineLabel(depth14)).toBe(
      "Stockfish 17.1 lite-single, depth 14",
    );
  });

  it("orders families by teachingOrder with ...d5 first", () => {
    const families = orderedFamilies(tree);
    expect(families.map((family) => family.id)).toEqual([
      "d5",
      "nf6",
      "g6",
      "d6",
      "c6",
      "e6",
      "c5",
      "f5",
      "nc6",
      "e5",
    ]);
    expect(families.map((family) => family.teachingOrder)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(familyById(tree, "d5")?.nodeCount).toBe(69);
    expect(familyForNode(tree, tree.nodes["d5~Bf4"])?.id).toBe("d5");
    expect(familyForNode(tree, tree.nodes.root)).toBeNull();
    expect(nextFamily(tree, "d5")?.id).toBe("nf6");
    expect(nextFamily(tree, "e5")?.id).toBe("d5");
    expect(nextFamily(tree, null)?.id).toBe("d5");
  });

  it("looks up transpositions by positionKey and keeps one node per position", () => {
    const keys = new Set(nodes.map((node) => node.positionKey));
    expect(keys.size).toBe(197);
    for (const node of nodes) {
      expect(nodeByPositionKey(tree, node.positionKey)?.id).toBe(node.id);
    }
    expect(nodeByPositionKey(tree, "not-a-position")).toBeNull();
    expect(nodes.some((node) => node.aliases.length > 0)).toBe(true);
    expect(nodes.find((node) => node.id === "x-c2f402ca")?.aliases).toHaveLength(1);
  });

  it("builds a unique depth-first teaching sequence and next position never repeats", () => {
    const sequence = teachingSequence(tree);
    expect(sequence).toHaveLength(197);
    expect(new Set(sequence.map((node) => node.id)).size).toBe(197);
    expect(sequence[0].id).toBe("root");
    expect(sequence[1].id).toBe("d5~Bf4");
    expect(sequence[2].id).toBe(tree.nodes["d5~Bf4"].replies[0].child);
    for (let index = 0; index < sequence.length; index += 1) {
      const current = sequence[index];
      const next = nextPosition(tree, current.id);
      expect(next).not.toBeNull();
      expect(next!.id).not.toBe(current.id);
      expect(next!.id).toBe(sequence[(index + 1) % sequence.length].id);
    }
    const skipped = new Set([sequence[1].id, sequence[2].id]);
    expect(nextPosition(tree, "root", skipped)?.id).toBe(sequence[3].id);
    expect(nextPosition(tree, "missing")?.id).toBe("root");
  });

  it("describes the single recommended move from correct/correctUci", () => {
    expect(correctMove(tree.nodes.root)).toEqual({
      san: "d4",
      from: "d2",
      to: "d4",
    });
    expect(fenAfterMove(tree.nodes.root.fen, "d4")).toContain(
      "8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1",
    );
    expect(fenAfterMove(tree.nodes.root.fen, "not-a-move")).toBe(
      tree.nodes.root.fen,
    );
    const castle = nodes.find((node) => node.correctUci === "e1g1");
    expect(castle).toBeTruthy();
    expect(correctMove(castle!)).toMatchObject({ from: "e1", to: "g1" });
  });

  it("accepts only node.correct on all 197 nodes and misses every other legal move", () => {
    expect(nodes).toHaveLength(197);
    for (const node of nodes) {
      const legal = legalMoves(node);
      const matching = legal.find(
        (move) => move.san === node.correct && `${move.from}${move.to}${move.promotion ?? ""}` === node.correctUci,
      );
      expect(matching, `correct move for ${node.id}`).toBeTruthy();
      const correct = judgeMove(
        node,
        matching!.from,
        matching!.to,
        matching!.promotion as "q" | "r" | "b" | "n" | undefined,
      );
      expect(correct).toMatchObject({
        outcome: "correct",
        san: node.correct,
      });
      for (const move of legal) {
        if (move === matching) continue;
        const wrong = judgeMove(
          node,
          move.from,
          move.to,
          move.promotion as "q" | "r" | "b" | "n" | undefined,
        );
        expect(wrong.outcome, `wrong move ${move.san} at ${node.id}`).toBe("wrong");
        expect(wrong.san).not.toBe(node.correct);
      }
    }
  });

  it("ignores illegal attempts", () => {
    const node = tree.nodes.root;
    expect(judgeMove(node, "z9", "z8")).toEqual({
      outcome: "illegal",
      san: null,
      uci: null,
    });
    expect(judgeMove(node, "d2", "d5")).toMatchObject({ outcome: "illegal" });
  });

  it("builds short plain miss text without engine names, depths or evals", () => {
    const d5 = tree.nodes["d5~Bf4"];
    const alt = d5.alternatives[0];
    const jargon = /Stockfish|depth|engine|centipawn|\bcp\b|[+−]\d+\.\d+|\[CONFIRM\]/i;
    expect(missMessage(d5, alt.san)).toBe(
      `That move (${alt.san}) doesn't work — try ${d5.correct}.`,
    );
    expect(missMessage(d5, alt.uci)).toBe(
      `That move (${alt.san}) doesn't work — try ${d5.correct}.`,
    );
    expect(missMessage(d5, "e4")).toBe(
      `That move (e4) doesn't work — try ${d5.correct}.`,
    );
    expect(missMessage({ ...d5, alternatives: [] }, alt.san)).toBe(
      `That move (${alt.san}) doesn't work — try ${d5.correct}.`,
    );
    expect(missMessage(d5, null)).toBe(
      `Not this move — try ${d5.correct}.`,
    );
    const note = missNote(d5);
    expect(note.startsWith(`Best move: ${d5.correct}.`)).toBe(true);
    expect(note).not.toMatch(jargon);
    expect(note.length).toBeLessThanOrEqual(110);

    const long = { ...d5, why: "x".repeat(200) };
    expect(missNote(long).length).toBeLessThanOrEqual(110);
    expect(missNote(long).endsWith("…")).toBe(true);
    for (const node of nodes) {
      const texts = [missMessage(node, null), missNote(node)];
      const nodeAlt = node.alternatives[0];
      if (nodeAlt) texts.push(missMessage(node, nodeAlt.san));
      for (const text of texts) {
        expect(text, `miss text for ${node.id}`).not.toMatch(jargon);
        expect(text.length, `miss length for ${node.id}`).toBeLessThanOrEqual(110);
        expect(text, `miss names correct move for ${node.id}`).toContain(
          node.correct,
        );
      }
    }
  });

  it("resolves pattern membership and names for every node", () => {
    for (const node of nodes) {
      const pattern = patternForNode(patterns, node);
      expect(pattern, `pattern for ${node.id}`).toBeTruthy();
      expect(pattern!.id).toBe(node.pattern);
      expect(patternIncludesNode(pattern, node.id)).toBe(true);
      expect(patternIncludesNode(pattern, "missing")).toBe(false);
      expect(patternNameForNode(content, node)).toBe(pattern!.name);
    }
    for (const pattern of patterns.patterns) {
      expect(patternById(patterns, pattern.id)).toBe(pattern);
      const members = patternNodes(tree, pattern);
      expect(members).toHaveLength(pattern.nodeCount);
      expect(members.every((node) => node.pattern === pattern.id)).toBe(true);
      expect(pattern.nodeIds.every((id) => tree.nodes[id]?.pattern === pattern.id)).toBe(
        true,
      );
    }
    expect(patternById(patterns, "missing")).toBeNull();
    expect(patternNodes(tree, null)).toEqual([]);
    expect(patternById(patterns, "pat-london-setup")?.nodeCount).toBe(25);
    expect(patternById(patterns, "pat-pawn-triangle")?.nodeCount).toBe(10);
  });

  it("marks Engine-says only when chosenBy and textSource are both engine", () => {
    const engineNode = nodes.find(
      (node) => node.chosenBy === "engine" && node.textSource === "engine",
    )!;
    expect(isEngineSays(engineNode)).toBe(true);
    const bookNode = nodes.find((node) => node.chosenBy === "london-book")!;
    expect(isEngineSays(bookNode)).toBe(false);
    expect(
      isEngineSays({ ...engineNode, textSource: "authored" }),
    ).toBe(false);
    expect(
      isEngineSays({ ...bookNode, textSource: "engine", chosenBy: "london-book" }),
    ).toBe(false);
  });

  it("keeps the 22 legacy London reference lines mapped and read-only", () => {
    const legacy = legacyReferenceLines(tree);
    expect(legacy).toHaveLength(22);
    expect(legacy.every((line) => line.referenceOnly)).toBe(true);
    expect(legacy.some((line) => line.lineId === "a48-london-system")).toBe(true);
    expect(legacy.every((line) => Boolean(tree.nodes[line.mappedTo]))).toBe(true);
  });
});
