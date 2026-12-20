import { describe, expect, it } from "vitest";
import { exportJSON, importJSON, readProgressFile } from "./storage";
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

describe("progress export/import", () => {
  it("round-trips a progress snapshot through JSON", () => {
    const json = exportJSON(DATA, new Date("2026-12-19T10:00:00.000Z"));
    const envelope = JSON.parse(json) as Record<string, unknown>;
    expect(envelope.app).toBe("opening-trainer");
    expect(envelope.version).toBe(1);
    expect(envelope.exportedAt).toBe("2026-12-19T10:00:00.000Z");
    expect(importJSON(json)).toEqual(DATA);
  });

  it("rejects non-JSON, foreign files and unsupported versions", () => {
    expect(() => importJSON("{not json")).toThrow(/not valid JSON/i);
    expect(() => importJSON(JSON.stringify({ app: "something-else" }))).toThrow(
      /not an Opening Trainer/i,
    );
    expect(() =>
      importJSON(JSON.stringify({ app: "opening-trainer", version: 99, progress: DATA })),
    ).toThrow(/unsupported/i);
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
    expect(result).toEqual({ ok: true, data: DATA });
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
