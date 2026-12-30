import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  parseLondonContent,
  type LondonContent,
} from "./londonContent";
import { newCard } from "./srs";
import { emptyProgress } from "./progress";
import {
  commitLondonNodeGrade,
  introduceLondonNode,
  isLondonCardId,
  isLondonNodeMastered,
  londonCardId,
  londonDueCardIds,
  londonDueNodeIds,
  londonFamilyMastery,
  londonNextNodeId,
  londonNodeIdFromCard,
  londonNodePassed,
  londonNodeStatus,
  londonPatternMastery,
  londonTreeMastery,
} from "./londonSrs";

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
const TOMORROW = "2026-12-24";

describe("London SRS helpers", () => {
  it("uses london:<nodeId> card ids and guards non-London ids", () => {
    expect(londonCardId("root")).toBe("london:root");
    expect(londonCardId("d5-nf6")).toBe("london:d5-nf6");
    expect(isLondonCardId("london:d5~Bf4")).toBe(true);
    expect(isLondonCardId("d5~Bf4")).toBe(false);
    expect(londonNodeIdFromCard("london:d5~Bf4")).toBe("d5~Bf4");
    expect(londonNodeIdFromCard("d5~Bf4")).toBeNull();
  });

  it("passes only first-try clean completions", () => {
    expect(londonNodePassed({ hinted: false, missed: false })).toBe(true);
    expect(londonNodePassed({ hinted: true, missed: false })).toBe(false);
    expect(londonNodePassed({ hinted: false, missed: true })).toBe(false);
    expect(londonNodePassed({ hinted: true, missed: true })).toBe(false);
  });

  it("introduces a node like markLineLearned with no review or streak change", () => {
    const progress = emptyProgress();
    const next = introduceLondonNode(progress, "d5~Bf4", TODAY);
    expect(next.cards["london:d5~Bf4"]).toEqual(newCard("london:d5~Bf4", TODAY));
    expect(next.introduced["london:d5~Bf4"]).toBe(TODAY);
    expect(next.reviews).toHaveLength(0);
    expect(next.streak).toEqual(progress.streak);
    expect(next.rewards).toEqual(progress.rewards);
    expect(londonNodeStatus(next, "d5~Bf4")).toBe("learning");
    expect(introduceLondonNode(next, "d5~Bf4", TODAY)).toBe(next);
  });

  it("grades scheduled first-try clean pass with existing commitGrade XP/streak rules", () => {
    const introduced = introduceLondonNode(emptyProgress(), "d5~Bf4", TODAY);
    const result = commitLondonNodeGrade(
      introduced,
      "d5~Bf4",
      true,
      true,
      TODAY,
      "2026-12-23T12:00:00.000Z",
      { white: ["d5~Bf4"], black: [] },
    );
    expect(result.review).toMatchObject({
      lineId: "london:d5~Bf4",
      date: TODAY,
      passed: true,
      mode: "session",
    });
    expect(result.card).toMatchObject({
      lineId: "london:d5~Bf4",
      intervalDays: 1,
      reps: 1,
      due: TOMORROW,
      lapses: 0,
    });
    const rewards = result.progress.rewards!;
    expect(rewards.bestInterval["london:d5~Bf4"]).toBe(1);
    expect(rewards.positionDay["london:d5~Bf4"]).toBe(TODAY);
    expect(result.xpGained).toBeGreaterThan(0);
    expect(result.progress.introduced["london:d5~Bf4"]).toBe(TODAY);
  });

  it("fails a hinted/missed node once, resets the card and gives no XP", () => {
    const introduced = introduceLondonNode(emptyProgress(), "d5~Bf4", TODAY);
    const result = commitLondonNodeGrade(
      introduced,
      "d5~Bf4",
      false,
      true,
      TODAY,
      "2026-12-23T12:00:00.000Z",
    );
    expect(result.review).toMatchObject({
      lineId: "london:d5~Bf4",
      passed: false,
      mode: "session",
    });
    expect(result.card).toMatchObject({
      lineId: "london:d5~Bf4",
      intervalDays: 0,
      reps: 0,
      lapses: 1,
      due: TODAY,
    });
    expect(result.xpGained).toBe(0);
    expect(result.progress.rewards?.bestInterval["london:d5~Bf4"]).toBeUndefined();
    expect(
      result.progress.rewards?.granted[`mastery:london:d5~Bf4`],
    ).toBeUndefined();
  });

  it("practice passes update the card with no XP, streak or rewards", () => {
    const introduced = introduceLondonNode(emptyProgress(), "d5~Bf4", TODAY);
    const result = commitLondonNodeGrade(
      introduced,
      "d5~Bf4",
      true,
      false,
      TODAY,
      "2026-12-23T12:00:00.000Z",
    );
    expect(result.review.mode).toBe("practice");
    expect(result.xpGained).toBe(0);
    expect(result.progress.rewards).toBe(introduced.rewards);
    expect(result.progress.streak).toEqual(introduced.streak);
    expect(result.card.intervalDays).toBe(1);
  });

  it("solo Openings pass on a due node is practice: no XP, no streak day, no rewards", () => {
    const base = introduceLondonNode(emptyProgress(), "d5~Bf4", TODAY);
    base.streak = { current: 2, longest: 4, lastReviewDate: "2026-12-22" };
    const result = commitLondonNodeGrade(
      base,
      "d5~Bf4",
      true,
      false,
      TODAY,
      "2026-12-23T12:00:00.000Z",
    );
    expect(result.review).toMatchObject({
      lineId: "london:d5~Bf4",
      date: TODAY,
      passed: true,
      mode: "practice",
    });
    expect(result.xpGained).toBe(0);
    expect(result.progress.rewards).toBe(base.rewards);
    expect(
      result.progress.rewards?.granted[`review:london:d5~Bf4:${TODAY}`],
    ).toBeUndefined();
    expect(result.progress.rewards?.bestInterval["london:d5~Bf4"]).toBeUndefined();
    expect(result.bestInterval).toBeNull();
    expect(result.progress.streak).toEqual(base.streak);
    expect(result.progress.streakMeta).toEqual(base.streakMeta);
    expect(result.card.intervalDays).toBe(1);
  });

  it("failed or hinted solo practice lapses the card without keeping a streak day", () => {
    const base = introduceLondonNode(emptyProgress(), "d5~Bf4", TODAY);
    base.streak = { current: 2, longest: 4, lastReviewDate: "2026-12-22" };
    const result = commitLondonNodeGrade(
      base,
      "d5~Bf4",
      false,
      false,
      TODAY,
      "2026-12-23T12:00:00.000Z",
    );
    expect(result.review).toMatchObject({
      lineId: "london:d5~Bf4",
      date: TODAY,
      passed: false,
      mode: "practice",
    });
    expect(result.card).toMatchObject({
      lineId: "london:d5~Bf4",
      intervalDays: 0,
      reps: 0,
      lapses: 1,
      due: TODAY,
    });
    expect(result.xpGained).toBe(0);
    expect(result.progress.rewards).toBe(base.rewards);
    expect(result.progress.streak).toEqual(base.streak);
    expect(result.progress.streakMeta).toEqual(base.streakMeta);
  });

  it("queue pass on a due node is a session and earns XP once", () => {
    const base = introduceLondonNode(emptyProgress(), "d5~Bf4", TODAY);
    const first = commitLondonNodeGrade(
      base,
      "d5~Bf4",
      true,
      true,
      TODAY,
      "2026-12-23T12:00:00.000Z",
      { white: ["d5~Bf4"], black: [] },
    );
    expect(first.review.mode).toBe("session");
    expect(first.xpGained).toBeGreaterThan(0);
    expect(first.progress.rewards?.positionDay["london:d5~Bf4"]).toBe(TODAY);
    expect(first.progress.rewards?.bestInterval["london:d5~Bf4"]).toBe(1);
    expect(first.progress.streak.current).toBe(1);

    const second = commitLondonNodeGrade(
      first.progress,
      "d5~Bf4",
      true,
      true,
      TODAY,
      "2026-12-23T12:05:00.000Z",
      { white: ["d5~Bf4"], black: [] },
    );
    expect(second.review.mode).toBe("practice");
    expect(second.xpGained).toBe(0);
    expect(second.progress.rewards).toBe(first.progress.rewards);
    expect(second.progress.streak).toEqual(first.progress.streak);
    // No legacy review keys: positionDay is the once-per-day guard.
    expect(
      Object.keys(second.progress.rewards?.granted ?? {}).filter((key) =>
        key.startsWith("review:london:d5~Bf4:"),
      ),
    ).toEqual([]);
    expect(second.progress.rewards?.positionDay["london:d5~Bf4"]).toBe(TODAY);
  });

  it("non-due queue entry grades as practice and never pays XP or a streak day", () => {
    const base = emptyProgress();
    base.cards["london:d5~Bf4"] = {
      lineId: "london:d5~Bf4",
      ease: 2.5,
      intervalDays: 1,
      reps: 1,
      due: TOMORROW,
      lapses: 0,
    };
    base.introduced["london:d5~Bf4"] = TODAY;
    const result = commitLondonNodeGrade(base, "d5~Bf4", true, true, TODAY);
    expect(result.review.mode).toBe("practice");
    expect(result.xpGained).toBe(0);
    expect(result.progress.rewards).toBe(base.rewards);
    expect(result.progress.streak).toEqual(base.streak);
    expect(result.card.intervalDays).toBeGreaterThan(1);
  });

  it("side lessons are practice and never earn rewards even if marked scheduled", () => {
    const base = emptyProgress();
    const result = commitLondonNodeGrade(
      base,
      "side:side-365-setup-order-alt",
      true,
      true,
      TODAY,
      "2026-12-23T12:00:00.000Z",
      { white: ["side:side-365-setup-order-alt"], black: [] },
    );
    expect(result.review).toMatchObject({
      lineId: "london:side:side-365-setup-order-alt",
      passed: true,
      mode: "practice",
    });
    expect(result.xpGained).toBe(0);
    expect(result.progress.rewards).toBe(base.rewards);
    expect(result.progress.streak).toEqual(base.streak);
    expect(result.bestInterval).toBeNull();
  });

  it("derives node, family, pattern and tree mastery from cards at 21 days", () => {
    const progress = emptyProgress();
    const master = (nodeId: string, intervalDays: number) => {
      progress.cards[londonCardId(nodeId)] = {
        ...newCard(londonCardId(nodeId), TODAY),
        intervalDays,
        reps: 4,
      };
    };
    master("root", 21);
    master("d5~Bf4", 25);
    master("nf6~Bf4", 20);
    expect(londonNodeStatus(progress, "root")).toBe("mastered");
    expect(londonNodeStatus(progress, "nf6~Bf4")).toBe("learning");
    expect(londonNodeStatus(progress, "missing")).toBe("new");
    expect(isLondonNodeMastered(progress, "root")).toBe(true);
    expect(isLondonNodeMastered(progress, "nf6~Bf4")).toBe(false);

    const treeMastery = londonTreeMastery(progress, content.tree);
    expect(treeMastery.total).toBe(197);
    expect(treeMastery.mastered).toBe(2);
    const d5Family = content.tree.families.find((family) => family.id === "d5")!;
    expect(londonFamilyMastery(progress, d5Family)).toEqual({
      mastered: 1,
      total: 69,
    });
    const setup = content.patterns.patterns.find(
      (pattern) => pattern.id === "pat-london-setup",
    )!;
    expect(londonPatternMastery(progress, setup)).toEqual({
      mastered: 1,
      total: 25,
    });
    expect(londonFamilyMastery(progress, null)).toEqual({
      mastered: 0,
      total: 0,
    });
    expect(londonPatternMastery(progress, null)).toEqual({
      mastered: 0,
      total: 0,
    });
    expect(londonTreeMastery(progress, null)).toEqual({
      mastered: 0,
      total: 0,
    });
  });

  it("lists due London cards/nodes in due order and finds the next position", () => {
    const progress = emptyProgress();
    progress.cards["london:d5~Bf4"] = {
      ...newCard("london:d5~Bf4", TODAY),
      due: "2026-12-22",
      reps: 2,
    };
    progress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: "2026-12-23",
      reps: 1,
    };
    progress.cards["london:future"] = {
      ...newCard("london:future", TODAY),
      due: TOMORROW,
      reps: 1,
    };
    progress.cards["caro"] = {
      ...newCard("caro", TODAY),
      due: TODAY,
    };
    expect(londonDueCardIds(progress, TODAY)).toEqual([
      "london:d5~Bf4",
      "london:root",
    ]);
    expect(londonDueNodeIds(progress, TODAY)).toEqual(["d5~Bf4", "root"]);
    expect(londonNextNodeId(progress, content.tree)).toBe(
      "x-427e6f2c",
    );
    expect(londonNextNodeId(emptyProgress(), content.tree)).toBe("root");
    expect(londonNextNodeId(progress, null)).toBeNull();
  });

  it("never counts a mastered old move-changed id card as mastery for the renamed node", () => {
    const progress = emptyProgress();
    progress.cards["london:d5"] = {
      ...newCard("london:d5", TODAY),
      intervalDays: 40,
      reps: 8,
      due: "2027-01-30",
    };
    expect(isLondonNodeMastered(progress, "d5~Bf4")).toBe(false);
    expect(londonNodeStatus(progress, "d5~Bf4")).toBe("new");
    expect(londonTreeMastery(progress, content.tree).mastered).toBe(0);
    const d5Family = content.tree.families.find((family) => family.id === "d5")!;
    expect(londonFamilyMastery(progress, d5Family).mastered).toBe(0);
    const setup = content.patterns.patterns.find(
      (pattern) => pattern.id === "pat-london-setup",
    )!;
    expect(londonPatternMastery(progress, setup).mastered).toBe(0);
    // Due/orphan/side cards are excluded from main London due queues.
    expect(londonDueNodeIds(progress, TODAY, content.tree)).toEqual([]);
    progress.cards["london:d5~Bf4"] = {
      ...newCard("london:d5~Bf4", TODAY),
      due: TODAY,
    };
    progress.cards["london:side:side-365-setup-order-alt"] = {
      ...newCard("london:side:side-365-setup-order-alt", TODAY),
      intervalDays: 40,
      due: TODAY,
    };
    expect(londonDueNodeIds(progress, TODAY, content.tree)).toEqual(["d5~Bf4"]);
    expect(londonTreeMastery(progress, content.tree).mastered).toBe(0);
  });
});
