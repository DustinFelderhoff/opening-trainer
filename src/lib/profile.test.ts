import { describe, expect, it } from "vitest";
import {
  emptyProfile,
  mergeImportedUsername,
  normalizeChesscomUsername,
  readProfile,
} from "./profile";

describe("profile sanitising and saved username", () => {
  it("normalizes usernames and rejects invalid values", () => {
    expect(normalizeChesscomUsername("  Stinger005 ")).toBe("stinger005");
    expect(normalizeChesscomUsername("a")).toBeNull();
    expect(normalizeChesscomUsername("bad name!")).toBeNull();
    expect(normalizeChesscomUsername("x".repeat(31))).toBeNull();
    expect(normalizeChesscomUsername(undefined)).toBeNull();
  });

  it("returns empty defaults for missing or garbage profile", () => {
    expect(emptyProfile()).toEqual({ username: null, chesscom: null });
    expect(readProfile(undefined)).toEqual(emptyProfile());
    expect(readProfile([])).toEqual(emptyProfile());
    expect(readProfile({ username: "Stinger005", chesscom: null })).toEqual({
      username: "stinger005",
      chesscom: null,
    });
  });

  it("sanitises the Chess.com snapshot and recomputes its starting band", () => {
    const profile = readProfile({
      username: "Stinger005",
      chesscom: {
        username: "Stinger005",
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
      username: "stinger005",
      chesscom: {
        username: "stinger005",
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
      readProfile({ username: "stinger005", chesscom: { username: "bad name!" } }),
    ).toEqual({ username: "stinger005", chesscom: null });
    expect(
      readProfile({
        chesscom: {
          username: "stinger005",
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
      mergeImportedUsername(emptyProfile(), { username: "Demo-Player" }),
    ).toEqual({ username: "demo-player", chesscom: null });
    expect(mergeImportedUsername(null, { username: "demo-player" }).username).toBe(
      "demo-player",
    );
  });

  it("never overwrites an existing username or adopts an invalid one", () => {
    const existing = { username: "stinger005", chesscom: null };
    expect(mergeImportedUsername(existing, { username: "demo-player" })).toBe(
      existing,
    );
    expect(mergeImportedUsername(emptyProfile(), { username: "bad name!" })).toEqual(
      emptyProfile(),
    );
  });
});
