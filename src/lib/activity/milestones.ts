import { isMastered } from "../srs";
import { specForCard } from "../openingSpec";
import type { Card } from "../types";
import { getActivityDb } from "../storage";

export interface Milestone {
  /** Fixed id: earning it twice is impossible. */
  id: string;
  /** Day it was first noticed (YYYY-MM-DD). */
  day: string;
  /** Opening id, or null for an overall milestone. */
  opening: string | null;
}

/** Solid-position counts that earn a milestone inside one opening. */
export const SOLID_STEPS = [10, 25, 50] as const;

/** Milestone ids the saved cards currently satisfy. Pure; trees are not needed. */
export function earnedMilestoneIds(cards: Record<string, Card>): Array<{ id: string; opening: string | null }> {
  const solidByOpening = new Map<string, number>();
  let anyLearned = false;
  let anySolid = false;
  for (const [cardId, card] of Object.entries(cards)) {
    const spec = specForCard(cardId);
    if (!spec) continue;
    if (card.reps >= 1) anyLearned = true;
    if (isMastered(card)) {
      anySolid = true;
      solidByOpening.set(spec.id, (solidByOpening.get(spec.id) ?? 0) + 1);
    }
  }
  const earned: Array<{ id: string; opening: string | null }> = [];
  if (anyLearned) earned.push({ id: "first-position", opening: null });
  if (anySolid) earned.push({ id: "first-solid", opening: null });
  for (const [opening, count] of solidByOpening) {
    for (const step of SOLID_STEPS) {
      if (count >= step) earned.push({ id: `solid-${step}:${opening}`, opening });
    }
  }
  return earned;
}

/** Records any newly earned milestones, once each. Returns the full list, oldest first. */
export async function syncMilestones(cards: Record<string, Card>, today: string): Promise<Milestone[]> {
  const db = await getActivityDb();
  const tx = db.transaction("milestones", "readwrite");
  const store = tx.objectStore("milestones");
  const existing = new Set((await store.getAllKeys()) as string[]);
  for (const earned of earnedMilestoneIds(cards)) {
    if (!existing.has(earned.id)) {
      await store.put({ id: earned.id, day: today, opening: earned.opening } as Milestone);
    }
  }
  const all = (await store.getAll()) as Milestone[];
  await tx.done;
  return all.sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
}
