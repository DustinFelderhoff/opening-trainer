import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearProgress, loadProgress, REVIEW_KEEP_DAYS, REVIEW_KEEP_MAX, saveProgress, trimReviews } from "./storage";
import { addDays, newCard } from "./srs";
import type { ProgressData, ReviewEntry } from "./types";

const TODAY = "2026-12-29";

const review = (n: number, date: string): ReviewEntry => ({
  id: `r-${n}`,
  lineId: "london:x-1",
  date,
  passed: true,
  mode: "session",
  timestamp: `${date}T10:00:${String(n % 60).padStart(2, "0")}.${String(n).padStart(4, "0")}Z`,
});

function data(overrides: Partial<ProgressData> = {}): ProgressData {
  return {
    cards: { "london:x-1": newCard("london:x-1", TODAY), "london:x-2": newCard("london:x-2", TODAY) },
    reviews: [],
    streak: { current: 0, longest: 0, lastReviewDate: null },
    introduced: {},
    ...overrides,
  };
}

describe("saveProgress writes only the differences", () => {
  beforeEach(async () => {
    await clearProgress();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("round-trips cards and reviews", async () => {
    await saveProgress(data({ reviews: [review(1, TODAY), review(2, TODAY)] }));
    const loaded = await loadProgress();
    expect(Object.keys(loaded.cards).sort()).toEqual(["london:x-1", "london:x-2"]);
    expect(loaded.reviews.map((r) => r.id)).toEqual(["r-1", "r-2"]);
  });

  it("does not rewrite unchanged cards or reviews", async () => {
    const first = data({ reviews: [review(1, TODAY)] });
    await saveProgress(first);
    const puts: Array<{ store: string }> = [];
    const original = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args) {
      puts.push({ store: this.name });
      return original.apply(this, args as never);
    });
    const next = data({
      cards: { ...first.cards, "london:x-2": { ...first.cards["london:x-2"], reps: 1, intervalDays: 1 } },
      reviews: [...first.reviews, review(2, TODAY)],
    });
    await saveProgress(next);
    const count = (store: string) => puts.filter((put) => put.store === store).length;
    expect(count("cards")).toBe(1);
    expect(count("reviews")).toBe(1);
    expect((await loadProgress()).cards["london:x-2"].reps).toBe(1);
  });

  it("deletes cards that are gone from the data", async () => {
    await saveProgress(data());
    await saveProgress(data({ cards: { "london:x-1": newCard("london:x-1", TODAY) } }));
    expect(Object.keys((await loadProgress()).cards)).toEqual(["london:x-1"]);
  });

  it("keeps the review log to recent days and a maximum count", async () => {
    const old = review(1, addDays(TODAY, -(REVIEW_KEEP_DAYS + 1)));
    const edge = review(2, addDays(TODAY, -REVIEW_KEEP_DAYS));
    expect(trimReviews([old, edge, review(3, TODAY)], TODAY).map((r) => r.id)).toEqual(["r-2", "r-3"]);
    const many = Array.from({ length: REVIEW_KEEP_MAX + 25 }, (_, n) => review(n, TODAY));
    const kept = trimReviews(many, TODAY);
    expect(kept).toHaveLength(REVIEW_KEEP_MAX);
    expect(kept[kept.length - 1].id).toBe(`r-${REVIEW_KEEP_MAX + 24}`);
  });

  it("drops stored reviews that fell out of the window on the next save", async () => {
    const stale = review(1, "2020-01-01");
    // Written straight in, as an old install would have it.
    await saveProgress(data({ reviews: [review(2, new Date().toISOString().slice(0, 10))] }));
    const { getActivityDb } = await import("./storage");
    await (await getActivityDb()).put("reviews" as never, stale as never);
    expect((await loadProgress()).reviews.map((r) => r.id)).toContain("r-1");
    await saveProgress(await loadProgress());
    expect((await loadProgress()).reviews.map((r) => r.id)).toEqual(["r-2"]);
  });
});
