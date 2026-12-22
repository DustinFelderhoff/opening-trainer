import { describe, expect, it } from "vitest";
import {
  branchAlternatives,
  buildLessonTree,
  extendToLeaf,
  nodeAtPath,
  preferredChild,
  walkedLines,
} from "./lessonTree";

const lines = [
  { moves: ["d4", "Nf6", "Nf3", "g6", "Bf4"] },
  { moves: ["d4", "Nf6", "Nf3", "g6", "Bf4", "Bg7", "e3"] },
  { moves: ["d4", "Nf6", "Nf3", "d5", "Bf4"] },
  { moves: ["d4", "d5", "Nf3"] },
  { moves: ["d4", "d5", "Bf4", "c5", "e3"] },
];

describe("lessonTree", () => {
  const root = buildLessonTree(lines);

  it("merges shared prefixes and counts lines through each node", () => {
    expect(root.children.map((c) => c.move)).toEqual(["d4"]);
    const afterD4 = nodeAtPath(root, ["d4"]);
    expect(afterD4?.children.map((c) => `${c.move}:${c.count}`)).toEqual([
      "Nf6:3",
      "d5:2",
    ]);
    const afterNf6Nf3 = nodeAtPath(root, ["d4", "Nf6", "Nf3"]);
    expect(afterNf6Nf3?.children.map((c) => c.move)).toEqual(["g6", "d5"]);
  });

  it("prefers the most common continuation and keeps repertoire order on ties", () => {
    const afterD4 = nodeAtPath(root, ["d4"])!;
    expect(preferredChild(afterD4)?.move).toBe("Nf6");
    const afterNf6Nf3 = nodeAtPath(root, ["d4", "Nf6", "Nf3"])!;
    // g6 (2 lines) beats d5 (1 line)
    expect(preferredChild(afterNf6Nf3)?.move).toBe("g6");
  });

  it("extends a prefix along the most common continuation to a leaf or cap", () => {
    expect(extendToLeaf(root, ["d4"])).toEqual([
      "d4",
      "Nf6",
      "Nf3",
      "g6",
      "Bf4",
      "Bg7",
      "e3",
    ]);
    expect(extendToLeaf(root, ["d4"], 3)).toEqual(["d4", "Nf6", "Nf3"]);
    expect(extendToLeaf(root, ["d4", "d5"])).toEqual(["d4", "d5", "Nf3"]);
    expect(extendToLeaf(root, ["d4", "Nf6", "Bf4"])).toEqual([
      "d4",
      "Nf6",
      "Bf4",
    ]);
  });

  it("returns the lines whose full move sequence was walked", () => {
    const repertoireLines = [
      { id: "short", moves: ["d4", "Nf6", "Nf3", "g6", "Bf4"] },
      { id: "mid", moves: ["d4", "Nf6", "Nf3", "g6", "Bf4", "Bg7", "e3"] },
      { id: "other", moves: ["d4", "d5", "Bf4"] },
    ];
    expect(
      walkedLines(repertoireLines, [
        "d4",
        "Nf6",
        "Nf3",
        "g6",
        "Bf4",
        "Bg7",
        "e3",
        "d6",
      ]).map((l) => l.id),
    ).toEqual(["short", "mid"]);
  });

  it("lists sibling branch alternatives along a path in path order", () => {
    const options = branchAlternatives(root, [
      "d4",
      "Nf6",
      "Nf3",
      "g6",
      "Bf4",
    ]);
    expect(options.map((o) => `${o.ply}:${o.move}`)).toEqual([
      "1:d5",
      "3:d5",
    ]);
    expect(options[0].prefix).toEqual(["d4"]);
    expect(options[1].prefix).toEqual(["d4", "Nf6", "Nf3"]);
  });
});
