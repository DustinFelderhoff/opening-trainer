/**
 * PracticeXP-style XP economy rules for the Opening Trainer.
 *
 * Original TypeScript ported "in spirit" from the MIT-licensed PracticeXP package
 * (github.com/rooster117/PracticeXP). No Swift code is copied; this app does not
 * track time, so there is no speed bonus.
 *
 * Rules and acceptance criteria: work/xp/practicexp-economy-20261229.md
 * Reference logic / simulator: tools/xp/lib/practicexp.mjs, tools/xp/config-practicexp.mjs,
 * tools/xp/simulate-practicexp.mjs. Keep the constants below in sync with
 * tools/xp/config-practicexp.mjs.
 *
 * The mutating functions below mirror the reference engine: they update the passed
 * rewards record in place and return the breakdown/number so callers can attribute XP.
 */
import type { RewardsData } from "./types";

export const SOURCE_KEYS = [
  // legacy sources carried over untouched
  "review",
  "mastery",
  "puzzle",
  "streak",
  "potd",
  // new PracticeXP-style sources
  "position",
  "accuracy",
  "milestone",
  "dailyGoal",
] as const;

export type XpSourceKey = (typeof SOURCE_KEYS)[number];

export interface XpTier {
  id: string;
  name: string;
  minLevel: number;
  maxLevel: number | null;
}

export interface PracticeXpDesign {
  curve: { coefficient: number; exponent: number };
  positionBase: { learned: number; learning: number; building: number; retained: number };
  intervalTiers: { learningMax: number; buildingMax: number };
  accuracyBonus: number;
  streakMultiplier: { thresholds: Array<{ days: number; pct: number }> };
  dailyGoal: { positions: number; xp: number };
  milestones: Record<string, number>;
  tiers: XpTier[];
}

/** Mirrors DESIGN in tools/xp/config-practicexp.mjs (20261229). */
export const PRACTICEXP: PracticeXpDesign = {
  curve: { coefficient: 120, exponent: 1.3 },
  positionBase: { learned: 5, learning: 4, building: 6, retained: 10 },
  intervalTiers: { learningMax: 3, buildingMax: 20 },
  accuracyBonus: 2,
  streakMultiplier: {
    thresholds: [
      { days: 7, pct: 105 },
      { days: 30, pct: 110 },
      { days: 90, pct: 115 },
    ],
  },
  dailyGoal: { positions: 10, xp: 10 },
  milestones: {
    "first-position": 5,
    "first-solid": 20,
    "family-learned": 25,
    "family-solid": 50,
    "solid-10": 25,
    "solid-25": 60,
    "solid-50": 120,
    "weak-cleared": 5,
  },
  tiers: [
    { id: "pawn", name: "Pawn", minLevel: 0, maxLevel: 4 },
    { id: "knight", name: "Knight", minLevel: 5, maxLevel: 9 },
    { id: "bishop", name: "Bishop", minLevel: 10, maxLevel: 14 },
    { id: "rook", name: "Rook", minLevel: 15, maxLevel: 19 },
    { id: "queen", name: "Queen", minLevel: 20, maxLevel: 24 },
    { id: "king", name: "King", minLevel: 25, maxLevel: null },
  ],
};

// ---------------------------------------------------------------------------
// Level curve: step(L) = round(C * L^exponent); xpForLevel(L) = sum_{n=1..L} step(n)
// (level 0 starts at 0 XP, matching the app's existing levelForXp convention).
// ---------------------------------------------------------------------------

export function xpForStep(step: number, design: PracticeXpDesign = PRACTICEXP): number {
  if (step <= 0) return 0;
  return Math.round(design.curve.coefficient * Math.pow(step, design.curve.exponent));
}

export function xpForLevel(level: number, design: PracticeXpDesign = PRACTICEXP): number {
  if (level <= 0) return 0;
  let total = 0;
  for (let n = 1; n <= level; n += 1) total += xpForStep(n, design);
  return total;
}

export function levelForXp(xp: number, design: PracticeXpDesign = PRACTICEXP): number {
  const safe = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let level = 0;
  while (xpForLevel(level + 1, design) <= safe) level += 1;
  return level;
}

export function levelProgress(
  xp: number,
  design: PracticeXpDesign = PRACTICEXP,
): { level: number; xp: number; into: number; span: number; fraction: number } {
  const safe = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  const level = levelForXp(safe, design);
  const floor = xpForLevel(level, design);
  const ceiling = xpForLevel(level + 1, design);
  const span = ceiling - floor;
  const into = safe - floor;
  return {
    level,
    xp: safe,
    into,
    span,
    fraction: span > 0 ? Math.min(1, Math.max(0, into / span)) : 0,
  };
}

/** Chess-piece tier for a level: Pawn 0-4, Knight 5-9, Bishop 10-14, Rook 15-19, Queen 20-24, King 25+. */
export function tierForLevel(level: number, design: PracticeXpDesign = PRACTICEXP): XpTier {
  const safe = Number.isFinite(level) && level > 0 ? Math.floor(level) : 0;
  for (const tier of design.tiers) {
    if (safe >= tier.minLevel && (tier.maxLevel == null || safe <= tier.maxLevel)) {
      return tier;
    }
  }
  return design.tiers[design.tiers.length - 1];
}

// ---------------------------------------------------------------------------
// Position XP
// ---------------------------------------------------------------------------

/**
 * Base XP for a clean first-try pass, scaled by the interval the card reaches.
 * `firstEverPass` is true when the card's reps were 0 before this pass (learned).
 */
export function baseXpFor(
  resultingIntervalDays: number,
  firstEverPass: boolean,
  design: PracticeXpDesign = PRACTICEXP,
): number {
  if (firstEverPass && resultingIntervalDays <= 1) return design.positionBase.learned;
  if (resultingIntervalDays <= design.intervalTiers.learningMax) return design.positionBase.learning;
  if (resultingIntervalDays <= design.intervalTiers.buildingMax) return design.positionBase.building;
  return design.positionBase.retained;
}

export const positionBaseXp = baseXpFor;

/** Streak multiplier in percent (100 = 1.0x), highest threshold reached. */
export function streakMultiplierPct(
  streakDays: number,
  design: PracticeXpDesign = PRACTICEXP,
): number {
  let pct = 100;
  for (const t of design.streakMultiplier.thresholds) {
    if (streakDays >= t.days) pct = Math.max(pct, t.pct);
  }
  return pct;
}

export interface PositionAttemptInput {
  subject: string;
  day: string;
  mode: "session" | "practice";
  outcome: "pass" | "miss" | "hint";
  intervalAfterDays: number;
  firstEverPass?: boolean;
  streakDays?: number;
}

export interface PositionXpBreakdown {
  xp: number;
  baseXp: number;
  accuracyXp: number;
  streakXp: number;
  tier: "learned" | "learning" | "building" | "retained" | null;
  paid: boolean;
  blocked: "practice" | "replay" | "failure" | null;
}

/**
 * Apply one `position.attempt` event.
 *
 * Rules:
 *  - practice mode never pays and never consumes the day's attempt;
 *  - a subject is evaluated at most once per local day (session mode);
 *  - only a pass on that first attempt pays; failures pay 0 and block retries today;
 *  - a clean first-try pass pays base(interval tier) + accuracy bonus;
 *  - the streak multiplier applies to (base + accuracy), rounded to whole XP.
 *  - no time/speed input exists.
 */
export function applyPositionAttempt(
  rewards: RewardsData,
  input: PositionAttemptInput,
  design: PracticeXpDesign = PRACTICEXP,
): PositionXpBreakdown {
  const blocked = (reason: "practice" | "replay" | "failure"): PositionXpBreakdown => ({
    xp: 0,
    baseXp: 0,
    accuracyXp: 0,
    streakXp: 0,
    tier: null,
    paid: false,
    blocked: reason,
  });
  const { subject, day, mode, outcome } = input;
  if (mode !== "session") return blocked("practice");
  if (!rewards.positionDay) rewards.positionDay = {};
  const lastDay = rewards.positionDay[subject];
  // Same day = replay; later day already recorded = stale/out-of-order event.
  if (lastDay === day || (lastDay != null && lastDay > day)) return blocked("replay");
  rewards.positionDay[subject] = day;
  if (outcome !== "pass") return blocked("failure");

  const baseXp = baseXpFor(
    input.intervalAfterDays,
    Boolean(input.firstEverPass),
    design,
  );
  const accuracyXp = design.accuracyBonus;
  const pct = streakMultiplierPct(input.streakDays ?? 0, design);
  const raw = baseXp + accuracyXp;
  const total = Math.round((raw * pct) / 100);
  const streakXp = total - raw;

  rewards.xpBySource.position = (rewards.xpBySource.position ?? 0) + baseXp;
  rewards.xpBySource.accuracy = (rewards.xpBySource.accuracy ?? 0) + accuracyXp;
  rewards.xpBySource.streak = (rewards.xpBySource.streak ?? 0) + streakXp;
  rewards.xp += total;
  return {
    xp: total,
    baseXp,
    accuracyXp,
    streakXp,
    tier:
      input.firstEverPass && input.intervalAfterDays <= 1
        ? "learned"
        : input.intervalAfterDays <= design.intervalTiers.learningMax
          ? "learning"
          : input.intervalAfterDays <= design.intervalTiers.buildingMax
            ? "building"
            : "retained",
    paid: true,
    blocked: null,
  };
}

// ---------------------------------------------------------------------------
// Daily goal bonus (target, not a cap): once per local day, when the number of
// finished session positions today reaches the target.
// ---------------------------------------------------------------------------

export function awardDailyGoal(
  rewards: RewardsData,
  input: { day: string; positionsDone: number },
  design: PracticeXpDesign = PRACTICEXP,
): number {
  const { day, positionsDone } = input;
  if (positionsDone < design.dailyGoal.positions) return 0;
  if (rewards.dailyGoalDay === day) return 0;
  rewards.dailyGoalDay = day;
  const xp = design.dailyGoal.xp;
  rewards.xpBySource.dailyGoal = (rewards.xpBySource.dailyGoal ?? 0) + xp;
  rewards.xp += xp;
  return xp;
}

// ---------------------------------------------------------------------------
// One-time milestone bonuses tied to stored milestone ids
// ---------------------------------------------------------------------------

export function milestoneXp(
  milestoneId: string,
  design: PracticeXpDesign = PRACTICEXP,
): number {
  const m = design.milestones;
  if (milestoneId === "first-position") return m["first-position"];
  if (milestoneId === "first-solid") return m["first-solid"];
  if (milestoneId.startsWith("family-learned:")) return m["family-learned"];
  if (milestoneId.startsWith("family-solid:")) return m["family-solid"];
  for (const step of [10, 25, 50]) {
    if (milestoneId.startsWith(`solid-${step}:`)) return m[`solid-${step}`];
  }
  if (milestoneId.startsWith("weak-cleared:")) return m["weak-cleared"];
  return 0;
}

/** Pay a milestone bonus once per id. Existing `granted` keys prevent repeats. */
export function awardMilestone(
  rewards: RewardsData,
  input: { milestoneId: string; day: string },
  design: PracticeXpDesign = PRACTICEXP,
): number {
  const { milestoneId, day } = input;
  const key = `milestone:${milestoneId}`;
  if (key in rewards.granted) return 0;
  const xp = milestoneXp(milestoneId, design);
  if (xp <= 0) return 0;
  rewards.granted[key] = day;
  rewards.xpBySource.milestone = (rewards.xpBySource.milestone ?? 0) + xp;
  rewards.xp += xp;
  return xp;
}

// ---------------------------------------------------------------------------
// Migration helper: mark milestones already earned before the new engine as
// claimed WITHOUT paying XP (XP always starts at 0; no retroactive awards).
// ---------------------------------------------------------------------------

export function markMilestonesClaimed(
  rewards: RewardsData,
  milestoneIds: Iterable<string>,
  day: string,
): number {
  let marked = 0;
  for (const id of milestoneIds) {
    const key = `milestone:${id}`;
    if (!(key in rewards.granted)) {
      rewards.granted[key] = day;
      marked += 1;
    }
  }
  return marked;
}
