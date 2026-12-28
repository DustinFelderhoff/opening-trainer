import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";

// The shipped app retires the old line list; these tests cover the line-based path builder.
beforeAll(() => {
  repertoire.l = repertoire.openings.filter((o) => o.group === "London System").map((o) => o.id);
});
import { openingFamilies } from "../components/openingsGroups";
import {
  clearExplanationsCacheForTests,
  emptyExplanations,
  explainEnabled,
  loadExplanations,
  mainLines,
  readExplanations,
  readMainLines,
  reasonForMove,
  whyForMove,
  type ExplanationsContent,
} from "./lessonContent";
import { buildFocusPaths } from "./focusFlow";
import { explainMove } from "./moveExplain";
import type { OpeningLine, Repertoire } from "./types";

function line(
  id: string,
  color: "white" | "black",
  extra: Partial<OpeningLine> = {},
): OpeningLine {
  return {
    id,
    name: `Line ${id}`,
    eco: "D00",
    color,
    moves: ["d4"],
    ...extra,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearExplanationsCacheForTests();
});

describe("readMainLines", () => {
  it("returns an empty content shape for invalid input and filters bad openings", () => {
    expect(readMainLines(undefined)).toEqual({ openings: [] });
    expect(readMainLines(null)).toEqual({ openings: [] });
    expect(readMainLines("nope")).toEqual({ openings: [] });
    expect(readMainLines([])).toEqual({ openings: [] });
    const parsed = readMainLines({
      openings: [
        { id: "ok", name: "Ok", color: "white", mainLineId: "a1", lineIds: ["a1"] },
        { id: "", name: "No id", color: "white", mainLineId: "a1", lineIds: [] },
        { id: "badcolor", name: "Bad", color: "green", mainLineId: "a1", lineIds: [] },
        { id: "ok", name: "Duplicate", color: "black", mainLineId: "a2", lineIds: [] },
      ],
    });
    expect(parsed.openings).toEqual([
      { id: "ok", name: "Ok", color: "white", mainLineId: "a1", lineIds: ["a1"] },
    ]);
  });

  it("filters unknown line ids and appends unlisted repertoire lines to colour fallbacks", () => {
    const rep: Repertoire = {
      source: "test",
      generated: "2026-12-22T00:00:00.000Z",
      openings: [
        line("a1", "white"),
        line("a2", "white"),
        line("a3", "black"),
        line("a4", "white"),
      ],
    };
    const parsed = readMainLines(
      {
        openings: [
          {
            id: "fam",
            name: "Family",
            color: "white",
            mainLineId: "a1",
            lineIds: ["a1", "ghost", "a2"],
          },
          {
            id: "missing",
            name: "Missing",
            color: "black",
            mainLineId: "nope",
            lineIds: ["nope"],
          },
        ],
      },
      rep,
    );
    expect(parsed.openings).toEqual([
      { id: "fam", name: "Family", color: "white", mainLineId: "a1", lineIds: ["a1", "a2"] },
      {
        id: "other-white",
        name: "Other White openings",
        color: "white",
        mainLineId: "a4",
        lineIds: ["a4"],
      },
      {
        id: "other-black",
        name: "Other Black openings",
        color: "black",
        mainLineId: "a3",
        lineIds: ["a3"],
      },
    ]);
  });

  it("accepts the curriculum lines shape and enriches families from repertoire group", () => {
    const rep: Repertoire = {
      source: "test",
      generated: "2026-12-22T00:00:00.000Z",
      openings: [
        line("a1", "white", { group: "Alpha" }),
        line("a2", "white", { group: "Alpha" }),
        line("b1", "black", { group: "Beta" }),
      ],
    };
    const parsed = readMainLines(
      {
        schema: 1,
        lines: [
          { lineId: "a2", opening: "Alpha", color: "white", moves: ["d4"] },
          { lineId: "b1", opening: "Beta", color: "black", moves: ["e4"] },
        ],
      },
      rep,
    );
    expect(parsed.openings).toEqual([
      { id: "alpha", name: "Alpha", color: "white", mainLineId: "a2", lineIds: ["a2", "a1"] },
      { id: "beta", name: "Beta", color: "black", mainLineId: "b1", lineIds: ["b1"] },
    ]);
  });

  it("derives a missing opening name from the main line's repertoire group", () => {
    const rep: Repertoire = {
      source: "test",
      generated: "2026-12-22T00:00:00.000Z",
      openings: [line("a1", "white", { group: "Alpha" })],
    };
    expect(
      readMainLines(
        { openings: [{ id: "alpha", color: "white", mainLineId: "a1" }] },
        rep,
      ),
    ).toEqual({
      openings: [
        {
          id: "alpha",
          name: "Alpha",
          color: "white",
          mainLineId: "a1",
          lineIds: ["a1"],
        },
      ],
    });
  });

  it("accepts the compact index form with integrity checks and matches the documented shape", () => {
    const rep: Repertoire = {
      source: "test",
      generated: "2026-12-22T00:00:00.000Z",
      openings: [
        line("a1", "white", { group: "Alpha" }),
        line("a2", "white", { group: "Alpha" }),
        line("b1", "black", { group: "Beta" }),
      ],
    };
    const documented = {
      openings: [
        {
          id: "alpha",
          name: "Alpha",
          color: "white",
          mainLineId: "a2",
          lineIds: ["a2", "a1"],
        },
        {
          id: "beta",
          name: "Beta",
          color: "black",
          mainLineId: "b1",
          lineIds: ["b1"],
        },
      ],
    };
    const parsed = readMainLines(documented, rep);
    expect(readMainLines({ schema: 1, openings: [1, 2] }, rep)).toEqual(parsed);
    const fallbackIds = ["other-white", "other-black"];
    expect(
      readMainLines({ openings: [3] }, rep).openings.map((item) => item.id),
    ).toEqual(fallbackIds);
    expect(
      readMainLines({ openings: [-1] }, rep).openings.map((item) => item.id),
    ).toEqual(fallbackIds);
    expect(
      readMainLines({ openings: [1.5] }, rep).openings.map((item) => item.id),
    ).toEqual(fallbackIds);
    expect(
      readMainLines({ openings: [1, 1] }, rep).openings.map((item) => item.id),
    ).toEqual(fallbackIds);
    expect(readMainLines({ openings: [1] }, null)).toEqual({ openings: [] });
    expect(
      readMainLines({ openings: [{}] }, rep).openings.map((item) => item.id),
    ).toEqual(fallbackIds);
    expect(
      readMainLines({ openings: ["1"] }, rep).openings.map((item) => item.id),
    ).toEqual(fallbackIds);
    expect(
      readMainLines("garbage", rep).openings.map((item) => item.id),
    ).toEqual(fallbackIds);
  });

  it("still builds repertoire fallback families when the payload parses to zero entries", () => {
    const rep: Repertoire = {
      source: "test",
      generated: "2026-12-22T00:00:00.000Z",
      openings: [line("w1", "white"), line("b1", "black")],
    };
    for (const raw of [
      { openings: [] },
      {},
      { lines: [] },
      undefined,
    ]) {
      const parsed = readMainLines(raw, rep);
      expect(parsed.openings.map((item) => item.id)).toEqual([
        "other-white",
        "other-black",
      ]);
      expect(parsed.openings[0].lineIds).toEqual(["w1"]);
      expect(parsed.openings[1].lineIds).toEqual(["b1"]);
    }
    expect(readMainLines({ openings: [] }, null)).toEqual({ openings: [] });
  });

  it("hydrates the shipped main-lines to the same families from documented and compact shapes", () => {
    const raw = JSON.parse(
      readFileSync(new URL("../../content/lessons/main-lines.json", import.meta.url), "utf8"),
    ) as {
      lines: Array<{ opening: string; color: "white" | "black"; lineId: string }>;
    };
    const order = repertoire.openings.map((item) => item.id);
    const seen = new Set<string>();
    const documented: Array<Record<string, unknown>> = [];
    const indices: number[] = [];
    for (const item of raw.lines) {
      const id = item.opening.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (seen.has(id)) continue;
      seen.add(id);
      documented.push({
        id,
        name: item.opening,
        color: item.color,
        mainLineId: item.lineId,
        lineIds: [],
      });
      indices.push(order.indexOf(item.lineId));
    }
    const fromDocumented = readMainLines({ openings: documented }, repertoire);
    const fromCompact = readMainLines({ schema: 1, openings: indices }, repertoire);
    expect(fromDocumented).toEqual(mainLines);
    expect(fromCompact).toEqual(mainLines);
    const families = openingFamilies(repertoire.openings, mainLines);
    expect(families[0].mainLineId).toBe("d02-queen-s-pawn-game-london-system-4");
    expect(families[0].lines[0].id).toBe(families[0].mainLineId);
    const caroMain = mainLines.openings.find(
      (opening) => opening.name === "Caro-Kann Defense",
    )!.mainLineId;
    const focus = buildFocusPaths({
      repertoire,
      band: "1000-1199",
      coachPack: null,
      mainLines,
    });
    expect(focus[0].available).toBe(false);
    expect(focus[1].units[0].mainLine).toBe(true);
    expect(focus[1].units[0].nodes[0]).toMatchObject({
      kind: "learn",
      lineId: caroMain,
    });
  });

  it("exposes the bundled 7-opening main-lines content covering all 172 lines", () => {
    expect(mainLines.openings.map((opening) => opening.name)).toEqual([
      "London System",
      "Italian Game",
      "Queen's Gambit",
      "Caro-Kann Defense",
      "French Defense",
      "Sicilian Defense",
      "Scandinavian Defense",
    ]);
    const ids = mainLines.openings.flatMap((opening) => opening.lineIds);
    expect(new Set(ids).size).toBe(172);
    expect(new Set(ids)).toEqual(new Set(repertoire.openings.map((item) => item.id)));
    expect(mainLines.openings[0].mainLineId).toBe(
      "d02-queen-s-pawn-game-london-system-4",
    );
    expect(mainLines.openings[0].lineIds).toHaveLength(22);
    expect(mainLines.openings[3].lineIds).toHaveLength(110);
  });
});

describe("explainEnabled", () => {
  it("defaults Explain moves on for first walkthrough and respects stored choice afterwards", () => {
    expect(explainEnabled(false, undefined)).toBe(true);
    expect(explainEnabled(false, false)).toBe(true);
    expect(explainEnabled(false, true)).toBe(true);
    expect(explainEnabled(true, undefined)).toBe(false);
    expect(explainEnabled(true, false)).toBe(false);
    expect(explainEnabled(true, true)).toBe(true);
  });
});

describe("explanations and whyForMove", () => {
  it("normalises documented lines/why and curriculum explanations/reasons", () => {
    expect(readExplanations(undefined)).toEqual({ lines: {} });
    expect(
      readExplanations({
        lines: {
          demo: { moves: ["d4", "d5"], why: ["Centre.", ""] },
        },
      }),
    ).toEqual({
      lines: { demo: { moves: ["d4", "d5"], why: ["Centre.", ""] } },
    });
    expect(
      readExplanations({
        explanations: {
          demo: { moves: ["d4", "d5"], reasons: ["Centre.", "Mirror."] },
        },
      }),
    ).toEqual({
      lines: { demo: { moves: ["d4", "d5"], why: ["Centre.", "Mirror."] } },
    });
  });

  it("looks up authored why text only when the moves prefix matches", () => {
    const content = {
      lines: {
        demo: {
          moves: ["d4", "d5", "Bf4"],
          why: ["why 0", "why 1", "why 2"],
        },
      },
    };
    expect(whyForMove(content, "demo", ["d4", "d5", "Bf4"], 0)).toBe("why 0");
    expect(whyForMove(content, "demo", ["d4", "d5", "Bf4"], 2)).toBe("why 2");
    // Guide extends past the record: plies inside still match.
    expect(
      whyForMove(content, "demo", ["d4", "d5", "Bf4", "Nf6", "e3"], 2),
    ).toBe("why 2");
    expect(
      whyForMove(content, "demo", ["d4", "d5", "Bf4", "Nf6"], 4),
    ).toBeNull();
    // Prefix mismatch at or before the ply returns null.
    expect(whyForMove(content, "demo", ["d4", "c5", "Bf4"], 2)).toBeNull();
    expect(whyForMove(content, "demo", ["d4", "c5"], 0)).toBe("why 0");
    expect(whyForMove(content, "missing", ["d4"], 0)).toBeNull();
    expect(whyForMove(content, "demo", ["d4"], 1)).toBeNull();
  });

  it("returns null for empty/missing authored text and falls back to explainMove", () => {
    const content = {
      lines: {
        demo: {
          moves: ["d4", "d5"],
          why: ["", "Mirror."],
        },
      },
    };
    expect(whyForMove(content, "demo", ["d4", "d5"], 0)).toBeNull();
    expect(whyForMove(content, "demo", ["d4", "d5"], 1)).toBe("Mirror.");
    const guide = ["d4", "d5"];
    expect(reasonForMove(content, "demo", guide, 0)).toBe(explainMove(guide, 0));
    expect(reasonForMove(content, "demo", guide, 1)).toBe("Mirror.");
  });

  it("defaults explain on for first walkthrough and prefers authored why over geometry", () => {
    expect(explainEnabled(false, undefined)).toBe(true);
    const content = readExplanations({
      lines: { demo: { moves: ["d4", "d5"], why: ["Authored centre.", ""] } },
    });
    const guide = ["d4", "d5"];
    expect(reasonForMove(content, "demo", guide, 0)).toBe("Authored centre.");
    expect(reasonForMove(content, "demo", guide, 1)).toBe(explainMove(guide, 1));
  });

  it("never throws on malformed explanation records", () => {
    const bad = {
      lines: {
        noMoves: { why: ["x"] },
        noWhy: { moves: ["d4"] },
        wrongType: { moves: "d4", why: [1] },
      },
    } as unknown as ExplanationsContent;
    expect(whyForMove(bad, "noMoves", ["d4"], 0)).toBeNull();
    expect(whyForMove(bad, "noWhy", ["d4"], 0)).toBeNull();
    expect(whyForMove(bad, "wrongType", ["d4"], 0)).toBeNull();
    expect(reasonForMove(bad, "wrongType", ["d4"], 0)).toBe(
      explainMove(["d4"], 0),
    );
  });

  it("loads explanations once, falls back to empty on failure and caches the promise", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lines: {
          demo: { moves: ["d4"], why: ["Takes the centre."] },
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const first = loadExplanations("https://example.test/app/");
    const second = loadExplanations("https://example.test/app/");
    expect(second).toBe(first);
    await expect(first).resolves.toEqual({
      lines: { demo: { moves: ["d4"], why: ["Takes the centre."] } },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(
      "content/lessons/explanations.json",
    );

    clearExplanationsCacheForTests();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(loadExplanations()).resolves.toEqual(emptyExplanations());
  });

  it("fetches the canonical relative URL when no base is supplied", async () => {
    clearExplanationsCacheForTests();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lines: { demo: { moves: ["d4"], why: ["Centre."] } },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadExplanations()).resolves.toEqual({
      lines: { demo: { moves: ["d4"], why: ["Centre."] } },
    });
    expect(fetchMock.mock.calls[0][0]).toBe("content/lessons/explanations.json");
  });

  it("clears the memo on failure so a later call can retry", async () => {
    const failing = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", failing);
    await expect(loadExplanations("https://example.test/")).resolves.toEqual(
      emptyExplanations(),
    );
    expect(failing).toHaveBeenCalledTimes(1);
    const succeeding = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lines: { demo: { moves: ["d4"], why: ["Centre."] } },
      }),
    });
    vi.stubGlobal("fetch", succeeding);
    await expect(loadExplanations("https://example.test/")).resolves.toEqual({
      lines: { demo: { moves: ["d4"], why: ["Centre."] } },
    });
    expect(succeeding).toHaveBeenCalledTimes(1);
  });

  it("validates unnormalised and aliased payloads from a host rewrite and never throws", async () => {
    const aliased = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        explanations: {
          demo: { moves: ["d4"], reasons: ["Centre."] },
        },
      }),
    });
    vi.stubGlobal("fetch", aliased);
    await expect(loadExplanations("https://example.test/")).resolves.toEqual({
      lines: { demo: { moves: ["d4"], why: ["Centre."] } },
    });
    clearExplanationsCacheForTests();
    const malformed = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lines: {
          noMoves: { why: ["x"] },
          noWhy: { moves: ["d4"] },
          wrong: { moves: ["d4"], why: [1, null] },
        },
      }),
    });
    vi.stubGlobal("fetch", malformed);
    const result = await loadExplanations("https://example.test/");
    expect(result).toEqual({
      lines: { wrong: { moves: ["d4"], why: ["", ""] } },
    });
    expect(() => whyForMove(result, "wrong", ["d4"], 0)).not.toThrow();
  });

  it("resolves empty content without throwing for entirely invalid payloads", async () => {
    const invalid = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ lines: { broken: { moves: "nope" } } }),
    });
    vi.stubGlobal("fetch", invalid);
    await expect(loadExplanations("https://example.test/")).resolves.toEqual(
      emptyExplanations(),
    );
  });

  it("falls back to the extensionless runtime asset when the canonical URL fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          lines: { demo: { moves: ["d4"], why: ["Centre."] } },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadExplanations("https://example.test/")).resolves.toEqual({
      lines: { demo: { moves: ["d4"], why: ["Centre."] } },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toMatch(
      /content\/lessons\/explanations$/,
    );
  });
});
