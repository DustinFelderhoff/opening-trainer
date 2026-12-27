import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchLatestGames, fetchNewGames, GAMES_PER_COLOR, resolvePerColorQuota } from "./coach/fetch";

const ARCHIVES_URL = "https://api.chess.com/pub/player/tester/games/archives";

interface FakeGameOptions {
  id: string;
  color: "white" | "black";
  endTime: number;
  rules?: string;
  pgn?: string;
}

function fakeGame({ id, color, endTime, rules = "chess", pgn = "1. e4 e5 1/2-1/2" }: FakeGameOptions) {
  const tester = { username: "Tester", rating: 900, result: color === "white" ? "win" : "resigned" };
  const other = { username: "Rival", rating: 910, result: color === "white" ? "resigned" : "win" };
  return {
    uuid: id,
    url: `https://www.chess.com/game/live/${id}`,
    end_time: endTime,
    time_class: "rapid",
    time_control: "600",
    rated: true,
    rules,
    pgn,
    white: color === "white" ? tester : other,
    black: color === "white" ? other : tester,
  };
}

function mockChesscom(archives: Record<string, unknown[]>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === ARCHIVES_URL) {
      return {
        status: 200,
        ok: true,
        json: async () => ({
          archives: Object.keys(archives).map(
            (month) => `https://api.chess.com/pub/player/tester/games/${month}`,
          ),
        }),
      } as unknown as Response;
    }
    const match = /\/games\/(\d{4})\/(\d{2})$/.exec(url);
    const body = match ? archives[`${match[1]}/${match[2]}`] ?? [] : [];
    return { status: 200, ok: true, json: async () => ({ games: body }) } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("quota-based Chess.com game fetch", () => {
  it("defaults to 50 White and 50 Black games", () => {
    expect(GAMES_PER_COLOR).toBe(50);
  });

  it("resolves per-colour quota from gamesPerColor or legacy total requestedGames", () => {
    expect(resolvePerColorQuota({})).toBe(50);
    expect(resolvePerColorQuota({ gamesPerColor: 50 })).toBe(50);
    expect(resolvePerColorQuota({ requestedGames: 20 })).toBe(10);
    expect(resolvePerColorQuota({ requestedGames: 100 })).toBe(50);
    expect(resolvePerColorQuota({ requestedGames: 1 })).toBe(1);
    expect(resolvePerColorQuota({ gamesPerColor: 50, requestedGames: 20 })).toBe(50);
  });

  it("walks archives newest-first and stops once both colour quotas are met", async () => {
    const decBase = Date.UTC(2026, 11, 1) / 1000;
    const novBase = Date.UTC(2026, 10, 1) / 1000;
    const octBase = Date.UTC(2026, 9, 1) / 1000;
    const decGames: FakeGameOptions[] = [];
    for (let i = 0; i < 30; i += 1) {
      decGames.push({ id: `dec-white-${i}`, color: "white", endTime: decBase + i * 60 });
    }
    for (let i = 0; i < 25; i += 1) {
      decGames.push({ id: `dec-black-${i}`, color: "black", endTime: decBase + 10000 + i * 60 });
    }
    const novGames: FakeGameOptions[] = [];
    for (let i = 0; i < 40; i += 1) {
      novGames.push({ id: `nov-white-${i}`, color: "white", endTime: novBase + i * 60 });
    }
    for (let i = 0; i < 40; i += 1) {
      novGames.push({ id: `nov-black-${i}`, color: "black", endTime: novBase + 10000 + i * 60 });
    }
    const archives = {
      // Deliberately unsorted; the fetch must sort newest month first.
      "2026/10": [fakeGame({ id: "oct-white-0", color: "white", endTime: octBase })],
      "2026/12": decGames.map(fakeGame),
      "2026/11": novGames.map(fakeGame),
    };
    const { calls } = mockChesscom(archives);
    const events: Array<{ month: string; found: number; requested: number; white: number; black: number }> = [];

    const result = await fetchLatestGames({
      username: "tester",
      onArchiveDone: (
        month: string,
        found: number,
        requested: number,
        counts?: { white: number; black: number },
      ) => {
        events.push({
          month,
          found,
          requested,
          white: counts?.white ?? 0,
          black: counts?.black ?? 0,
        });
      },
    });

    expect(result.months).toEqual(["2026-12", "2026-11"]);
    expect(result.fetchedArchives).toEqual(["2026-12", "2026-11"]);
    expect(result.games).toHaveLength(100);
    expect(result.whiteGames).toBe(50);
    expect(result.blackGames).toBe(50);
    expect(result.perColorQuota).toBe(50);
    expect(result.totalStandardFound).toBe(135);

    const whites = result.games.filter((g) => g.userColor === "white").map((g) => g.uuid);
    const blacks = result.games.filter((g) => g.userColor === "black").map((g) => g.uuid);
    expect(whites).toHaveLength(50);
    expect(blacks).toHaveLength(50);
    // All 30 December White games plus the 20 newest November White games.
    for (let i = 0; i < 30; i += 1) expect(whites).toContain(`dec-white-${i}`);
    for (let i = 20; i < 40; i += 1) expect(whites).toContain(`nov-white-${i}`);
    for (let i = 0; i < 20; i += 1) expect(whites).not.toContain(`nov-white-${i}`);
    // All 25 December Black games plus the 25 newest November Black games.
    for (let i = 0; i < 25; i += 1) expect(blacks).toContain(`dec-black-${i}`);
    for (let i = 15; i < 40; i += 1) expect(blacks).toContain(`nov-black-${i}`);
    for (let i = 0; i < 15; i += 1) expect(blacks).not.toContain(`nov-black-${i}`);

    // Newest first overall.
    const epochs = result.games.map((g) => g.endTimeEpoch ?? 0);
    expect([...epochs].sort((a, b) => b - a)).toEqual(epochs);

    // The older October archive was never requested.
    expect(calls.some((call) => call.url.endsWith("/2026/10"))).toBe(false);
    expect(calls).toHaveLength(3); // archives list + Dec + Nov
    for (const call of calls) {
      expect(call.init?.method).toBe("GET");
      expect(call.init?.credentials).toBe("omit");
      expect(call.init?.headers).toBeUndefined();
    }
    expect(events).toEqual([
      { month: "2026-12", found: 55, requested: 100, white: 30, black: 25 },
      { month: "2026-11", found: 100, requested: 100, white: 50, black: 50 },
    ]);
  });

  it("returns both colours found when archives end before the quotas are met", async () => {
    const base = Date.UTC(2026, 11, 1) / 1000;
    const archives = {
      "2026/12": [
        fakeGame({ id: "w1", color: "white", endTime: base + 1 }),
        fakeGame({ id: "b1", color: "black", endTime: base + 2 }),
        fakeGame({ id: "w2", color: "white", endTime: base + 3 }),
        fakeGame({ id: "b2", color: "black", endTime: base + 4 }),
        fakeGame({ id: "w3", color: "white", endTime: base + 5 }),
        // Ignored variants.
        fakeGame({ id: "chess960", color: "white", endTime: base + 6, rules: "chess960" }),
        fakeGame({ id: "empty-pgn", color: "white", endTime: base + 7, pgn: "" }),
      ],
    };
    mockChesscom(archives);
    const result = await fetchLatestGames({ username: "tester" });
    expect(result.games.map((g) => g.uuid).sort()).toEqual(["b1", "b2", "w1", "w2", "w3"]);
    expect(result.whiteGames).toBe(3);
    expect(result.blackGames).toBe(2);
  });

  it("honours a custom per-colour quota across month boundaries", async () => {
    const decBase = Date.UTC(2026, 11, 1) / 1000;
    const novBase = Date.UTC(2026, 10, 1) / 1000;
    const archives = {
      "2026/12": [
        fakeGame({ id: "d-w1", color: "white", endTime: decBase + 1 }),
        fakeGame({ id: "d-w2", color: "white", endTime: decBase + 2 }),
        fakeGame({ id: "d-b1", color: "black", endTime: decBase + 3 }),
      ],
      "2026/11": [
        fakeGame({ id: "n-w1", color: "white", endTime: novBase + 1 }),
        fakeGame({ id: "n-b1", color: "black", endTime: novBase + 2 }),
        fakeGame({ id: "n-b2", color: "black", endTime: novBase + 3 }),
      ],
    };
    mockChesscom(archives);
    const result = await fetchLatestGames({ username: "tester", games: 2 });
    expect(result.months).toEqual(["2026-12", "2026-11"]);
    expect(result.whiteGames).toBe(2);
    expect(result.blackGames).toBe(2);
    expect(result.games.map((g) => g.uuid).sort()).toEqual(["d-b1", "d-w1", "d-w2", "n-b2"]);
  });

  it("rejects with AbortError when cancelled", async () => {
    mockChesscom({ "2026/12": [] });
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchLatestGames({ username: "tester", signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("fetchNewGames (next unseen games, 50 per press, 100 kept)", () => {
  const base = Date.UTC(2026, 11, 1) / 1000;
  const mk = (n: number, i: number) =>
    fakeGame({ id: `g${n}`, color: n % 2 ? "white" : "black", endTime: base + i * 60 });

  it("takes the newest 50 on a first run, even with 60 available", async () => {
    mockChesscom({ "2026/12": Array.from({ length: 60 }, (_, i) => mk(i, i)) });
    const out = await fetchNewGames({ username: "tester" });
    expect(out.games).toHaveLength(50);
    expect(out.games[0].uuid).toBe("g59");
    expect(out.games[49].uuid).toBe("g10");
  });

  it("returns fewer when fewer exist (an account with 30 games gets 30)", async () => {
    mockChesscom({ "2026/12": Array.from({ length: 30 }, (_, i) => mk(i, i)) });
    const out = await fetchNewGames({ username: "tester" });
    expect(out.games).toHaveLength(30);
  });

  it("skips stored games, takes new ones first, then older ones while there is room", async () => {
    // 3 stored games g10..g12 in the middle; g13..g15 are new; g0..g9 are older.
    mockChesscom({ "2026/12": Array.from({ length: 16 }, (_, i) => mk(i, i)) });
    const have = new Set(["g10", "g11", "g12"]);
    const out = await fetchNewGames({
      username: "tester",
      have,
      storedCount: 3,
      oldestEpoch: base + 10 * 60,
      batch: 50,
    });
    const ids = out.games.map((g: { uuid: string }) => g.uuid);
    expect(ids.slice(0, 3)).toEqual(["g15", "g14", "g13"]);
    expect(ids).not.toContain("g11");
    expect(ids).toHaveLength(13);
  });

  it("when 100 are stored only games newer than the oldest are taken, and older months are not fetched", async () => {
    const nov = Date.UTC(2026, 10, 1) / 1000;
    const { calls } = mockChesscom({
      "2026/12": [mk(1000, 5), mk(1001, 6)],
      "2026/11": Array.from({ length: 5 }, (_, i) =>
        fakeGame({ id: `old${i}`, color: "white", endTime: nov + i * 60 }),
      ),
    });
    const out = await fetchNewGames({
      username: "tester",
      have: new Set(["stored-newest"]),
      storedCount: 100,
      oldestEpoch: base + 2 * 60,
    });
    expect(out.games.map((g: { uuid: string }) => g.uuid)).toEqual(["g1001", "g1000"]);
    expect(calls.some((c) => c.url.endsWith("/games/2026/11"))).toBe(false);
  });

  it("returns nothing when every game is already stored", async () => {
    mockChesscom({ "2026/12": [mk(1, 1), mk(2, 2)] });
    const out = await fetchNewGames({
      username: "tester",
      have: new Set(["g1", "g2"]),
      storedCount: 2,
      oldestEpoch: base + 60,
    });
    expect(out.games).toEqual([]);
  });
});