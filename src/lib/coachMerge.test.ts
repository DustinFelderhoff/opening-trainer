import { describe, expect, it, vi } from "vitest";

vi.mock("./storage", () => {
  const store = new Map<string, unknown>();
  return {
    getMetaValue: async (key: string) => store.get(key),
    setMetaValue: async (key: string, value: unknown) => {
      store.set(key, value);
    },
  };
});

import {
  MAX_STORED_PUZZLES_PER_LIST,
  mergeAnalyses,
  mergeById,
  oldestEpoch,
  retiredGameUrls,
} from "./coachMerge";
import { loadStoredAnalyses, packText, saveStoredAnalyses, unpackText } from "./coachAnalyses";

const game = (n: number) => ({
  id: `g${n}`,
  url: `https://example.test/game/${n}`,
  date: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
});

describe("mergeAnalyses", () => {
  it("unions by id, newest first, and keeps at most the cap", () => {
    const stored = Array.from({ length: 90 }, (_, i) => game(i));
    const added = Array.from({ length: 50 }, (_, i) => game(100 + i));
    const merged = mergeAnalyses(stored, added, 100);
    expect(merged).toHaveLength(100);
    expect(merged[0].id).toBe("g149");
    // the 40 oldest stored games dropped out
    expect(merged.some((g) => g.id === "g0")).toBe(false);
    expect(merged.some((g) => g.id === "g89")).toBe(true);
  });

  it("a re-analysed game replaces the stored copy instead of duplicating it", () => {
    const stored = [game(1), game(2)];
    const again = { ...game(2), extra: true };
    const merged = mergeAnalyses(stored, [again], 100);
    expect(merged).toHaveLength(2);
    expect(merged.find((g) => g.id === "g2")).toHaveProperty("extra", true);
  });

  it("finds the oldest game, or null when empty", () => {
    expect(oldestEpoch([])).toBeNull();
    const list = [game(5), game(3), game(9)];
    expect(oldestEpoch(list)).toBe(Date.parse(game(3).date) / 1000);
  });
});

describe("mergeById and retired games", () => {
  const puzzle = (id: string, date: string, gameUrl: string) => ({ id, source: { gameDate: date, gameUrl } });

  it("keeps stored puzzles untouched when the same id is rebuilt", () => {
    const stored = [{ ...puzzle("a", "2026-01-02T00:00:00Z", "u1"), note: "stored" }];
    const added = [puzzle("a", "2026-01-02T00:00:00Z", "u1"), puzzle("b", "2026-01-03T00:00:00Z", "u2")];
    const merged = mergeById(stored, added, (p) => p.source.gameDate, 150);
    expect(merged.map((p) => p.id)).toEqual(["b", "a"]);
    expect(merged.find((p) => p.id === "a")).toHaveProperty("note", "stored");
  });

  it("caps each list and drops the oldest puzzles first", () => {
    const many = Array.from({ length: MAX_STORED_PUZZLES_PER_LIST + 20 }, (_, i) =>
      puzzle(`p${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), `u${i}`),
    );
    const merged = mergeById([], many, (p) => p.source.gameDate, MAX_STORED_PUZZLES_PER_LIST);
    expect(merged).toHaveLength(MAX_STORED_PUZZLES_PER_LIST);
    expect(merged.some((p) => p.id === "p0")).toBe(false);
    expect(merged[0].id).toBe(`p${MAX_STORED_PUZZLES_PER_LIST + 19}`);
  });

  it("lists the games that kept puzzles/cards point at but the pack no longer holds", () => {
    const kept = new Set(["u-new"]);
    const urls = retiredGameUrls(
      kept,
      [puzzle("a", "", "u-new"), puzzle("b", "", "u-old")],
      [puzzle("c", "", "u-older")],
      [{ sources: [{ gameUrl: "u-old" }, { gameUrl: "u-new" }] }],
    );
    expect(urls).toEqual(["u-old", "u-older"]);
  });
});

describe("compressed per-game analyses", () => {
  it("round-trips text through gzip and is smaller for repetitive data", async () => {
    const text = JSON.stringify(Array.from({ length: 400 }, (_, i) => ({ ply: i, san: "Nf3", cp: 12, cls: "ok" })));
    const packed = await packText(text);
    expect(packed.gz).toBe(true);
    expect(packed.data.length).toBeLessThan(text.length / 4);
    expect(await unpackText(packed.gz, packed.data)).toBe(text);
  });

  it("saves and loads analyses, and reads an empty list when nothing is stored", async () => {
    expect(await loadStoredAnalyses()).toEqual([]);
    const analyses = [game(1), game(2)];
    await saveStoredAnalyses(analyses);
    expect(await loadStoredAnalyses()).toEqual(analyses);
  });
});
