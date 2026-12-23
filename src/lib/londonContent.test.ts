import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";
import {
  LONDON_CACHE_NAME,
  LONDON_INVALID_MESSAGE,
  LONDON_OFFLINE_MESSAGE,
  clearLondonContentCacheForTests,
  loadLondonContent,
  parseLondonContent,
  type LondonPatterns,
  type LondonTree,
} from "./londonContent";
import { decodeLondonCompact } from "./londonCompact";

const ACTUAL_TREE = JSON.parse(
  readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8"),
) as unknown;
const ACTUAL_PATTERNS = JSON.parse(
  readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8"),
) as unknown;

function minimalFixture(): { tree: LondonTree; patterns: LondonPatterns } {
  const node = {
    id: "root",
    family: null,
    families: [],
    parent: null,
    path: [],
    lastBlackMove: null,
    positionKey: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -",
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    correct: "d4",
    correctUci: "d2d4",
    plan: "centre",
    pattern: "pat-root",
    prompt: "Take the centre.",
    why: "d4 claims the centre.",
    textSource: "authored",
    chosenBy: "repertoire-root",
    engine: {
      engine: "stockfish-17.1-lite-single",
      depth: 18,
      bestMove: "e4",
      bestCp: 38,
      playedCp: 24,
      lossCp: 14,
    },
    alternatives: [],
    replies: [],
    terminal: true,
    aliases: [],
  };
  const family = {
    id: "d5",
    firstMove: "d5",
    label: "...d5",
    note: "note",
    rootNode: "root",
    teachingOrder: 1,
    ownCount: 0,
    nodeCount: 1,
    nodes: ["root"],
  };
  const pattern = {
    id: "pat-root",
    name: "Root setup",
    trigger: "trigger",
    cue: "cue",
    response: "response",
    idea: "idea",
    strategy: "strategy",
    exampleNode: "root",
    miniFen: node.fen,
    nodeCount: 1,
    nodeIds: ["root"],
  };
  return {
    tree: {
      schema: 1,
      contentId: "test",
      title: "Test",
      source: "original",
      licence: "CC0",
      generator: "test",
      generatedAt: "2026-12-23T00:00:00.000Z",
      engine: {
        engine: "stockfish-17.1-lite-single",
        depthEarly: 18,
        depthLate: 14,
        multiPv: 6,
        toleranceCp: 15,
      },
      counts: {},
      rootDecision: {},
      system: {},
      teachingOrder: {
        families: [
          {
            id: "d5",
            firstMove: "d5",
            ownCount: 0,
            genericWeight: 5,
            authoredIndex: 0,
            order: 1,
          },
        ],
      },
      legacyPolicy: "test",
      root: "root",
      patternsFile: "patterns.json",
      families: [family],
      nodes: { root: node },
      legacyLines: [],
    } as unknown as LondonTree,
    patterns: {
      schema: 1,
      contentId: "test-patterns",
      title: "Patterns",
      source: "original",
      licence: "CC0",
      generator: "test",
      generatedAt: "2026-12-23T00:00:00.000Z",
      treeFile: "tree.json",
      counts: {},
      patterns: [pattern],
    } as unknown as LondonPatterns,
  };
}

class MemoryCache {
  entries = new Map<string, unknown>();
  deletes: string[] = [];
  puts: string[] = [];
  async match(url: string) {
    return this.entries.get(url);
  }
  async put(url: string, response: unknown) {
    this.puts.push(url);
    this.entries.set(url, response);
  }
  async delete(url: string) {
    this.deletes.push(url);
    return this.entries.delete(url);
  }
}

function cacheStorage(cache: MemoryCache) {
  return {
    open: vi.fn(async (name: string) => {
      expect(name).toBe(LONDON_CACHE_NAME);
      return cache;
    }),
  };
}

function jsonResponse(data: unknown, ok = true) {
  const make = () => ({
    ok,
    json: async () => data,
  });
  return {
    ...make(),
    clone: () => make(),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearLondonContentCacheForTests();
  delete repertoire.l;
});

describe("londonContent parsing", () => {
  it("accepts the promoted compact live tree.js + patterns.json pair", () => {
    const content = parseLondonContent(ACTUAL_TREE, ACTUAL_PATTERNS);
    expect(content).not.toBeNull();
    expect((ACTUAL_TREE as { format?: string }).format).toBe(
      "london-next-compact/1",
    );
    expect(Object.keys(content!.tree.nodes)).toHaveLength(197);
    expect(content!.tree.families).toHaveLength(10);
    expect(content!.patterns.patterns).toHaveLength(14);
    expect(content!.tree.sideLessons).toHaveLength(6);
    expect(content!.tree.sideFamilies).toHaveLength(1);
    expect(content!.tree.nodes[content!.tree.root].correct).toBe("d4");
  });

  it("decodes compact output equal to the full next tree for all nodes, patterns and side lessons", () => {
    const fullTree = JSON.parse(
      readFileSync(new URL("../../content/london/next/tree.json", import.meta.url), "utf8"),
    );
    const fullPatterns = JSON.parse(
      readFileSync(new URL("../../content/london/next/patterns.json", import.meta.url), "utf8"),
    );
    const compactTree = JSON.parse(
      readFileSync(new URL("../../content/london/next/compact/tree.json", import.meta.url), "utf8"),
    );
    const compactPatterns = JSON.parse(
      readFileSync(new URL("../../content/london/next/compact/patterns.json", import.meta.url), "utf8"),
    );
    const decoded = decodeLondonCompact(compactTree, compactPatterns);
    expect(decoded).not.toBeNull();
    expect(Object.keys(decoded!.tree.nodes)).toHaveLength(197);
    const fields = [
      "parent",
      "lastBlackMove",
      "positionKey",
      "correct",
      "correctUci",
      "pattern",
      "why",
      "prompt",
      "textSource",
      "chosenBy",
    ] as const;
    const engineFields = [
      "engine",
      "depth",
      "multiPv",
      "toleranceCp",
      "hardCapCp",
      "bestMove",
      "bestCp",
      "playedCp",
      "lossCp",
      "pass",
      "withinHardCap",
      "chosenIsEngineBest",
      "chosenBy",
      "londonChoice",
      "exception",
      "label",
      "rootCommitment",
      "londonMove",
      "londonMoveCp",
      "londonMoveLossCp",
    ] as const;
    for (const [id, node] of Object.entries(fullTree.nodes) as Array<[string, any]>) {
      const d = decoded!.tree.nodes[id];
      expect(d, id).toBeTruthy();
      for (const field of fields) {
        expect(d[field], `${id}.${field}`).toEqual(node[field]);
      }
      expect(d.terminal).toBe(node.terminal);
      expect(d.path).toEqual(node.path);
      expect(d.fen).toEqual(node.fen);
      expect(d.alternatives).toEqual(node.alternatives.map((a: any) => ({ ...a })));
      expect(d.replies).toEqual(node.replies);
      expect(d.middlegamePlan).toBe(node.middlegamePlan);
      for (const field of engineFields) {
        expect(d.engine[field], `${id}.engine.${field}`).toEqual(node.engine[field]);
      }
    }
    expect(decoded!.tree.families.map((f) => f.nodes)).toEqual(
      fullTree.families.map((f: any) => f.nodes),
    );
    expect(decoded!.tree.sideLessons).toEqual(fullTree.sideLessons);
    expect(decoded!.tree.sideFamilies).toEqual(fullTree.sideFamilies);
    expect(decoded!.tree.coverage).toEqual(fullTree.coverage);
    expect(decoded!.tree.idDiff).toEqual(fullTree.idDiff);
    for (const pattern of fullPatterns.patterns as any[]) {
      const d = decoded!.patterns.patterns.find((p) => p.id === pattern.id);
      expect(d, pattern.id).toBeTruthy();
      for (const field of ["name", "trigger", "cue", "response", "strategy"]) {
        expect((d as any)[field]).toBe(pattern[field]);
      }
      expect(d!.nodeIds).toEqual(pattern.nodeIds);
      expect(d!.nodeCount).toBe(pattern.nodeCount);
      expect(d!.exampleNode).toBe(pattern.exampleNode);
      expect(d!.miniFen).toBe(pattern.miniFen);
    }
    expect(decodeLondonCompact({ ...compactTree, format: "other" }, compactPatterns)).toBeNull();
  });

  it("rejects schema, root, patternsFile and pattern-membership failures", () => {
    const base = minimalFixture();
    expect(parseLondonContent(base.tree, base.patterns)).not.toBeNull();

    expect(
      parseLondonContent({ ...base.tree, schema: 2 }, base.patterns),
    ).toBeNull();
    expect(
      parseLondonContent({ ...base.tree, root: "missing" }, base.patterns),
    ).toBeNull();
    expect(
      parseLondonContent({ ...base.tree, patternsFile: "other.json" }, base.patterns),
    ).toBeNull();
    expect(
      parseLondonContent(base.tree, { ...base.patterns, treeFile: "other.json" }),
    ).toBeNull();

    const badNodePattern = structuredClone(base);
    badNodePattern.tree.nodes.root.pattern = "pat-unknown";
    expect(
      parseLondonContent(badNodePattern.tree, badNodePattern.patterns),
    ).toBeNull();

    const orphanPattern = structuredClone(base);
    orphanPattern.patterns.patterns.push({
      ...orphanPattern.patterns.patterns[0],
      id: "pat-orphan",
      name: "Orphan",
      nodeIds: ["root"],
    });
    expect(parseLondonContent(orphanPattern.tree, orphanPattern.patterns)).toBeNull();

    const badNode = structuredClone(base);
    (badNode.tree.nodes.root as unknown as Record<string, unknown>).why = null;
    expect(parseLondonContent(badNode.tree, badNode.patterns)).toBeNull();

    const badReply = structuredClone(base);
    badReply.tree.nodes.root.replies = [{ san: "e5", child: "missing" }];
    expect(parseLondonContent(badReply.tree, badReply.patterns)).toBeNull();
  });

  it("rejects malformed engineless or non-numeric alternatives", () => {
    const base = minimalFixture();
    const bad = structuredClone(base);
    (bad.tree.nodes.root.engine as unknown as Record<string, unknown>).bestCp = "x";
    expect(parseLondonContent(bad.tree, bad.patterns)).toBeNull();
    const badAlt = structuredClone(base);
    (badAlt.tree.nodes.root.alternatives as unknown as unknown[]).push({
      san: "Nf3",
      uci: "g1f3",
      evalCp: null,
      lossCp: 5,
    });
    expect(parseLondonContent(badAlt.tree, badAlt.patterns)).toBeNull();
  });
});

describe("loadLondonContent", () => {
  it("fetches the .json path first, validates, memoises and caches both files", async () => {
    const fixture = minimalFixture();
    repertoire.l = ["stale-id"];
    const cache = new MemoryCache();
    vi.stubGlobal("caches", cacheStorage(cache));
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("tree.json")) return jsonResponse(fixture.tree);
      if (url.endsWith("patterns.json")) return jsonResponse(fixture.patterns);
      return jsonResponse({}, false);
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = loadLondonContent("https://example.test/app/");
    const second = loadLondonContent("https://example.test/app/");
    expect(second).toBe(first);
    await expect(first).resolves.toEqual({
      ok: true,
      content: { tree: fixture.tree, patterns: fixture.patterns },
    });
    expect(repertoire.l).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "https://example.test/app/content/london/tree.json",
      "https://example.test/app/content/london/patterns.json",
    ]);
    expect(cache.puts).toEqual([
      "https://example.test/app/content/london/tree.json",
      "https://example.test/app/content/london/patterns.json",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to the extensionless runtime asset when .json is unavailable", async () => {
    const fixture = minimalFixture();
    const cache = new MemoryCache();
    vi.stubGlobal("caches", cacheStorage(cache));
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith(".json")) return jsonResponse({}, false);
      if (url.endsWith("/tree")) return jsonResponse(fixture.tree);
      if (url.endsWith("/patterns")) return jsonResponse(fixture.patterns);
      return jsonResponse({}, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadLondonContent("https://example.test/app/");
    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(cache.puts).toEqual([
      "https://example.test/app/content/london/tree",
      "https://example.test/app/content/london/patterns",
    ]);
  });

  it("serves from Cache Storage offline after a successful load and never rejects", async () => {
    const fixture = minimalFixture();
    const cache = new MemoryCache();
    const storage = cacheStorage(cache);
    vi.stubGlobal("caches", storage);
    const online = vi.fn(async (url: string) =>
      url.includes("tree") ? jsonResponse(fixture.tree) : jsonResponse(fixture.patterns),
    );
    vi.stubGlobal("fetch", online);
    await expect(loadLondonContent("https://example.test/")).resolves.toMatchObject({
      ok: true,
    });
    clearLondonContentCacheForTests();

    const offlineFetch = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", offlineFetch);
    vi.stubGlobal("caches", storage);
    const result = await loadLondonContent("https://example.test/");
    expect(result.ok).toBe(true);
    expect(offlineFetch).not.toHaveBeenCalled();
  });

  it("returns an offline result when fetch fails and retries after the failure clears", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("caches", undefined);
    const failing = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", failing);
    await expect(loadLondonContent("https://example.test/")).resolves.toEqual({
      ok: false,
      offline: true,
      message: LONDON_OFFLINE_MESSAGE,
    });
    expect(failing).toHaveBeenCalledTimes(4);
    // A second call retries (the failed promise is not memoised) but warns once.
    await expect(loadLondonContent("https://example.test/")).resolves.toMatchObject({
      ok: false,
      offline: true,
    });
    expect(warn).toHaveBeenCalledTimes(1);

    const fixture = minimalFixture();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("tree") ? jsonResponse(fixture.tree) : jsonResponse(fixture.patterns),
      ),
    );
    await expect(loadLondonContent("https://example.test/")).resolves.toMatchObject({
      ok: true,
    });
  });

  it("does not cache a failed parse and reports an unavailable result", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cache = new MemoryCache();
    vi.stubGlobal("caches", cacheStorage(cache));
    const invalidJson = vi.fn(async () => ({
      ok: true,
      json: async () => {
        throw new Error("bad json");
      },
      clone: () => jsonResponse({}),
    }));
    vi.stubGlobal("fetch", invalidJson);
    await expect(loadLondonContent("https://example.test/")).resolves.toEqual({
      ok: false,
      offline: false,
      message: "London content needs one online visit first.",
    });
    expect(cache.puts).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("never rejects on a malformed base URL", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("caches", undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadLondonContent("http://[bad")).resolves.toEqual({
      ok: false,
      offline: true,
      message: LONDON_OFFLINE_MESSAGE,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not cache schema-invalid JSON and fails closed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const cache = new MemoryCache();
    vi.stubGlobal("caches", cacheStorage(cache));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("tree")
          ? jsonResponse({ schema: 2 })
          : jsonResponse({ schema: 1, treeFile: "tree.json", patterns: [] }),
      ),
    );
    await expect(loadLondonContent("https://example.test/")).resolves.toEqual({
      ok: false,
      offline: false,
      message: LONDON_INVALID_MESSAGE,
    });
    expect(cache.puts).toEqual([]);
  });
});
