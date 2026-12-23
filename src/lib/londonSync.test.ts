import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";
import { parseLondonContent, type LondonContent } from "./londonContent";
import { allDueAreLondonCards, syncLondon } from "./londonSync";
import {
  commitGrade,
  emptyProgress,
  legacyLondonLineIds,
} from "./progress";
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

afterEach(() => {
  delete repertoire.l;
});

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
    expect(result.progress.cards["london:d5~Bf4"]).toMatchObject({
      lineId: "london:d5~Bf4",
      intervalDays: 24,
    });
    expect(result.progress.cards["london:root"]).toBe(progress.cards["london:root"]);
    expect(result.info.due).toEqual(["root", "d5~Bf4"]);
    expect(result.info.nextNodeId).toBe("x-427e6f2c");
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

  it("does not load the tree for saves with no London progress", async () => {
    const load = vi.fn(async () => ({ ok: true as const, content }));
    const save = vi.fn(async () => {});
    const result = await syncLondon(emptyProgress(), TODAY, { load, save });
    expect(load).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(result.changed).toBe(false);
    expect(result.info).toMatchObject({ due: [], t: null, a: false, l: null });
  });

  it("derives legacy ids from the validated tree on first load", async () => {
    const progress = emptyProgress();
    progress.cards["a48-london-system"] = {
      ...newCard("a48-london-system", "2026-12-01"),
      intervalDays: 24,
      reps: 4,
      due: "2026-12-30",
    };
    const save = vi.fn(async () => {});
    await syncLondon(progress, TODAY, { load: ok, save });
    expect(repertoire.l).toEqual(
      content.tree.legacyLines.map((line) => line.lineId),
    );
    expect(legacyLondonLineIds(repertoire)).toEqual(repertoire.l);
  });

  it("re-plans from current progress when a grade lands during the tree load", async () => {
    const p0 = emptyProgress();
    const legacy = {
      ...newCard("a48-london-system", "2026-12-01"),
      intervalDays: 26,
      reps: 4,
      due: "2026-12-30",
    };
    p0.cards["a48-london-system"] = legacy;
    const graded = commitGrade(
      p0,
      "london:root",
      true,
      TODAY,
      "session",
      "2026-12-23T12:00:00.000Z",
      { white: ["london:root"], black: [] },
    ).progress;
    let current = p0;
    const saved: ProgressData[] = [];
    const result = await syncLondon(p0, TODAY, {
      load: async () => {
        current = graded;
        return { ok: true as const, content };
      },
      getCurrent: () => current,
      save: async (next) => {
        saved.push(next);
      },
    });
    expect(result.error).toBe(false);
    expect(result.base).toBe(graded);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toBe(result.progress);
    expect(saved[0].reviews).toContainEqual(
      expect.objectContaining({ lineId: "london:root", passed: true }),
    );
    expect(saved[0].cards["london:root"]).toBe(graded.cards["london:root"]);
    expect(saved[0].cards["a48-london-system"]).toBe(legacy);
    expect(saved[0].cards["london:nf6~Bf4"]).toMatchObject({
      lineId: "london:nf6~Bf4",
      intervalDays: 26,
    });
    expect(saved[0].rewards?.xp).toBe(graded.rewards?.xp);
  });

  it("aborts without writing if current changes immediately before save", async () => {
    const p0 = emptyProgress();
    p0.cards["a48-london-system"] = {
      ...newCard("a48-london-system", "2026-12-01"),
      intervalDays: 24,
    };
    const graded = commitGrade(
      p0,
      "london:root",
      true,
      TODAY,
      "session",
      "2026-12-23T12:00:00.000Z",
      { white: ["london:root"], black: [] },
    ).progress;
    let calls = 0;
    const save = vi.fn(async () => {});
    const result = await syncLondon(p0, TODAY, {
      load: ok,
      getCurrent: () => {
        calls += 1;
        return calls >= 4 ? graded : p0;
      },
      save,
    });
    expect(save).not.toHaveBeenCalled();
    expect(result.changed).toBe(false);
    expect(result.progress).toBe(p0);
  });

  it("compares prefixed due line ids against unprefixed London node ids explicitly", () => {
    expect(allDueAreLondonCards(["london:root"], ["root"])).toBe(true);
    expect(
      allDueAreLondonCards(
        ["london:root", "b10-caro-kann-defense"],
        ["root"],
      ),
    ).toBe(false);
    expect(allDueAreLondonCards(["root"], ["root"])).toBe(false);
    expect(allDueAreLondonCards(["london:root"], ["london:root"])).toBe(false);
    expect(allDueAreLondonCards([], [])).toBe(false);
  });

  it("reports t/a/l sentinels for London-only, all-London-due, mixed and nothing due", async () => {
    const nonLondon = repertoire.openings.filter(
      (opening) => opening.group !== "London System",
    );
    const base = () => {
      const progress = emptyProgress();
      for (const opening of nonLondon) {
        progress.cards[opening.id] = {
          ...newCard(opening.id, TODAY),
          due: "2099-01-01",
        };
      }
      return progress;
    };
    const farLondon = Object.keys(content.tree.nodes).find(
      (id) => id !== content.tree.root,
    )!;
    const withLondonEvidence = () => {
      const progress = base();
      progress.cards[`london:${farLondon}`] = {
        ...newCard(`london:${farLondon}`, TODAY),
        due: "2099-01-01",
      };
      return progress;
    };
    const save = vi.fn(async () => {});

    const londonNew = await syncLondon(withLondonEvidence(), TODAY, {
      load: ok,
      save,
    });
    expect(londonNew.info).toMatchObject({
      due: [],
      t: content.tree.root,
      a: false,
      l: content.tree.root,
    });

    const allLondonDue = withLondonEvidence();
    allLondonDue.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    const dueResult = await syncLondon(allLondonDue, TODAY, { load: ok, save });
    expect(dueResult.info.due).toEqual(["root"]);
    expect(dueResult.info).toMatchObject({ t: null, a: true, l: "" });

    const mixed = withLondonEvidence();
    mixed.cards[nonLondon[0].id].due = TODAY;
    mixed.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    const mixedResult = await syncLondon(mixed, TODAY, { load: ok, save });
    expect(mixedResult.info.due).toEqual(["root"]);
    expect(mixedResult.info).toMatchObject({ t: null, a: false, l: null });

    const nothing = base();
    for (const id of Object.keys(content.tree.nodes)) {
      nothing.cards[`london:${id}`] = {
        ...newCard(`london:${id}`, TODAY),
        due: "2099-01-01",
      };
    }
    const nothingResult = await syncLondon(nothing, TODAY, {
      load: ok,
      save,
    });
    expect(nothingResult.info).toMatchObject({
      due: [],
      t: null,
      a: false,
      l: null,
    });
    expect(save).not.toHaveBeenCalled();
  });

  it("clears a stale legacy id set when the loaded tree has no legacy lines", async () => {
    const progress = emptyProgress();
    progress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    repertoire.l = ["stale-id"];
    const treeWithoutLegacy = {
      ok: true as const,
      content: {
        ...content,
        tree: { ...content.tree, legacyLines: [] },
      },
    };
    const result = await syncLondon(progress, TODAY, {
      load: async () => treeWithoutLegacy,
      save: async () => {},
    });
    expect(repertoire.l).toEqual([]);
    expect(legacyLondonLineIds(repertoire)).toEqual([]);
    expect(result.info.a).toBe(true);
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
