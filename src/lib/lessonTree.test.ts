import { describe, expect, it } from "vitest";
import { repertoire } from "../data";
import {
  branchAlternatives,
  buildLessonTree,
  exactLessonIdentity,
  extendToLeaf,
  guideIdentity,
  hasMoreBelow,
  initialLessonGuide,
  nodeAtPath,
  plyMoveHeading,
  preferredChild,
  resolveGuideLine,
  resolveLessonLine,
  walkedLines,
  type LessonNode,
} from "./lessonTree";
import { formatMoveLabel } from "./moveText";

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
    expect(repertoire.openings).toHaveLength(172);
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

function leafPaths(root: LessonNode): string[][] {
  const paths: string[][] = [];
  const visit = (node: LessonNode, path: string[]) => {
    if (node.children.length === 0) {
      if (path.length > 0) paths.push(path);
      return;
    }
    for (const child of node.children) visit(child, [...path, child.move]);
  };
  visit(root, []);
  return paths;
}

function nodePaths(root: LessonNode): string[][] {
  const paths: string[][] = [];
  const visit = (node: LessonNode, path: string[]) => {
    if (path.length > 0) paths.push(path);
    for (const child of node.children) visit(child, [...path, child.move]);
  };
  visit(root, []);
  return paths;
}

describe("plyMoveHeading", () => {
  it("uses the move number from ply and marks opponent moves", () => {
    expect(plyMoveHeading(0, "white")).toBe("Move 1");
    expect(plyMoveHeading(1, "white")).toBe("Move 1 · opponent reply");
    expect(plyMoveHeading(2, "white")).toBe("Move 2");
    expect(plyMoveHeading(3, "white")).toBe("Move 2 · opponent reply");
    expect(plyMoveHeading(1, "black")).toBe("Move 1");
    expect(plyMoveHeading(2, "black")).toBe("Move 2 · opponent reply");
  });

  it("matches the A48 branch group headings and button labels", () => {
    const whiteLines = repertoire.openings.filter((line) => line.color === "white");
    const tree = buildLessonTree(whiteLines);
    const a48 = whiteLines.find((line) => line.id === "a48-london-system")!;
    const guide = resolveLessonLine(a48, tree).moves;
    const headings = new Map<string, string>();
    for (const option of branchAlternatives(tree, guide)) {
      headings.set(
        `${option.move}:${option.ply}`,
        `${plyMoveHeading(option.ply, "white")} | ${formatMoveLabel(option.ply, option.move)}`,
      );
    }
    expect(headings.get("d5:1")).toBe("Move 1 · opponent reply | 1... d5");
    expect(headings.get("g6:1")).toBe("Move 1 · opponent reply | 1... g6");
    expect(headings.get("Bf4:2")).toBe("Move 2 | 2. Bf4");
    expect(headings.get("e6:3")).toBe("Move 2 · opponent reply | 2... e6");
    expect(headings.get("d5:3")).toBe("Move 2 · opponent reply | 2... d5");
  });

  it("matches every branch group heading to its move labels in both trees", () => {
    for (const color of ["white", "black"] as const) {
      const colorLines = repertoire.openings.filter((line) => line.color === color);
      const tree = buildLessonTree(colorLines);
      for (const path of leafPaths(tree)) {
        for (const option of branchAlternatives(tree, path)) {
          const heading = plyMoveHeading(option.ply, color);
          const label = formatMoveLabel(option.ply, option.move);
          const headingNumber = heading.match(/^Move (\d+)/)?.[1];
          const labelNumber = label.match(/^(\d+)/)?.[1];
          expect(headingNumber, `${color} ${label}`).toBe(labelNumber);
          const moveColor = option.ply % 2 === 0 ? "white" : "black";
          expect(heading.includes("opponent reply")).toBe(moveColor !== color);
          expect(label.includes("...")).toBe(option.ply % 2 === 1);
        }
      }
    }
  });

  it("groups the Hillbilly final alternatives under Move 2", () => {
    const blackLines = repertoire.openings.filter((line) => line.color === "black");
    const tree = buildLessonTree(blackLines);
    const hillbilly = blackLines.find(
      (line) => line.id === "b10-caro-kann-defense-hillbilly-attack",
    )!;
    const guide = resolveLessonLine(hillbilly, tree).moves;
    const options = branchAlternatives(tree, guide).filter(
      (option) => option.prefix.length >= 2,
    );
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) {
      // White's second move is the opponent's move for a Black repertoire line.
      expect(plyMoveHeading(option.ply, "black")).toBe("Move 2 · opponent reply");
      expect(plyMoveHeading(option.ply, "white")).toBe("Move 2");
      expect(formatMoveLabel(option.ply, option.move)).toMatch(/^2\. /);
    }
  });
});

describe("hasMoreBelow", () => {
  it("reports content below the visible area with a one-pixel tolerance", () => {
    expect(hasMoreBelow(0, 574, 116)).toBe(true);
    expect(hasMoreBelow(456, 574, 116)).toBe(true);
    expect(hasMoreBelow(457, 574, 116)).toBe(false);
    expect(hasMoreBelow(458, 574, 116)).toBe(false);
    expect(hasMoreBelow(0, 100, 116)).toBe(false);
  });
});

describe("resolveGuideLine and guideIdentity", () => {
  const whiteLines = repertoire.openings.filter((line) => line.color === "white");
  const blackLines = repertoire.openings.filter((line) => line.color === "black");
  const whiteTree = buildLessonTree(whiteLines);
  const blackTree = buildLessonTree(blackLines);

  it("picks the longest matching line, preferring the exact walk", () => {
    const sample = [
      { id: "short", moves: ["d4", "Nf6"] },
      { id: "exact", moves: ["d4", "Nf6", "Nf3", "g6"] },
      { id: "longer", moves: ["d4", "Nf6", "Nf3", "g6", "Bf4", "Bg7"] },
      { id: "other", moves: ["e4"] },
    ];
    expect(resolveGuideLine(["d4", "Nf6", "Nf3", "g6"], sample)?.id).toBe("exact");
    expect(resolveGuideLine(["d4", "Nf6", "Nf3"], sample)?.id).toBe("short");
    expect(resolveGuideLine(["e4", "c5"], sample)?.id).toBe("other");
    expect(resolveGuideLine(["c4"], sample)).toBeUndefined();
    expect(
      resolveGuideLine(["d4", "Nf6"], [
        { id: "first", moves: ["d4", "Nf6"] },
        { id: "second", moves: ["d4", "Nf6"] },
      ])?.id,
    ).toBe("first");
  });

  it("matches every repertoire line's initial identity to resolveLessonLine", () => {
    let mismatches = 0;
    for (const [color, colorLines, tree] of [
      ["white", whiteLines, whiteTree],
      ["black", blackLines, blackTree],
    ] as const) {
      for (const line of colorLines) {
        const resolution = resolveLessonLine(line, tree);
        const identity = guideIdentity({
          line,
          guide: resolution.moves,
          lines: colorLines,
        });
        if (
          identity.learnedId !== resolution.id ||
          identity.drillId !== resolution.id ||
          identity.learnedId !== identity.drillId
        ) {
          mismatches += 1;
        }
        expect(identity.learnedIds, `${color} ${line.id}`).toEqual([
          resolution.id,
        ]);
      }
    }
    expect(mismatches).toBe(0);
  });

  it("renames and re-targets after taking the Hillbilly 2. c4 branch", () => {
    const hillbilly = blackLines.find(
      (line) => line.id === "b10-caro-kann-defense-hillbilly-attack",
    )!;
    const initialGuide = resolveLessonLine(hillbilly, blackTree).moves;
    const initial = guideIdentity({
      line: hillbilly,
      guide: initialGuide,
      lines: blackLines,
    });
    expect(initial.title).toBe(
      "Caro-Kann Defense: Hillbilly Attack, Schaeffer Gambit",
    );
    expect(initial.caption).toBe("Includes: Caro-Kann Defense: Hillbilly Attack");
    const option = branchAlternatives(blackTree, initialGuide).find(
      (candidate) => candidate.move === "c4",
    )!;
    const branchGuide = extendToLeaf(blackTree, [...option.prefix, option.move]);
    const identity = guideIdentity({
      line: hillbilly,
      guide: branchGuide,
      lines: blackLines,
    });
    expect(branchGuide).toHaveLength(8);
    expect(identity.title).toBe(
      "Caro-Kann Defense: Accelerated Panov Attack, Modern Variation",
    );
    expect(identity.caption).toBe("Includes: Caro-Kann Defense: Hillbilly Attack");
    expect(identity.learnedId).toBe(
      "b10-caro-kann-defense-accelerated-panov-attack-modern-variation",
    );
    expect(identity.drillId).toBe(identity.learnedId);
  });

  it("resolves the A48 5. Bd3 continuation to the 9-ply Bd3 line", () => {
    const a48 = whiteLines.find((line) => line.id === "a48-london-system")!;
    const initialGuide = resolveLessonLine(a48, whiteTree).moves;
    const bd3Guide = extendToLeaf(whiteTree, [...initialGuide, "Bd3"]);
    const identity = guideIdentity({
      line: a48,
      guide: bd3Guide,
      lines: whiteLines,
    });
    expect(bd3Guide).toHaveLength(9);
    expect(identity.title).toBe("London System, with Bd3");
    expect(identity.caption).toBe("Includes: London System");
    expect(identity.learnedId).toBe("a48-london-system-with-bd3");
    expect(identity.learnedId).not.toBe("a48-london-system-3");
    expect(identity.drillId).toBe(identity.learnedId);
  });

  it("resolves every tree branch to a line that prefixes the walked guide", () => {
    for (const [color, colorLines, tree] of [
      ["white", whiteLines, whiteTree],
      ["black", blackLines, blackTree],
    ] as const) {
      for (const path of nodePaths(tree)) {
        const guide = extendToLeaf(tree, path);
        const resolved = resolveGuideLine(guide, colorLines);
        expect(resolved, `${color} ${path.join(" ")}`).toBeDefined();
        expect(guide.slice(0, resolved!.moves.length)).toEqual(resolved!.moves);
        const identity = guideIdentity({
          line: colorLines[0],
          guide,
          lines: colorLines,
        });
        expect(identity.learnedId).toBe(resolved!.id);
        expect(identity.drillId).toBe(identity.learnedId);
        expect(identity.learnedIds).toEqual([resolved!.id]);
        if (resolved!.id === colorLines[0].id) {
          expect(identity.caption).toBeUndefined();
        }
      }
    }
  });

  it("omits a caption when the resolved line shares the tapped row name", () => {
    const a48 = whiteLines.find((line) => line.id === "a48-london-system")!;
    const identity = guideIdentity({
      line: a48,
      guide: resolveLessonLine(a48, whiteTree).moves,
      lines: whiteLines,
    });
    expect(identity.title).toBe("London System");
    expect(identity.learnedId).toBe("a48-london-system-3");
    expect(identity.caption).toBeUndefined();
  });

  it("keeps the study-guide branch: title, all walked ids and longest drill", () => {
    const guide = extendToLeaf(whiteTree, []);
    const a48 = whiteLines.find((line) => line.id === "a48-london-system")!;
    const identity = guideIdentity({
      line: a48,
      guide,
      lines: whiteLines,
      guideTitle: "London System study guide",
    });
    const walked = walkedLines(whiteLines, guide);
    const longest = [...walked].sort(
      (a, b) => b.moves.length - a.moves.length,
    )[0];
    expect(identity.title).toBe("London System study guide");
    expect(identity.caption).toBeUndefined();
    expect(identity.learnedIds).toEqual(walked.map((line) => line.id));
    expect(identity.drillId).toBe(longest.id);
    expect(identity.learnedId).toBe(identity.drillId);
    expect(identity.learnedIds).toContain(identity.drillId);
  });

  it("walks the exact line for named lessons and keeps tree walking for study guides", () => {
    const named = {
      id: "short",
      name: "Short Line",
      moves: ["d4", "d5"],
    };
    const tree = buildLessonTree(lines);
    expect(initialLessonGuide(named, tree)).toEqual(named.moves);
    expect(initialLessonGuide(named, tree)).toHaveLength(named.moves.length);
    expect(initialLessonGuide(named, tree, "Guide").length).toBeGreaterThan(2);
    expect(exactLessonIdentity(named)).toEqual({
      title: "Short Line",
      learnedId: "short",
      drillId: "short",
      learnedIds: ["short"],
    });
  });
});
