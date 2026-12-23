import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LONDON_CACHE_NAME,
  LONDON_INVALID_MESSAGE,
  LONDON_OFFLINE_MESSAGE,
  clearLondonContentCacheForTests,
  loadLondonContent,
  loadLondonPatterns,
  loadLondonTree,
  parseLondonContent,
  type LondonPatterns,
  type LondonTree,
} from "./londonContent";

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
});

describe("londonContent parsing", () => {
  it("accepts the generated tree.json + patterns.json pair", () => {
    const content = parseLondonContent(ACTUAL_TREE, ACTUAL_PATTERNS);
    expect(content).not.toBeNull();
    expect(Object.keys(content!.tree.nodes)).toHaveLength(153);
    expect(content!.tree.families).toHaveLength(10);
    expect(content!.patterns.patterns).toHaveLength(14);
    expect(content!.tree.nodes[content!.tree.root].correct).toBe("d4");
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
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "https://example.test/app/content/london/tree.json",
      "https://example.test/app/content/london/patterns.json",
    ]);
    expect(cache.puts).toEqual([
      "https://example.test/app/content/london/tree.json",
      "https://example.test/app/content/london/patterns.json",
    ]);
    // loadLondonTree / loadLondonPatterns aliases share the same memo.
    await expect(loadLondonTree("https://example.test/app/")).resolves.toMatchObject({
      ok: true,
    });
    await expect(loadLondonPatterns("https://example.test/app/")).resolves.toMatchObject({
      ok: true,
    });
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
