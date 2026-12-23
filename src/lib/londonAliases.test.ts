import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LONDON_ALIAS_META,
  LONDON_NODE_ALIASES,
  resolveLondonNodeId,
  treeMatchesLondonAliasSet,
} from "./londonAliases";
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

const MOVED_IDS = [
  ["d5", "d5~Bf4", "Bf4"],
  ["d5-nf6-bf4-g6-e3-bg7", "d5-nf6-bf4-g6-e3-bg7~Bd3", "Bd3"],
  ["nf6", "nf6~Bf4", "Bf4"],
  ["g6", "g6~Nf3", "Nf3"],
  ["g6-bg7-bf4-d6-nf6", "g6-bg7-bf4-d6-nf6~Be3", "Be3"],
  ["e6", "e6~Nc3", "Nc3"],
  ["c5-nf6", "c5-nf6~Nc3", "Nc3"],
  ["f5", "f5~Nc3", "Nc3"],
  ["d6", "d6~e4", "e4"],
  ["c6", "c6~e4", "e4"],
  ["nc6", "nc6~d5", "d5"],
] as const;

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
    expect(resolveLondonNodeId("nf6-g6")).toBe("nf6~Bf4");
    expect(resolveLondonNodeId("d5-e6")).toBe("d5~Bf4");
  });

  it("gives the 11 move-changed nodes new ids and never aliases their old ids", () => {
    const tree = content.tree;
    expect(MOVED_IDS).toHaveLength(11);
    for (const [oldId, newId, move] of MOVED_IDS) {
      expect(tree.nodes[oldId], oldId).toBeUndefined();
      expect(oldId in LONDON_NODE_ALIASES, oldId).toBe(false);
      expect(resolveLondonNodeId(oldId)).toBe(oldId);
      expect(tree.nodes[newId], newId).toBeTruthy();
      expect(tree.nodes[newId].correct).toBe(move);
    }
    const changed = (tree.idDiff?.sameIdMoveChanged ?? []) as Array<{
      id: string;
      oldId?: string;
    }>;
    expect(changed).toHaveLength(11);
    for (const entry of changed) {
      expect(tree.nodes[entry.id], entry.id).toBeTruthy();
      expect(entry.oldId && tree.nodes[entry.oldId]).toBeUndefined();
    }
  });

  it("keeps all 22 legacy London lines mapped to current nodes", () => {
    expect(content.tree.legacyLines).toHaveLength(22);
    for (const line of content.tree.legacyLines) {
      expect(content.tree.nodes[line.mappedTo], line.lineId).toBeTruthy();
    }
  });

  it("only applies aliases to the tree they were generated for", () => {
    const tree = content.tree;
    expect(treeMatchesLondonAliasSet(tree)).toBe(true);
    expect(LONDON_ALIAS_META.format).toBe("london-next-compact/1");
    expect(LONDON_ALIAS_META.schema).toBe(2);
    expect(LONDON_ALIAS_META.removedIds).toHaveLength(132);
    expect(treeMatchesLondonAliasSet({ ...tree, schema: 1 })).toBe(false);
    expect(treeMatchesLondonAliasSet({ ...tree, format: "old" })).toBe(false);
    expect(treeMatchesLondonAliasSet({ ...tree, contentId: "other" })).toBe(false);
    expect(
      treeMatchesLondonAliasSet({
        ...tree,
        idDiff: { removedIds: ["missing"] },
      }),
    ).toBe(false);
    expect(
      treeMatchesLondonAliasSet({
        ...tree,
        nodes: { ...tree.nodes, "d5-e6": {} },
      }),
    ).toBe(false);
    const removedTarget = { ...tree.nodes };
    delete removedTarget["d5~Bf4"];
    expect(
      treeMatchesLondonAliasSet({ ...tree, nodes: removedTarget }),
    ).toBe(false);
  });
});
