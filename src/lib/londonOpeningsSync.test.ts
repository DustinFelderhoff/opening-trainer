import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";
import { parseLondonContent, type LondonContentResult } from "./londonContent";
import { nextNewCardId, pruneRetiredLines, pruneStaleCards, syncOpenings } from "./londonOpeningsSync";
import { OPENING_SPECS, cardIdFor, type OpeningSpec } from "./openingSpec";
import { emptyProgress } from "./progress";
import { newCard } from "./srs";
import type { ProgressData } from "./types";

const TODAY = "2026-12-29";

function read(spec: OpeningSpec, name: string) {
  const url = new URL(`../../content/${spec.contentFolder}/${name}.json`, import.meta.url);
  return existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : null;
}

const loaded = new Map<string, LondonContentResult>(
  OPENING_SPECS.map((spec) => {
    const content = parseLondonContent(read(spec, "tree"), read(spec, "patterns"));
    return [spec.id, content ? { ok: true, content } : { ok: false, offline: false, message: "x" }] as const;
  }),
);
const load = async (spec: OpeningSpec) => loaded.get(spec.id)!;
const treeOf = (spec: OpeningSpec) => {
  const result = loaded.get(spec.id)!;
  if (!result.ok) throw new Error("tree missing");
  return result.content.tree;
};

function withCards(progress: ProgressData, ids: string[], due = "2099-01-01"): ProgressData {
  const cards = { ...progress.cards };
  const introduced = { ...progress.introduced };
  for (const id of ids) {
    cards[id] = { ...newCard(id, TODAY), due };
    introduced[id] = TODAY;
  }
  return { ...progress, cards, introduced };
}

describe("syncOpenings", () => {
  const [london, italian] = OPENING_SPECS;

  it("offers the first opening's first position to a new learner, in teaching order", async () => {
    const result = await syncOpenings(emptyProgress(), TODAY, { load, save: vi.fn() });
    expect(result.error).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.next).toBe(nextNewCardId(emptyProgress(), london, treeOf(london)));
    expect(result.next?.startsWith("london:")).toBe(true);
  });

  it("moves on to the next opening once the first has no new position left", async () => {
    const everyLondon = Object.keys(treeOf(london).nodes).map((id) => cardIdFor(london, id));
    const progress = withCards(emptyProgress(), everyLondon);
    const result = await syncOpenings(progress, TODAY, { load, save: vi.fn() });
    expect(result.next?.startsWith(`${italian.cardPrefix}:`)).toBe(true);
  });

  it("reports nothing new while positions are due", async () => {
    const id = cardIdFor(london, Object.keys(treeOf(london).nodes)[0]);
    const progress = withCards(emptyProgress(), [id], "2000-01-01");
    const result = await syncOpenings(progress, TODAY, { load, save: vi.fn() });
    expect(result.next).toBe("");
  });

  it("drops saved positions the tree no longer has and saves once", async () => {
    const real = cardIdFor(london, Object.keys(treeOf(london).nodes)[0]);
    const progress = withCards(emptyProgress(), [real, "london:gone-node", "caro-kann:gone-node"]);
    const save = vi.fn(async () => {});
    const result = await syncOpenings(progress, TODAY, { load, save });
    expect(result.changed).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(Object.keys(result.progress.cards)).toEqual([real]);
    expect(result.progress.introduced["london:gone-node"]).toBeUndefined();
  });

  it("drops cards of the retired line list", async () => {
    const lineId = repertoire.openings[0].id;
    const progress = withCards(emptyProgress(), [lineId]);
    expect(Object.keys(pruneRetiredLines(progress).cards)).toEqual([]);
    const result = await syncOpenings(progress, TODAY, { load, save: vi.fn() });
    expect(result.progress.cards[lineId]).toBeUndefined();
  });

  it("keeps everything and flags an error when saving fails", async () => {
    const progress = withCards(emptyProgress(), ["london:gone-node"]);
    const result = await syncOpenings(progress, TODAY, {
      load,
      save: async () => {
        throw new Error("disk");
      },
    });
    expect(result.error).toBe(true);
    expect(result.progress).toBe(progress);
  });

  it("skips an opening that cannot load (offline) without failing", async () => {
    const offline = async (spec: OpeningSpec): Promise<LondonContentResult> =>
      spec.id === "london" ? { ok: false, offline: true, message: "offline" } : load(spec);
    const result = await syncOpenings(emptyProgress(), TODAY, { load: offline, save: vi.fn() });
    expect(result.next?.startsWith("italian:")).toBe(true);
  });

  it("does not save over a newer snapshot", async () => {
    const progress = withCards(emptyProgress(), ["london:gone-node"]);
    const save = vi.fn();
    const result = await syncOpenings(progress, TODAY, {
      load,
      save,
      getCurrent: () => progress,
    });
    expect(save).toHaveBeenCalledTimes(1);
    const newer = { ...progress };
    let calls = 0;
    const raced = await syncOpenings(progress, TODAY, {
      load,
      save,
      getCurrent: () => (calls++ === 0 ? progress : newer),
    });
    expect(raced.changed).toBe(false);
    expect(result.changed).toBe(true);
  });

  it("prunes only the opening it is given", () => {
    const progress = withCards(emptyProgress(), ["london:gone", "italian:gone"]);
    const next = pruneStaleCards(progress, london, treeOf(london));
    expect(Object.keys(next.cards)).toEqual(["italian:gone"]);
  });
});
