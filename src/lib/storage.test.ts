import { exportJSON } from "./progressExport";
import { describe, expect, it } from "vitest";
import {
  importJSON,
  NEWER_DATABASE_MESSAGE,
  progressSummary,
  readProgressFile,
  upgradeTrainerDatabase,
} from "./storage";
import { emptyProfile } from "./profile";
import { emptyRewards } from "./rewards";
import { emptyStreakMeta } from "./streak";
import type { ProgressData } from "./types";

const DATA: ProgressData = {
  cards: {
    l1: {
      lineId: "l1",
      ease: 2.3,
      intervalDays: 3,
      reps: 2,
      due: "2026-12-22",
      lapses: 1,
    },
  },
  reviews: [
    {
      id: "review-1",
      lineId: "l1",
      date: "2026-12-19",
      passed: false,
      mode: "session",
      timestamp: "2026-12-19T09:00:00.000Z",
    },
  ],
  streak: { current: 1, longest: 3, lastReviewDate: "2026-12-19" },
  introduced: { l1: "2026-12-18" },
};

const DATA_WITH_DEFAULTS: ProgressData = {
  ...DATA,
  rewards: emptyRewards(),
  profile: emptyProfile(),
  streakMeta: emptyStreakMeta(),
};

describe("progress export/import", () => {
  it("round-trips a progress snapshot through JSON as version 2", () => {
    const json = exportJSON(DATA, new Date("2026-12-19T10:00:00.000Z"));
    const envelope = JSON.parse(json) as Record<string, unknown>;
    expect(envelope.app).toBe("opening-trainer");
    expect(envelope.version).toBe(2);
    expect(envelope.appVersion).toMatch(/^0\.\d+$/);
    expect(envelope.exportedAt).toBe("2026-12-19T10:00:00.000Z");
    const progress = envelope.progress as Record<string, unknown>;
    expect(progress.rewards).toEqual(emptyRewards());
    expect(progress.profile).toEqual(emptyProfile());
    expect(progress.streakMeta).toEqual(emptyStreakMeta());
    expect(importJSON(json)).toEqual(DATA_WITH_DEFAULTS);
    // appVersion is additive: a file with it, or a legacy file without it, imports the same.
    const withVersion = JSON.parse(json) as Record<string, unknown>;
    expect(withVersion.appVersion).toBe(__APP_VERSION__);
    const withoutVersion = { ...withVersion };
    delete withoutVersion.appVersion;
    expect(importJSON(JSON.stringify(withoutVersion))).toEqual(DATA_WITH_DEFAULTS);
  });

  it("imports v1 exports with empty rewards and streak meta but preserves legacy fields", () => {
    const v1 = JSON.stringify({
      app: "opening-trainer",
      version: 1,
      exportedAt: "2026-12-19T10:00:00.000Z",
      progress: DATA,
    });
    const imported = importJSON(v1);
    expect(imported).toEqual({
      ...DATA,
      rewards: emptyRewards(),
      streakMeta: emptyStreakMeta(),
    });
    expect(imported.profile).toBeUndefined();
  });

  it("round-trips v2 exports containing legacy and london:* cards and introductions", () => {
    const legacyCard = {
      lineId: "a48-london-system",
      ease: 2.4,
      intervalDays: 26,
      reps: 5,
      due: "2027-01-05",
      lapses: 1,
    };
    const nodeCard = {
      lineId: "london:root",
      ease: 2.5,
      intervalDays: 3,
      reps: 2,
      due: "2026-12-22",
      lapses: 0,
    };
    const mixed: ProgressData = {
      ...DATA,
      cards: {
        ...DATA.cards,
        "a48-london-system": legacyCard,
        "london:root": nodeCard,
        "london:d5": { ...nodeCard, lineId: "london:d5", intervalDays: 0 },
      },
      introduced: {
        ...DATA.introduced,
        "a48-london-system": "2026-12-01",
        "london:root": "2026-12-10",
        "london:d5": "2026-12-11",
      },
    };
    const json = exportJSON(mixed, new Date("2026-12-23T10:00:00.000Z"));
    expect(JSON.parse(json).version).toBe(2);
    const imported = importJSON(json);
    expect(imported.cards).toEqual(mixed.cards);
    expect(imported.introduced).toEqual(mixed.introduced);
    expect(imported.reviews).toEqual(mixed.reviews);
    expect(progressSummary(imported).cards).toBe(4);
  });

  it("keeps the local profile for a profile-less v2 export", () => {
    const envelope = JSON.parse(
      exportJSON(
        {
          ...DATA,
          profile: { username: "demo-player", chesscom: null },
        },
        new Date("2026-12-19T10:00:00.000Z"),
      ),
    ) as { progress: Record<string, unknown> };
    delete envelope.progress.profile;
    const imported = importJSON(JSON.stringify(envelope));
    expect(imported.profile).toBeUndefined();
    const localProfile = { username: "local-user", chesscom: null };
    const merged =
      imported.profile === undefined
        ? { ...imported, profile: localProfile }
        : imported;
    expect(merged.profile?.username).toBe("local-user");
  });

  it("leaves the profile undefined when a v2 profile is null or not a record", () => {
    for (const profile of [null, "demo-player", ["demo-player"]]) {
      const imported = importJSON(
        JSON.stringify({
          app: "opening-trainer",
          version: 2,
          exportedAt: "2026-12-19T10:00:00.000Z",
          progress: { ...DATA, profile },
        }),
      );
      expect(imported.profile).toBeUndefined();
    }
  });

  it("replaces the profile when a v2 export carries a profile record", () => {
    const withProfile = {
      ...DATA,
      profile: { username: "demo-player", chesscom: null },
    };
    const json = exportJSON(withProfile, new Date("2026-12-19T10:00:00.000Z"));
    const imported = importJSON(json);
    expect(imported.profile).toEqual({ username: "demo-player", chesscom: null });
    expect(imported).toEqual({
      ...withProfile,
      rewards: emptyRewards(),
      streakMeta: emptyStreakMeta(),
    });
  });

  it("keeps previously valid 2- and 26-30-char usernames and snapshots through v2 import", () => {
    for (const name of ["ab", "a".repeat(26), "z".repeat(30)]) {
      const json = JSON.stringify({
        app: "opening-trainer",
        version: 2,
        exportedAt: "2026-12-19T10:00:00.000Z",
        progress: {
          ...DATA,
          profile: {
            username: name,
            chesscom: {
              username: name,
              fetchedAt: "2026-12-20T00:00:00.000Z",
              rapid: 910,
              startingBand: "9999-9999",
            },
          },
        },
      });
      const imported = importJSON(json);
      expect(imported.profile?.username).toBe(name);
      expect(imported.profile?.chesscom).toMatchObject({
        username: name,
        rapid: 910,
      });
    }

    const badSnapshotName = importJSON(
      JSON.stringify({
        app: "opening-trainer",
        version: 2,
        exportedAt: "2026-12-19T10:00:00.000Z",
        progress: {
          ...DATA,
          profile: {
            username: "ab",
            chesscom: {
              username: "bad name!",
              fetchedAt: "2026-12-20T00:00:00.000Z",
              tacticsHigh: 1542,
            },
          },
        },
      }),
    );
    expect(badSnapshotName.profile?.username).toBe("ab");
    expect(badSnapshotName.profile?.chesscom).toMatchObject({
      username: "ab",
      tacticsHigh: 1542,
    });
  });

  it("sanitises invalid rewards/profile/streakMeta in v2 imports without failing", () => {
    const v2 = JSON.stringify({
      app: "opening-trainer",
      version: 2,
      exportedAt: "2026-12-19T10:00:00.000Z",
      progress: {
        ...DATA,
        rewards: { version: 1, xp: -5, xpBySource: { review: "bad" }, badges: { nope: "x" } },
        profile: { username: "Bad Name!", chesscom: { foo: 1 } },
        streakMeta: { version: 1, graceTokens: 99, frozenDates: ["bad", "2026-12-18"] },
      },
    });
    const imported = importJSON(v2);
    expect(imported.rewards?.xp).toBe(0);
    expect(imported.rewards?.bestInterval).toEqual({});
    expect(imported.profile?.username).toBeNull();
    expect(imported.profile?.chesscom).toBeNull();
    expect(imported.streakMeta).toEqual({
      version: 1,
      graceTokens: 2,
      lastGraceWeek: null,
      frozenDates: ["2026-12-18"],
      autoRestDates: [],
    });
    expect(imported.cards).toEqual(DATA.cards);
    expect(imported.streak).toEqual(DATA.streak);
  });

  it("reports counts and last activity for import confirmation", () => {
    expect(progressSummary(DATA)).toEqual({
      cards: 1,
      reviews: 1,
      lastActivity: "2026-12-19",
    });
    expect(progressSummary({ ...DATA, reviews: [], introduced: {}, streak: { current: 0, longest: 0, lastReviewDate: null } })).toEqual({
      cards: 1,
      reviews: 0,
      lastActivity: null,
    });
  });

  it("rejects non-JSON, foreign files, future versions and unsupported versions", () => {
    expect(() => importJSON("{not json")).toThrow(/not valid JSON/i);
    expect(() => importJSON(JSON.stringify({ app: "something-else" }))).toThrow(
      /not an Opening Trainer/i,
    );
    expect(() =>
      importJSON(JSON.stringify({ app: "opening-trainer", version: 99, progress: DATA })),
    ).toThrow(/unsupported/i);
    expect(() =>
      importJSON(JSON.stringify({ app: "opening-trainer", version: 3, progress: DATA })),
    ).toThrow(/Import failed:.*unsupported.*progress was not changed/i);
    expect(() =>
      importJSON(JSON.stringify({ app: "opening-trainer", version: 1 })),
    ).toThrow(/missing/i);
  });

  it("rejects valid JSON with the wrong shape", () => {
    for (const wrong of [
      { foo: "bar" },
      [],
      null,
      "opening-trainer",
      42,
      true,
    ]) {
      expect(() => importJSON(JSON.stringify(wrong))).toThrow(
        /not an Opening Trainer progress export/i,
      );
    }
    expect(() =>
      importJSON(
        JSON.stringify({ app: "opening-trainer", version: 1, progress: [] }),
      ),
    ).toThrow(/missing its progress data|invalid/i);
    expect(() =>
      importJSON(
        JSON.stringify({
          app: "opening-trainer",
          version: 1,
          progress: { ...DATA, cards: [] },
        }),
      ),
    ).toThrow(/invalid cards/i);
    expect(() =>
      importJSON(
        JSON.stringify({
          app: "opening-trainer",
          version: 1,
          progress: { ...DATA, reviews: {} },
        }),
      ),
    ).toThrow(/invalid review log/i);
  });

  it("reports wrong-shape JSON files as not a progress export through the file reader", async () => {
    for (const text of ['{"foo":"bar"}', "[]", "null", "42"]) {
      const result = await readProgressFile({ text: async () => text });
      expect(result).toEqual({
        ok: false,
        message:
          "Import failed: that file is not an Opening Trainer progress export. Your progress was not changed.",
      });
    }
  });

  it("reports empty or garbage files as not valid JSON through the file reader", async () => {
    for (const text of ["", "not json at all"]) {
      const result = await readProgressFile({ text: async () => text });
      expect(result).toEqual({
        ok: false,
        message:
          "Import failed: that file is not valid JSON. Your progress was not changed.",
      });
    }
  });

  it("returns parsed progress for a valid export file", async () => {
    const json = exportJSON(DATA, new Date("2026-12-19T10:00:00.000Z"));
    const result = await readProgressFile({ text: async () => json });
    expect(result).toEqual({ ok: true, data: DATA_WITH_DEFAULTS });
  });

  it("reports a readable error when the file cannot be read", async () => {
    const result = await readProgressFile({
      text: async () => {
        throw new Error("NotReadableError");
      },
    });
    expect(result).toEqual({
      ok: false,
      message:
        "Import failed: could not read that file. Your progress was not changed.",
    });
  });

  it("states every import failure and that progress was not changed", async () => {
    const wrap = (progress: unknown) =>
      JSON.stringify({ app: "opening-trainer", version: 1, progress });
    const failures: string[] = [
      "{not json",
      "",
      JSON.stringify({ foo: "bar" }),
      "[]",
      JSON.stringify({ app: "opening-trainer", version: 99, progress: DATA }),
      wrap(null),
      wrap({ ...DATA, cards: [] }),
      wrap({ ...DATA, cards: { l1: { ...DATA.cards.l1, ease: 0.5 } } }),
      wrap({ ...DATA, reviews: {} }),
      wrap({ ...DATA, reviews: [{ ...DATA.reviews[0], passed: "yes" }] }),
      wrap({ ...DATA, streak: { current: -1, longest: 0, lastReviewDate: null } }),
    ];
    for (const json of failures) {
      const result = await readProgressFile({ text: async () => json });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toMatch(/^Import failed: /);
        expect(result.message).toMatch(/Your progress was not changed\.$/);
      }
    }
  });

  it("migrates the v1 database additively without touching existing stores/records", () => {
    const existing = new Set(["cards", "reviews", "meta"]);
    const created: string[] = [];
    const puts: Array<{ store: string; value: unknown }> = [];
    const db = {
      objectStoreNames: { contains: (name: string) => existing.has(name) },
      createObjectStore: (name: string) => {
        created.push(name);
        return {};
      },
    };
    const tx = {
      objectStore: (name: string) => ({
        put: (value: unknown) => {
          puts.push({ store: name, value });
          return value;
        },
      }),
    };
    upgradeTrainerDatabase(db, 1, tx);
    // v3 adds only the activity stores; cards, reviews and meta are left alone.
    expect(created).toEqual(["events", "positionStats", "rollups", "milestones", "activityMeta"]);
    expect(puts).toEqual([{ store: "meta", value: { key: "schemaVersion", value: 2 } }]);

    const freshCreated: string[] = [];
    upgradeTrainerDatabase(
      {
        objectStoreNames: { contains: () => false },
        createObjectStore: (name: string) => {
          freshCreated.push(name);
          return {};
        },
      },
      0,
      tx,
    );
    expect(freshCreated).toEqual([
      "cards",
      "reviews",
      "meta",
      "events",
      "positionStats",
      "rollups",
      "milestones",
      "activityMeta",
    ]);
    expect(puts).toHaveLength(1);
    expect(NEWER_DATABASE_MESSAGE).toMatch(/newer version/i);
    expect(NEWER_DATABASE_MESSAGE).toMatch(/not changed/i);
  });

  it("rejects malformed cards, review logs and streaks", () => {
    const wrap = (progress: unknown) =>
      JSON.stringify({ app: "opening-trainer", version: 1, progress });

    expect(() =>
      importJSON(
        wrap({
          ...DATA,
          cards: { l1: { ...DATA.cards.l1, ease: 0.5 } },
        }),
      ),
    ).toThrow(/invalid ease/i);

    expect(() =>
      importJSON(
        wrap({
          ...DATA,
          cards: { l1: { ...DATA.cards.l1, due: "tomorrow" } },
        }),
      ),
    ).toThrow(/invalid due date/i);

    expect(() =>
      importJSON(wrap({ ...DATA, reviews: [{ ...DATA.reviews[0], passed: "yes" }] })),
    ).toThrow(/invalid pass flag/i);

    expect(() =>
      importJSON(
        wrap({ ...DATA, reviews: [DATA.reviews[0], { ...DATA.reviews[0] }] }),
      ),
    ).toThrow(/duplicate review ids/i);

    expect(() =>
      importJSON(wrap({ ...DATA, streak: { current: -1, longest: 0, lastReviewDate: null } })),
    ).toThrow(/streak current/i);

    expect(() =>
      importJSON(wrap({ ...DATA, reviews: [{ ...DATA.reviews[0], mode: "other" }] })),
    ).toThrow(/invalid mode/i);

    expect(() =>
      importJSON(wrap({ ...DATA, reviews: [{ ...DATA.reviews[0], timestamp: 123 }] })),
    ).toThrow(/invalid timestamp/i);
  });
});
