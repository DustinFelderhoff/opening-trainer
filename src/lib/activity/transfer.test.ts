import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { exportJSON } from "../progressExport";
import { clearProgress, importedActivity, importJSON } from "../storage";
import { makeEvent, POSITION_ATTEMPT } from "./model";
import { syncMilestones } from "./milestones";
import { countEvents, loadAllStats, loadDayRollups, recordEvents } from "./store";
import { exportActivity, importActivity } from "./transfer";
import type { ProgressData } from "../types";

const empty: ProgressData = {
  cards: {},
  reviews: [],
  streak: { current: 0, longest: 0, lastReviewDate: null },
  introduced: {},
};

const event = (day: string, outcome: "pass" | "miss") =>
  makeEvent(POSITION_ATTEMPT, "pirc:x-1", { outcome, mode: "session", ...(outcome === "miss" ? { wrong: "a3" } : {}) }, day)!;

describe("activity export and import", () => {
  beforeEach(async () => {
    await clearProgress();
  });

  it("round-trips through an export file and a reset", async () => {
    await recordEvents([event("2026-12-29", "miss"), event("2026-12-29", "pass")], "2026-12-29");
    await syncMilestones(
      { "pirc:x-1": { lineId: "pirc:x-1", ease: 2.5, intervalDays: 30, reps: 5, due: "2027-01-30", lapses: 0 } },
      "2026-12-29",
    );
    const json = exportJSON(empty, new Date("2026-12-29T10:00:00Z"), await exportActivity());
    expect(JSON.parse(json).version).toBe(2);

    await clearProgress();
    expect(await countEvents()).toBe(0);

    const imported = importJSON(json);
    await importActivity(importedActivity.get(imported));
    expect(await countEvents()).toBe(2);
    expect((await loadAllStats())[0]).toMatchObject({ key: "pirc:x-1", attempts: 2, misses: 1 });
    expect((await loadDayRollups())[0]).toMatchObject({ day: "2026-12-29", attempts: 2 });
    const second = await syncMilestones({}, "2027-01-02");
    expect(second.map((m) => m.id)).toContain("first-solid");
  });

  it("an older file without activity imports cleanly and leaves activity untouched", async () => {
    await recordEvents([event("2026-12-29", "pass")], "2026-12-29");
    const imported = importJSON(exportJSON(empty));
    expect(importedActivity.get(imported)).toBeUndefined();
    await importActivity(importedActivity.get(imported));
    expect(await countEvents()).toBe(1);
  });

  it("skips malformed rows instead of failing, and keeps events of unknown kinds", async () => {
    await importActivity({
      positionStats: [{ key: 5 }, null, "x"],
      rollups: [{ nope: true }],
      milestones: [{ id: "first-position", day: "not-a-day" }],
      events: [
        { id: "2026-12-29-x-0001", day: "2026-12-29", kind: "future.kind", v: 9, subject: null, data: {} },
        { id: "2026-12-29-x-0002", day: "2026-12-29", kind: POSITION_ATTEMPT, v: 1, subject: "a", data: { outcome: "win" } },
      ],
    });
    expect(await countEvents()).toBe(1);
    expect(await loadAllStats()).toEqual([]);
  });
});
