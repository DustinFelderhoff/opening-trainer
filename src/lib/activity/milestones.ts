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
  /** Family name for family milestones (kept so the title needs no tree). */
  label?: string;
}

/** A family in an opening: its name and the card id of every position in it. */
export interface FamilyRef {
  openingId: string;
  familyId: string;
  label: string;
  cardIds: string[];
}

/** Family milestones: every position learned (recalled once), and every position solid. */
export function earnedFamilyMilestones(
  cards: Record<string, Card>,
  families: FamilyRef[],
): Array<{ id: string; opening: string; label: string }> {
  const earned: Array<{ id: string; opening: string; label: string }> = [];
  for (const family of families) {
    if (family.cardIds.length === 0) continue;
    const rows = family.cardIds.map((id) => cards[id]);
    if (!rows.every((card) => card && card.reps >= 1)) continue;
    const key = `${family.openingId}:${family.familyId}`;
    earned.push({ id: `family-learned:${key}`, opening: family.openingId, label: family.label });
    if (rows.every((card) => card && isMastered(card))) {
      earned.push({ id: `family-solid:${key}`, opening: family.openingId, label: family.label });
    }
  }
  return earned;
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

/** Reads the stored milestone rows (activity store). */
export async function listMilestones(): Promise<Milestone[]> {
  const db = await getActivityDb();
  const all = (await db.getAll("milestones")) as Milestone[];
  return all.sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
}

/** Records any newly earned milestones, once each. Returns the full list, oldest first. */
export async function syncMilestones(
  cards: Record<string, Card>,
  today: string,
  families: FamilyRef[] = [],
): Promise<Milestone[]> {
  const db = await getActivityDb();
  const tx = db.transaction("milestones", "readwrite");
  const store = tx.objectStore("milestones");
  const existing = new Set((await store.getAllKeys()) as string[]);
  for (const earned of earnedMilestoneIds(cards)) {
    if (!existing.has(earned.id)) {
      await store.put({ id: earned.id, day: today, opening: earned.opening } as Milestone);
    }
  }
  for (const earned of earnedFamilyMilestones(cards, families)) {
    if (!existing.has(earned.id)) {
      await store.put({ id: earned.id, day: today, opening: earned.opening, label: earned.label } as Milestone);
    }
  }
  const all = (await store.getAll()) as Milestone[];
  await tx.done;
  return all.sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
}
