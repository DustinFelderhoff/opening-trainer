import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseLondonContent, type LondonContent } from "./londonContent";
import { syncLondon } from "./londonSync";
import { emptyProgress } from "./progress";
import { newCard } from "./srs";
import type { ProgressData } from "./types";

const content = parseLondonContent(
  JSON.parse(
    readFileSync(
      new URL("../../content/london/tree.json", import.meta.url),
      "utf8",
    ),
  ),
  JSON.parse(
    readFileSync(
      new URL("../../content/london/patterns.json", import.meta.url),
      "utf8",
    ),
  ),
) as LondonContent;
const TODAY = "2026-12-23";

function ok() {
  return Promise.resolve({ ok: true as const, content });
}

describe("syncLondon", () => {
  it("migrates once, saves atomically and reports Today due/next info", async () => {
    const progress = emptyProgress();
    progress.cards["d00-queen-s-pawn-game-accelerated-london-system"] = {
      ...newCard("d00-queen-s-pawn-game-accelerated-london-system", "2026-12-01"),
      intervalDays: 24,
      reps: 4,
      due: TODAY,
    };
    progress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: "2026-12-22",
    };
    const saved: ProgressData[] = [];
    const save = vi.fn(async (next: ProgressData) => {
      saved.push(next);
    });
    const result = await syncLondon(progress, TODAY, { load: ok, save });
    expect(result.changed).toBe(true);
    expect(result.error).toBe(false);
    expect(result.offline).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    expect(saved[0]).toBe(result.progress);
    expect(result.progress.cards["london:d5"]).toMatchObject({
      lineId: "london:d5",
      intervalDays: 20,
    });
    expect(result.progress.cards["london:root"]).toBe(progress.cards["london:root"]);
    expect(result.info.due).toEqual(["root", "d5"]);
    expect(result.info.nextNodeId).toBe("d5-e6");
    // Legacy source records untouched.
    expect(result.progress.cards["d00-queen-s-pawn-game-accelerated-london-system"]).toBe(
      progress.cards["d00-queen-s-pawn-game-accelerated-london-system"],
    );
  });

  it("performs no write when the plan is empty and is idempotent", async () => {
    const progress = emptyProgress();
    progress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    const save = vi.fn(async () => {});
    const first = await syncLondon(progress, TODAY, { load: ok, save });
    expect(first.changed).toBe(false);
    expect(first.progress).toBe(progress);
    expect(first.info.due).toEqual(["root"]);
    expect(save).not.toHaveBeenCalled();

    const migrated = emptyProgress();
    migrated.cards["a48-london-system"] = {
      ...newCard("a48-london-system", "2026-12-01"),
      intervalDays: 26,
      reps: 4,
      due: "2026-12-30",
    };
    const save1 = vi.fn(async () => {});
    const once = await syncLondon(migrated, TODAY, { load: ok, save: save1 });
    expect(once.changed).toBe(true);
    expect(save1).toHaveBeenCalledTimes(1);
    const save2 = vi.fn(async () => {});
    const twice = await syncLondon(once.progress, TODAY, { load: ok, save: save2 });
    expect(twice.changed).toBe(false);
    expect(twice.progress).toBe(once.progress);
    expect(save2).not.toHaveBeenCalled();
  });

  it("leaves progress intact and flags error when the save fails", async () => {
    const progress = emptyProgress();
    const legacy = {
      ...newCard("a48-london-system", "2026-12-01"),
      intervalDays: 26,
    };
    progress.cards["a48-london-system"] = legacy;
    const save = vi.fn(async () => {
      throw new Error("quota");
    });
    const result = await syncLondon(progress, TODAY, { load: ok, save });
    expect(result.error).toBe(true);
    expect(result.changed).toBe(false);
    expect(result.progress).toBe(progress);
    expect(result.progress.cards["london:nf6-g6"]).toBeUndefined();
    expect(result.progress.cards["a48-london-system"]).toBe(legacy);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.info.nextNodeId).toBe("root");
  });

  it("does not write when the tree is unavailable or invalid", async () => {
    const progress = emptyProgress();
    progress.cards["a48-london-system"] = newCard("a48-london-system", "2026-12-01");
    progress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    const save = vi.fn(async () => {});
    const offline = await syncLondon(progress, TODAY, {
      load: async () => ({
        ok: false as const,
        offline: true,
        message: "offline",
      }),
      save,
    });
    expect(offline.offline).toBe(true);
    expect(offline.progress).toBe(progress);
    expect(offline.changed).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(offline.info.due).toEqual(["root"]);

    const invalidContent = {
      ok: true as const,
      content: { tree: { nodes: null, legacyLines: null }, patterns: {} },
    } as unknown as { ok: true; content: LondonContent };
    const invalid = await syncLondon(progress, TODAY, {
      load: async () => invalidContent,
      save,
    });
    expect(invalid.changed).toBe(false);
    expect(invalid.progress).toBe(progress);
    expect(save).not.toHaveBeenCalled();
    expect(invalid.info.nextNodeId).toBeNull();
  });
});
