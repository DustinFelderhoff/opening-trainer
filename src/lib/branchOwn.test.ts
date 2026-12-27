import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { branchScenarios } from "./branchDrill";
import { firstReplyFallback, gamesFromPack, loadOwnCounts, ownNodeCounts } from "./branchOwn";
import type { CoachPack } from "./coachPack";
import { parseLondonContent, type LondonContent } from "./londonContent";

const content = parseLondonContent(
  JSON.parse(readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8")),
  JSON.parse(readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8")),
) as LondonContent;
const { tree } = content;
const twoMove = branchScenarios(tree, 3).filter((s) => s.nodes.length === 2);

describe("ownNodeCounts", () => {
  it("counts games that reached a position, once per game, by position", () => {
    const a = twoMove[0];
    const pathA = tree.nodes[a.nodes[1]].path;
    const counts = ownNodeCounts(tree, [{ moves: pathA }, { moves: pathA }, { moves: pathA.slice(0, 2) }]);
    expect(counts[a.nodes[1]]).toBe(2);
    expect(counts[a.nodes[0]]).toBe(3);
  });

  it("ignores a game that cannot be replayed and keeps what it reached", () => {
    const a = twoMove[0];
    const path = [...tree.nodes[a.nodes[0]].path, "Qz9"];
    const counts = ownNodeCounts(tree, [{ moves: path }, { moves: ["zz"] }]);
    expect(counts[a.nodes[0]]).toBe(1);
    expect(counts[a.nodes[1]]).toBeUndefined();
  });

  it("counts a transposed move order through the same position", () => {
    const a = tree.nodes[twoMove[0].nodes[1]];
    const counts = ownNodeCounts(tree, [{ moves: a.path }]);
    expect(counts[a.id]).toBe(1);
  });
});

describe("gamesFromPack and fallback", () => {
  it("keeps only White games that carry per-move data", () => {
    const san = (s: string) => ({ san: s });
    const pack = {
      games: [
        { userColor: "white", review: { moves: [san("d4"), san("d5")] } },
        { userColor: "black", review: { moves: [san("e4")] } },
        { userColor: "white" },
        { userColor: "white", review: { moves: [] } },
      ],
    } as unknown as CoachPack;
    expect(gamesFromPack(pack)).toEqual([{ moves: ["d4", "d5"] }]);
    expect(gamesFromPack(null)).toEqual([]);
  });

  it("falls back to the baked first-reply sample", () => {
    const counts = firstReplyFallback(tree);
    const root = tree.nodes[tree.root];
    const d5 = root.replies.find((r) => r.san === "d5")!;
    expect(counts[d5.child]).toBe(6);
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(10);
  });

  it("loadOwnCounts never throws and returns the sample when no games are stored", async () => {
    const counts = await loadOwnCounts(tree);
    expect(counts).toBeTruthy();
    expect(typeof counts).toBe("object");
  });
});
