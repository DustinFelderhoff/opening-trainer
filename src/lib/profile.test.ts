import { describe, expect, it } from "vitest";
import {
  emptyProfile,
  mergeImportedUsername,
  normalizeChesscomUsername,
  readProfile,
} from "./profile";

describe("profile sanitising and saved username", () => {
  it("normalizes usernames and rejects invalid values", () => {
    expect(normalizeChesscomUsername("  TestPlayer ")).toBe("testplayer");
    expect(normalizeChesscomUsername("ab")).toBeNull();
    expect(normalizeChesscomUsername("abc")).toBe("abc");
    expect(normalizeChesscomUsername("a".repeat(25))).toBe("a".repeat(25));
    expect(normalizeChesscomUsername("a".repeat(26))).toBeNull();
    expect(normalizeChesscomUsername("Test_Player-1")).toBe("test_player-1");
    expect(normalizeChesscomUsername("bad name!")).toBeNull();
    expect(normalizeChesscomUsername(undefined)).toBeNull();
  });

  it("returns empty defaults for missing or garbage profile", () => {
    expect(emptyProfile()).toEqual({ username: null, chesscom: null });
    expect(readProfile(undefined)).toEqual(emptyProfile());
    expect(readProfile([])).toEqual(emptyProfile());
    expect(readProfile({ username: "TestPlayer", chesscom: null })).toEqual({
      username: "testplayer",
      chesscom: null,
    });
  });

  it("sanitises the Chess.com snapshot and recomputes its starting band", () => {
    const profile = readProfile({
      username: "TestPlayer",
      chesscom: {
        username: "TestPlayer",
        fetchedAt: "2026-12-20T00:00:00.000Z",
        rapid: 910,
        blitz: 407,
        bullet: 339,
        daily: 1099,
        tacticsHigh: 1542,
        tacticsLow: 1237,
        startingBand: "1600-1800",
        ruleVersion: 99,
        extra: "dropped",
      },
    });
    expect(profile).toEqual({
      username: "testplayer",
      chesscom: {
        username: "testplayer",
        fetchedAt: "2026-12-20T00:00:00.000Z",
        rapid: 910,
        blitz: 407,
        bullet: 339,
        daily: 1099,
        tacticsHigh: 1542,
        tacticsLow: 1237,
        startingBand: "1000-1199",
        ruleVersion: 1,
      },
    });
  });

  it("drops an invalid snapshot but preserves a valid username", () => {
    expect(
      readProfile({ username: "testplayer", chesscom: { username: "bad name!" } }),
    ).toEqual({ username: "testplayer", chesscom: null });
    expect(
      readProfile({
        chesscom: {
          username: "testplayer",
          fetchedAt: "2026-12-20T00:00:00.000Z",
          rapid: "bad",
          blitz: null,
          bullet: null,
          daily: null,
          tacticsHigh: null,
          tacticsLow: null,
        },
      }),
    ).toEqual({ username: null, chesscom: null });
  });
});

describe("mergeImportedUsername", () => {
  it("adopts a valid pack username when none is saved", () => {
    expect(
      mergeImportedUsername(emptyProfile(), { username: "TestPlayer" }),
    ).toEqual({ username: "testplayer", chesscom: null });
    expect(mergeImportedUsername(null, { username: "testplayer" }).username).toBe(
      "testplayer",
    );
  });

  it("never overwrites an existing username or adopts an invalid one", () => {
    const existing = { username: "testplayer", chesscom: null };
    expect(mergeImportedUsername(existing, { username: "testplayer" })).toBe(
      existing,
    );
    expect(mergeImportedUsername(emptyProfile(), { username: "bad name!" })).toEqual(
      emptyProfile(),
    );
  });
});
