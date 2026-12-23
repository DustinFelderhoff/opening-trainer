import { describe, expect, it } from "vitest";
import {
  emptyProfile,
  mergeImportedUsername,
  normalizeChesscomUsername,
  normalizeStoredChesscomUsername,
  readProfile,
} from "./profile";

describe("profile sanitising and saved username", () => {
  it("strictly validates new usernames (3-25) and rejects invalid values", () => {
    expect(normalizeChesscomUsername("  TestPlayer ")).toBe("testplayer");
    expect(normalizeChesscomUsername("ab")).toBeNull();
    expect(normalizeChesscomUsername("abc")).toBe("abc");
    expect(normalizeChesscomUsername("a".repeat(25))).toBe("a".repeat(25));
    expect(normalizeChesscomUsername("a".repeat(26))).toBeNull();
    expect(normalizeChesscomUsername("Test_Player-1")).toBe("test_player-1");
    expect(normalizeChesscomUsername("bad name!")).toBeNull();
    expect(normalizeChesscomUsername(undefined)).toBeNull();
  });

  it("keeps the lenient 2-30 read/import rule for previously stored names", () => {
    const len2 = "ab";
    const len30 = "b".repeat(30);
    expect(normalizeStoredChesscomUsername(" AB ")).toBe(len2);
    expect(normalizeStoredChesscomUsername("a".repeat(26))).toBe("a".repeat(26));
    expect(normalizeStoredChesscomUsername(len30)).toBe(len30);
    expect(normalizeStoredChesscomUsername("a")).toBeNull();
    expect(normalizeStoredChesscomUsername("a".repeat(31))).toBeNull();
    expect(normalizeStoredChesscomUsername("bad name!")).toBeNull();
    expect(normalizeStoredChesscomUsername(undefined)).toBeNull();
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

  it("preserves previously valid 2- or 26-30-char usernames on read/import", () => {
    for (const username of ["ab", "a".repeat(26), "z".repeat(30)]) {
      expect(readProfile({ username, chesscom: null })).toEqual({
        username,
        chesscom: null,
      });
    }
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

  it("keeps a saved snapshot with previously valid 2-30-char username", () => {
    for (const snapshotName of ["ab", "a".repeat(26), "z".repeat(30)]) {
      const outer = "outer";
      const profile = readProfile({
        username: outer,
        chesscom: {
          username: snapshotName,
          fetchedAt: "2026-12-20T00:00:00.000Z",
          rapid: 910,
        },
      });
      expect(profile.username).toBe(outer);
      expect(profile.chesscom?.username).toBe(snapshotName);
      expect(profile.chesscom?.rapid).toBe(910);
    }
  });

  it("never drops the whole snapshot for an invalid snapshot username", () => {
    const withOuter = readProfile({
      username: "ab",
      chesscom: {
        username: "bad name!",
        fetchedAt: "2026-12-20T00:00:00.000Z",
        rapid: 910,
      },
    });
    expect(withOuter.username).toBe("ab");
    expect(withOuter.chesscom).toMatchObject({
      username: "ab",
      rapid: 910,
      fetchedAt: "2026-12-20T00:00:00.000Z",
    });

    const withoutOuter = readProfile({
      username: "bad name!",
      chesscom: {
        username: "bad name!",
        fetchedAt: "2026-12-20T00:00:00.000Z",
        tacticsHigh: 1542,
      },
    });
    expect(withoutOuter.username).toBeNull();
    expect(withoutOuter.chesscom).toMatchObject({
      username: "",
      tacticsHigh: 1542,
    });
  });

  it("drops an invalid snapshot shape but preserves a valid username", () => {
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
    // Imported packs keep the previous lenient name rule.
    expect(mergeImportedUsername(emptyProfile(), { username: "ab" }).username).toBe(
      "ab",
    );
    expect(
      mergeImportedUsername(emptyProfile(), { username: "a".repeat(30) }).username,
    ).toBe("a".repeat(30));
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
