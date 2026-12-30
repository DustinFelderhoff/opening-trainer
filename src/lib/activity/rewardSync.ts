/**
 * Lazy bridge between the activity milestone store and the PracticeXP reward engine.
 * Loaded on demand so trees, milestones and IndexedDB stay out of the entry bundle.
 *
 * - claimExistingMilestones(): one-time upgrade migration; marks already-earned
 *   milestones claimed with no XP (no retroactive awards).
 * - syncMilestoneRewards(): syncs earned milestones (cards + families) to the store
 *   and pays any stored milestone bonus not yet in `granted["milestone:<id>"]`.
 *   Weak-cleared ids are written by the activity store when a position clears.
 */
import {
  awardMilestone,
  cloneRewards,
  emptyRewards,
  markMilestonesClaimed,
} from "../rewards";
import type { ProgressData } from "../types";
import {
  earnedFamilyMilestones,
  earnedMilestoneIds,
  listMilestones,
  syncMilestones,
  type FamilyRef,
} from "./milestones";

let familiesPromise: Promise<FamilyRef[]> | null = null;
function loadFamilies(): Promise<FamilyRef[]> {
  if (!familiesPromise) {
    familiesPromise = Promise.all([
      import("../londonOpeningPosition"),
      import("../londonTree"),
    ])
      .then(async ([position, tree]) => {
        const { cardIdFor } = await import("../openingSpec");
        const loaded = await position.loadAllOpeningTrees();
        return loaded.flatMap(({ spec, tree: opening }) =>
          tree.orderedFamilies(opening).map((family) => ({
            openingId: spec.id,
            familyId: family.id,
            label: family.label,
            cardIds: family.nodes.map((nodeId) => cardIdFor(spec, nodeId)),
          })),
        );
      })
      .catch(() => {
        familiesPromise = null;
        return [] as FamilyRef[];
      });
  }
  return familiesPromise;
}

async function earnedIdsFromCards(cards: ProgressData["cards"]): Promise<string[]> {
  const families = await loadFamilies();
  const ids = new Set<string>();
  for (const row of earnedMilestoneIds(cards)) ids.add(row.id);
  for (const row of earnedFamilyMilestones(cards, families)) ids.add(row.id);
  return [...ids];
}

/** Upgrade migration: mark every already-earned/stored milestone claimed without paying XP. */
export async function claimExistingMilestones(
  progress: ProgressData,
  today: string,
): Promise<ProgressData> {
  const fromCards = await earnedIdsFromCards(progress.cards);
  const stored = await listMilestones().catch(() => []);
  const ids = new Set<string>(fromCards);
  for (const row of stored) ids.add(row.id);
  if (ids.size === 0) return progress;
  const rewards = cloneRewards(progress.rewards ?? emptyRewards());
  const marked = markMilestonesClaimed(rewards, ids, today);
  if (marked === 0) return progress;
  return { ...progress, rewards };
}

/** Pays milestone bonuses for stored/earned milestone ids once each. */
export async function syncMilestoneRewards(
  progress: ProgressData,
  today: string,
): Promise<ProgressData> {
  const families = await loadFamilies();
  const milestones = await syncMilestones(progress.cards, today, families).catch(
    () => [] as Awaited<ReturnType<typeof listMilestones>>,
  );
  const rows = milestones.length > 0 ? milestones : await listMilestones().catch(() => []);
  if (rows.length === 0) return progress;
  const base = progress.rewards ?? emptyRewards();
  const candidate = cloneRewards(base);
  let gained = 0;
  for (const row of rows) {
    gained += awardMilestone(candidate, { milestoneId: row.id, day: today });
  }
  if (gained <= 0) return progress;
  return { ...progress, rewards: candidate };
}

/** Subscribe to activity-store flushes (weak-cleared milestones arrive this way). */
export async function onActivityRecorded(listener: () => void): Promise<() => void> {
  const recorder = await import("./recorder");
  return recorder.onActivityFlushed(listener);
}
