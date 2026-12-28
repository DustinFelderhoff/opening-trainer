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
      schema: 2,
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
      schema: 2,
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
  const deletes: string[] = [];
  const opened: string[] = [];
  return {
    deletes,
    opened,
    delete: vi.fn(async (name: string) => {
      deletes.push(name);
      return true;
    }),
    open: vi.fn(async (name: string) => {
      opened.push(name);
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

  it("decodes the promoted compact payload equal to the renamed full next tree", () => {
    const moved: Array<[string, string, string]> = [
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
    ];
    const rename = new Map(moved.map(([oldId, newId]) => [oldId, newId]));
    const rid = (id: string | null) => (id === null ? null : (rename.get(id) ?? id));
    const fullTree = JSON.parse(
      readFileSync(new URL("../../content/london/next/tree.json", import.meta.url), "utf8"),
    );
    const fullPatterns = JSON.parse(
      readFileSync(new URL("../../content/london/next/patterns.json", import.meta.url), "utf8"),
    );
    const decoded = parseLondonContent(ACTUAL_TREE, ACTUAL_PATTERNS)!;
    expect(decoded).not.toBeNull();
    const live = decoded.tree;
    expect(Object.keys(live.nodes)).toHaveLength(197);
    expect(live.schema).toBe(2);
    expect(live.format).toBe("london-next-compact/1");
    expect(live.legacyPolicy).toContain("22 legacy lines are read-only");
    expect(live.legacyPolicy).not.toContain("Side lessons");
    expect(live.legacyPolicy).not.toBe((fullTree as any).sideLessonPolicy);

    const fields = [
      "id",
      "parent",
      "lastBlackMove",
      "positionKey",
      "correct",
      "correctUci",
      "plan",
      "pattern",
      "prompt",
      "why",
      "textSource",
      "chosenBy",
      "terminal",
      "aliases",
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
    const matchedNewIds = new Set<string>();
    for (const [oldId, node] of Object.entries(fullTree.nodes) as Array<[string, any]>) {
      const newId = rid(oldId) as string;
      matchedNewIds.add(newId);
      const d = live.nodes[newId];
      expect(d, newId).toBeTruthy();
      for (const field of fields) {
        expect(d[field], `${newId}.${field}`).toEqual(
          field === "id" ? newId : field === "parent" ? rid(node[field]) : node[field],
        );
      }
      expect(d.path).toEqual(node.path);
      expect(d.fen).toEqual(node.fen);
      expect(d.family).toEqual(node.family);
      expect(d.families).toEqual(node.families);
      expect(d.alternatives).toEqual(node.alternatives.map((a: any) => ({ ...a })));
      expect(d.replies).toEqual(
        node.replies.map((r: any) => ({ san: r.san, child: rid(r.child) })),
      );
      expect(d.middlegamePlan).toBe(node.middlegamePlan);
      for (const field of engineFields) {
        expect(d.engine[field], `${newId}.engine.${field}`).toEqual(node.engine[field]);
      }
    }
    expect(Object.keys(live.nodes).sort()).toEqual([...matchedNewIds].sort());
    for (const [oldId, newId, move] of moved) {
      expect(live.nodes[oldId]).toBeUndefined();
      expect(live.nodes[newId].correct).toBe(move);
    }
    expect(live.families.map((f) => f.rootNode)).toEqual(
      fullTree.families.map((f: any) => rid(f.rootNode)),
    );
    expect(live.families.map((f) => f.id)).toEqual(fullTree.families.map((f: any) => f.id));
    expect(live.sideLessons!.map((l) => l.attachNode)).toEqual(
      fullTree.sideLessons.map((l: any) => rid(l.attachNode)),
    );
    expect(live.sideFamilies).toEqual(
      fullTree.sideFamilies.map((f: any) => ({
        ...f,
        parentNode: rid(f.parentNode),
        nodes: Object.fromEntries(
          Object.entries(f.nodes).map(([id, node]: [string, any]) => [
            id,
            { ...node, parent: node.parent ? rid(node.parent) : node.parent },
          ]),
        ),
      })),
    );
    expect(live.legacyLines.map((l) => l.mappedTo)).toEqual(
      fullTree.legacyLines.map((l: any) => rid(l.mappedTo)),
    );
    expect(live.coverage).toEqual(
      fullTree.coverage.map((c: any) => ({
        ...c,
        ...(typeof c.reachedNode === "string" ? { reachedNode: rid(c.reachedNode) } : {}),
      })),
    );
    expect(live.idDiff?.removedIds).toEqual(fullTree.idDiff.removedIds);
    expect(live.idDiff?.sameIdMoveChanged).toEqual(
      fullTree.idDiff.sameIdMoveChanged.map((e: any) => ({
        ...e,
        oldId: e.id,
        id: rid(e.id),
      })),
    );
    expect(live.teachingOrder).toEqual(fullTree.teachingOrder);
    expect(live.middlegameEntry).toEqual(fullTree.middlegameEntry);
    for (const rawPattern of fullPatterns.patterns as any[]) {
      const d = decoded.patterns.patterns.find((p) => p.id === rawPattern.id);
      expect(d, rawPattern.id).toBeTruthy();
      for (const field of ["name", "trigger", "cue", "response", "idea", "strategy"]) {
        expect((d as any)[field], rawPattern.id + "." + field).toBe(rawPattern[field]);
      }
      expect(d!.nodeIds).toEqual((rawPattern.nodeIds as string[]).map((id) => rid(id)));
      expect(d!.nodeCount).toBe(rawPattern.nodeCount);
      expect(d!.exampleNode).toBe(rid(rawPattern.exampleNode));
      expect(d!.miniFen).toBe(rawPattern.miniFen);
    }
  });

  it("rejects the old compact schema/version", () => {
    const oldTree = {
      ...(ACTUAL_TREE as Record<string, unknown>),
      schema: 1,
    };
    expect(decodeLondonCompact(oldTree, ACTUAL_PATTERNS)).toBeNull();
    expect(
      parseLondonContent(oldTree, {
        ...(ACTUAL_PATTERNS as Record<string, unknown>),
        schema: 1,
      }),
    ).toBeNull();
  });

  it("never throws on malformed compact payloads and returns null", () => {
    const baseTree = ACTUAL_TREE as Record<string, any>;
    const basePatterns = ACTUAL_PATTERNS as Record<string, any>;
    const cases: Array<[string, (tree: Record<string, any>) => void]> = [
      ["garbage move path", (t) => { t.nodes.root.m = "not-an-array"; }],
      ["illegal correct move", (t) => { t.nodes.root.c = "Zz9"; }],
      ["unknown reply child", (t) => { t.nodes.root.r[0][1] = "missing-node"; }],
      ["non-array alternatives", (t) => { t.nodes.root.al = {}; }],
      ["missing engine block", (t) => { delete t.nodes.root.e; }],
      ["truncated nodes map", (t) => { const child = t.nodes[t.root].r[0][1]; delete t.nodes[child]; }],
    ];
    for (const [label, mutate] of cases) {
      const tree = structuredClone(baseTree);
      mutate(tree);
      let result: unknown;
      expect(() => {
        result = decodeLondonCompact(tree, basePatterns);
      }, label).not.toThrow();
      expect(result, label).toBeNull();
    }
  });

  it("rejects schema, root, patternsFile and pattern-membership failures", () => {
    const base = minimalFixture();
    expect(parseLondonContent(base.tree, base.patterns)).not.toBeNull();

    expect(
      parseLondonContent({ ...base.tree, schema: 1 }, base.patterns),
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
  it("fetches the runtime content assets, validates, memoises and caches both files", async () => {
    const fixture = minimalFixture();
    repertoire.l = ["stale-id"];
    const cache = new MemoryCache();
    const storage = cacheStorage(cache);
    vi.stubGlobal("caches", storage);
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/tree")) return jsonResponse(fixture.tree);
      if (url.endsWith("/patterns")) return jsonResponse(fixture.patterns);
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
    expect(storage.deletes).toEqual([
      "opening-trainer-london-v1",
      "opening-trainer-london-chunks-v1",
    ]);
    expect(storage.opened).toEqual([LONDON_CACHE_NAME]);
    // Loading never touches the retired line list any more.
    expect(repertoire.l).toEqual(["stale-id"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "https://example.test/app/content/openings/london/tree",
      "https://example.test/app/content/openings/london/patterns",
    ]);
    expect(cache.puts).toEqual([
      "https://example.test/app/content/openings/london/tree",
      "https://example.test/app/content/openings/london/patterns",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("deletes the v1 cache and never serves an old v1 payload", async () => {
    const fixture = minimalFixture();
    const v1 = new MemoryCache();
    v1.entries.set(
      "https://example.test/app/content/openings/london/tree.json",
      jsonResponse({ ...fixture.tree, schema: 1 }),
    );
    v1.entries.set(
      "https://example.test/app/content/openings/london/patterns.json",
      jsonResponse({ ...fixture.patterns, schema: 1 }),
    );
    const v2 = new MemoryCache();
    const storage = cacheStorage(v2);
    vi.stubGlobal("caches", storage);
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("tree") ? jsonResponse(fixture.tree) : jsonResponse(fixture.patterns),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadLondonContent("https://example.test/app/");
    expect(result.ok).toBe(true);
    expect(storage.deletes).toContain("opening-trainer-london-v1");
    expect(storage.deletes).toContain("opening-trainer-london-chunks-v1");
    expect(v2.puts).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("evicts a wrong-version cached v2 payload and refetches it online", async () => {
    const fixture = minimalFixture();
    const cache = new MemoryCache();
    for (const [name, data] of [
      ["tree", { ...fixture.tree, schema: 1 }],
      ["patterns", { ...fixture.patterns, schema: 1 }],
    ] as const) {
      cache.entries.set(
        `https://example.test/app/content/openings/london/${name}`,
        jsonResponse(data),
      );
    }
    const storage = cacheStorage(cache);
    vi.stubGlobal("caches", storage);
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("tree") ? jsonResponse(fixture.tree) : jsonResponse(fixture.patterns),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadLondonContent("https://example.test/app/");
    expect(result).toMatchObject({ ok: true });
    expect(cache.deletes).toContain(
      "https://example.test/app/content/openings/london/tree",
    );
    expect(cache.deletes).toContain(
      "https://example.test/app/content/openings/london/patterns",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.puts).toEqual([
      "https://example.test/app/content/openings/london/tree",
      "https://example.test/app/content/openings/london/patterns",
    ]);
  });

  it("evicts a malformed cached compact payload (decode returns null, never throws) and refetches", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fixture = minimalFixture();
    const cache = new MemoryCache();
    cache.entries.set(
      "https://example.test/app/content/openings/london/tree",
      jsonResponse({
        format: "london-next-compact/1",
        schema: 2,
        nodes: { root: { m: "not-an-array" } },
        root: "root",
        families: [],
        legacyLines: [],
        engine: {},
      }),
    );
    cache.entries.set(
      "https://example.test/app/content/openings/london/patterns",
      jsonResponse({
        format: "london-next-compact/1",
        schema: 2,
        patterns: [],
      }),
    );
    const storage = cacheStorage(cache);
    vi.stubGlobal("caches", storage);
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("tree") ? jsonResponse(fixture.tree) : jsonResponse(fixture.patterns),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      loadLondonContent("https://example.test/app/"),
    ).resolves.toMatchObject({ ok: true });
    expect(cache.deletes).toContain(
      "https://example.test/app/content/openings/london/tree",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.puts).toHaveLength(2);
  });

  it("requests the extensionless runtime assets without a .json probe", async () => {
    const fixture = minimalFixture();
    const cache = new MemoryCache();
    vi.stubGlobal("caches", cacheStorage(cache));
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/tree")) return jsonResponse(fixture.tree);
      if (url.endsWith("/patterns")) return jsonResponse(fixture.patterns);
      return jsonResponse({}, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadLondonContent("https://example.test/app/");
    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.every(([url]) => !url.endsWith(".json")),
    ).toBe(true);
    expect(cache.puts).toEqual([
      "https://example.test/app/content/openings/london/tree",
      "https://example.test/app/content/openings/london/patterns",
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
    expect(failing).toHaveBeenCalledTimes(2);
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
