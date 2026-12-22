import { describe, expect, it } from "vitest";
import { repertoire } from "../data";
import {
  branchAlternatives,
  buildLessonTree,
  extendToLeaf,
  nodeAtPath,
  preferredChild,
  resolveLessonLine,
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

  it("marks exactly the walked lines, dropping an abandoned branch after a switch", () => {
    const repertoireLines = [
      { id: "shortest", moves: ["d4"] },
      { id: "trunk", moves: ["d4", "d5", "Nf3", "Nf6", "Bf4"] },
      { id: "branch-a", moves: ["d4", "d5", "Nf3", "Nf6", "Bf4", "c5"] },
      { id: "branch-b", moves: ["d4", "d5", "Nf3", "Nf6", "Bf4", "e6"] },
      { id: "other-order", moves: ["d4", "Nf6", "Nf3", "d5", "Bf4"] },
    ];
    const switched = ["d4", "d5", "Nf3", "Nf6", "Bf4", "e6"];
    expect(walkedLines(repertoireLines, switched).map((l) => l.id)).toEqual([
      "shortest",
      "trunk",
      "branch-b",
    ]);
    // Partial walk of the shared prefix before switching marks no incomplete line.
    expect(
      walkedLines(repertoireLines, ["d4", "d5", "Nf3"]).map((l) => l.id),
    ).toEqual(["shortest"]);
    // Divergent same-length line is not over-marked.
    expect(
      walkedLines(repertoireLines, ["d4", "d5", "Nf3", "Nf6", "Bf4", "e6"]).map(
        (l) => l.id,
      ),
    ).not.toContain("other-order");
    expect(
      walkedLines(repertoireLines, ["d4", "d5", "Nf3", "Nf6", "Bf4", "c5"]).map(
        (l) => l.id,
      ),
    ).not.toContain("branch-b");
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

describe("London study guide tree", () => {
  const whiteLines = repertoire.openings.filter((opening) => opening.color === "white");
  const whiteTree = buildLessonTree(whiteLines);

  it("reaches every White repertoire line from the initial position through tree children", () => {
    for (const line of whiteLines) {
      expect(nodeAtPath(whiteTree, line.moves), line.id).not.toBeNull();
    }
  });

  it("has a default guide path from the initial position that is a real line", () => {
    const defaultPath = extendToLeaf(whiteTree, []);
    expect(defaultPath.length).toBeGreaterThan(0);
    expect(whiteLines.some((line) => line.moves.join(" ") === defaultPath.join(" "))).toBe(
      true,
    );
    const walked = walkedLines(whiteLines, defaultPath);
    expect(walked.length).toBeGreaterThan(0);
    expect(walked.length).toBeLessThan(whiteLines.length);
    const drill = [...walked].sort((a, b) => b.moves.length - a.moves.length)[0]?.id;
    expect(walked.map((line) => line.id)).toContain(drill);
  });
});

describe("resolveLessonLine", () => {
  it("resolves every repertoire line to the same identity as its drill target", () => {
    let mismatches = 0;
    for (const color of ["white", "black"] as const) {
      const colorLines = repertoire.openings.filter((line) => line.color === color);
      const tree = buildLessonTree(colorLines);
      for (const line of colorLines) {
        const resolution = resolveLessonLine(line, tree);
        const walked = walkedLines(colorLines, resolution.moves);
        const drillId =
          [...walked].sort((a, b) => b.moves.length - a.moves.length)[0]?.id ??
          resolution.id;
        if (resolution.id !== drillId) mismatches += 1;
      }
    }
    expect(mismatches).toBe(0);
    expect(repertoire.openings).toHaveLength(132);
  });

  it("resolves the Hillbilly Attack row to the extended Schaeffer Gambit line", () => {
    const blackLines = repertoire.openings.filter((line) => line.color === "black");
    const tree = buildLessonTree(blackLines);
    const hillbilly = blackLines.find(
      (line) => line.id === "b10-caro-kann-defense-hillbilly-attack",
    )!;
    const resolution = resolveLessonLine(hillbilly, tree);
    expect(resolution.extends).toBe(true);
    expect(resolution.id).toBe(
      "b10-caro-kann-defense-hillbilly-attack-schaeffer-gambit",
    );
    expect(resolution.moves.length).toBeGreaterThan(hillbilly.moves.length);
  });

  it("does not flag extends for a line that already reaches its leaf", () => {
    const blackLines = repertoire.openings.filter((line) => line.color === "black");
    const tree = buildLessonTree(blackLines);
    const schaeffer = blackLines.find(
      (line) =>
        line.id === "b10-caro-kann-defense-hillbilly-attack-schaeffer-gambit",
    )!;
    const resolution = resolveLessonLine(schaeffer, tree);
    expect(resolution.id).toBe(schaeffer.id);
    expect(resolution.extends).toBe(false);
  });
});
