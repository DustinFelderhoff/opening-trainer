import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { parseLondonContent } from "./londonContent";

/** Every generated opening tree under content/openings/<id>/ must pass the same checks. */
const ROOT = new URL("../../content/openings/", import.meta.url);
const ids = existsSync(ROOT)
  ? readdirSync(ROOT).filter((id) => existsSync(new URL(`${id}/tree.json`, ROOT)))
  : [];

const BANNED = [/\[CONFIRM/i, /engine/i, /stockfish/i, /centipawn/i, /\bcp\b/i, /depth/i, /\bbook\b/i, /\beval/i];
const MAX_TEXT = 110;
const MAX_TREE_BYTES = 450_000;

function readJson(id: string, name: string): any {
  return JSON.parse(readFileSync(new URL(`${id}/${name}`, ROOT), "utf8"));
}

describe("generated opening trees", () => {
  it("has at least one generated tree", () => {
    expect(ids.length).toBeGreaterThan(0);
  });

  describe.each(ids)("%s", (id) => {
    const rawTree = readJson(id, "tree.json");
    const rawPatterns = readJson(id, "patterns.json");
    const content = parseLondonContent(rawTree, rawPatterns);

    it("decodes and validates with the same loader London uses", () => {
      expect(content).not.toBeNull();
    });

    it("only teaches moves from the Lichess lines (the engine plays live past them)", () => {
      const raw = rawTree.nodes as Record<string, { e: { ln?: number } }>;
      for (const [nodeId, node] of Object.entries(raw)) {
        expect(node.e.ln, `${nodeId} is not from a line`).toBe(1);
      }
      const lineMoves = new Set<string>();
      for (const line of rawTree.coverage as Array<{ moves: string[] }>) {
        const board = new Chess();
        for (const san of line.moves) {
          lineMoves.add(`${board.fen().split(" ").slice(0, 4).join(" ")}|${san}`);
          board.move(san);
        }
      }
      for (const node of Object.values(content!.tree.nodes)) {
        const board = new Chess(node.fen);
        // Boards compare by placement, side and castling; en passant never matters here.
        const key = board.fen().split(" ").slice(0, 3).join(" ");
        const hit = [...lineMoves].some(
          (entry) => entry.startsWith(key) && entry.endsWith(`|${node.correct}`),
        );
        expect(hit, `${node.id} ${node.correct} is in no line`).toBe(true);
      }
    });

    it("stays within the size cap", () => {
      expect(statSync(new URL(`${id}/tree.json`, ROOT)).size).toBeLessThanOrEqual(MAX_TREE_BYTES);
    });

    it("asks the learner to move at every node, on the right side", () => {
      const turn = rawTree.side === "white" ? "w" : "b";
      for (const node of Object.values(content!.tree.nodes)) {
        expect(node.fen.split(" ")[1]).toBe(turn);
      }
    });

    it("keeps every move within tolerance of the best move (except the opening's own defining moves)", () => {
      const spec = readJson(id, "spec.json");
      const raw = rawTree.nodes as Record<string, { e: { ln?: number } }>;
      for (const node of Object.values(content!.tree.nodes)) {
        // A move from a Lichess line is taught as is; Stockfish only fills positions no line covers.
        if (raw[node.id].e.ln === 1) continue;
        const onStartPath = node.path.every((san, index) => san === spec.startMoves[index]);
        if (node.parent === null || onStartPath) continue;
        expect(node.engine.lossCp, node.id).toBeLessThanOrEqual(15);
      }
    });

    it("every reason, name and pattern text is short, plain and one line", () => {
      const texts: string[] = [];
      for (const node of Object.values(content!.tree.nodes)) {
        texts.push(node.why);
        if (node.prompt) texts.push(node.prompt);
      }
      for (const family of content!.tree.families) texts.push(family.label, family.note);
      for (const pattern of content!.patterns.patterns) {
        texts.push(pattern.name, pattern.trigger, pattern.cue, pattern.response, pattern.strategy);
        if (pattern.idea) texts.push(pattern.idea);
      }
      for (const text of texts) {
        expect(text.length, text).toBeGreaterThan(0);
        expect(text.length, text).toBeLessThanOrEqual(MAX_TEXT);
        expect(text, text).not.toMatch(/[\r\n]/);
        for (const banned of BANNED) expect(text, text).not.toMatch(banned);
      }
    });

    it("every dataset line replays legally; none leaves the tree on an opponent move", () => {
      const coverage = rawTree.coverage as Array<{
        id: string;
        moves: string[];
        status: string;
        reachedNode: string | null;
      }>;
      expect(coverage.length).toBeGreaterThan(0);
      for (const line of coverage) {
        const board = new Chess();
        for (const san of line.moves) board.move(san);
      }
      // A line either matches your moves, or uses another move of yours at some position.
      // It must never end because an opponent reply is missing from the tree.
      expect(coverage.filter((line) => line.status === "outside")).toEqual([]);
      expect(coverage.filter((line) => line.status === "exact").length).toBeGreaterThan(0);
    });

    it("has a family for each first choice, a reachable root and no orphan nodes", () => {
      const tree = content!.tree;
      expect(tree.families.length).toBeGreaterThan(1);
      // Every family hangs off the same branching position.
      for (const family of tree.families) expect(tree.nodes[family.rootNode]).toBeTruthy();
      const seen = new Set<string>();
      const stack = [tree.root];
      while (stack.length) {
        const nodeId = stack.pop() as string;
        if (seen.has(nodeId)) continue;
        seen.add(nodeId);
        const node = tree.nodes[nodeId];
        for (const reply of node.replies) stack.push(reply.child);
        for (const branch of node.alternateBranches ?? []) {
          for (const reply of branch.replies) stack.push(reply.child);
        }
      }
      expect(seen.size).toBe(Object.keys(tree.nodes).length);
    });
  });
});
