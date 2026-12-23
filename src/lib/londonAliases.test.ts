import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LONDON_NODE_ALIASES, resolveLondonNodeId } from "./londonAliases";
import { parseLondonContent, type LondonContent } from "./londonContent";

const content = parseLondonContent(
  JSON.parse(
    readFileSync(
      new URL("../../content/london/tree.json", import.meta.url),
      "utf8",
    ),
  ),
  JSON.parse(
    readFileSync(
      new URL("../../content/london/patterns.json", import.meta.url),
      "utf8",
    ),
  ),
) as LondonContent;

describe("London node id aliases", () => {
  it("maps every removed tree id to an existing current node id", () => {
    const tree = content.tree;
    const removed = (tree.idDiff?.removedIds ?? []) as string[];
    expect(removed).toHaveLength(132);
    expect(Object.keys(LONDON_NODE_ALIASES).sort()).toEqual([...removed].sort());
    for (const [oldId, newId] of Object.entries(LONDON_NODE_ALIASES)) {
      expect(tree.nodes[oldId], oldId).toBeUndefined();
      expect(tree.nodes[newId], `${oldId} -> ${newId}`).toBeTruthy();
      expect(resolveLondonNodeId(oldId)).toBe(newId);
    }
    expect(resolveLondonNodeId("root")).toBe("root");
    expect(resolveLondonNodeId("nf6-g6")).toBe("nf6");
    expect(resolveLondonNodeId("d5-e6")).toBe("d5");
  });

  it("keeps all 22 legacy London lines mapped to current nodes", () => {
    expect(content.tree.legacyLines).toHaveLength(22);
    for (const line of content.tree.legacyLines) {
      expect(content.tree.nodes[line.mappedTo], line.lineId).toBeTruthy();
    }
  });
});
