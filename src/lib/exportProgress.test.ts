import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { emptyProgress } from "./progress";
import { exportJSON, exportProgressJSON } from "./progressExport";
import {
  clearProgress,
  importJSON,
  loadProgress,
  saveProgress,
} from "./storage";
import type { ProgressData } from "./types";

const TODAY = "2026-12-30";

function withCards(): ProgressData {
  return {
    ...emptyProgress(),
    cards: {
      "london:root": {
        lineId: "london:root",
        ease: 2.5,
        intervalDays: 20,
        reps: 4,
        due: "2026-11-15",
        lapses: 0,
      },
    },
    introduced: { "london:root": TODAY },
  };
}

function cardsOf(json: string): Record<string, unknown> {
  return (JSON.parse(json) as { progress: { cards: Record<string, unknown> } }).progress.cards;
}

describe("exporting persisted progress", () => {
  beforeEach(async () => {
    await clearProgress();
  });

  it("exports the cards in storage even when the in-memory snapshot is still empty", async () => {
    await saveProgress(withCards());
    // The initial in-memory state must never be used as the source of an export.
    expect(cardsOf(exportJSON(emptyProgress()))).toEqual({});

    const json = await exportProgressJSON(new Date(`${TODAY}T10:00:00.000Z`));
    expect(cardsOf(json)).toEqual(withCards().cards);
    expect((await loadProgress()).cards).toEqual(withCards().cards);
  });

  it("awaits an in-flight save so an export right after reload is complete", async () => {
    const pending = saveProgress(withCards());
    const json = await exportProgressJSON();
    await pending;
    expect(cardsOf(json)).toEqual(withCards().cards);
  });

  it("round-trips an import followed by an export right after reload", async () => {
    const source = await exportProgressJSON();
    expect(cardsOf(source)).toEqual({});
    await saveProgress(importJSON(exportJSON(withCards())));
    const json = await exportProgressJSON();
    expect(cardsOf(json)).toEqual(withCards().cards);
    expect(cardsOf(await exportProgressJSON())).toEqual(withCards().cards);
  });
});
