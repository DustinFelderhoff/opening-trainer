import { existsSync, readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { parseLondonContent } from "./londonContent";
import { findOpeningPosition } from "./londonOpeningPosition";
import { OPENING_SPECS } from "./openingSpec";

const trees = OPENING_SPECS.flatMap((spec) => {
  const read = (name: string) => {
    const url = new URL(`../../content/${spec.contentFolder}/${name}.json`, import.meta.url);
    return existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : null;
  };
  const content = parseLondonContent(read("tree"), read("patterns"));
  return content ? [{ spec, tree: content.tree }] : [];
});

describe("findOpeningPosition", () => {
  it("finds the opening position for a board, ignoring the move counters", () => {
    const caro = trees.find((entry) => entry.spec.id === "caro-kann")!;
    const node = Object.values(caro.tree.nodes)[1];
    const withOtherCounters = node.fen.split(" ").slice(0, 4).join(" ") + " 7 19";
    const found = findOpeningPosition(withOtherCounters, trees);
    expect(found).not.toBeNull();
    const target = trees.find((entry) => entry.spec.id === found!.openingId)!.tree.nodes[found!.nodeId];
    expect(target.fen.split(" ").slice(0, 3)).toEqual(node.fen.split(" ").slice(0, 3));
  });

  it("returns null for a board no tree reaches", () => {
    const odd = new Chess();
    for (const san of ["a4", "h5", "a5", "h4", "a6", "h3"]) odd.move(san);
    expect(findOpeningPosition(odd.fen(), trees)).toBeNull();
  });
});
