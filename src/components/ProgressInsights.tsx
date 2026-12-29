import { useEffect, useState } from "react";
import { progressCopy } from "../copy/progressInsights";
import { syncMilestones, type FamilyRef, type Milestone } from "../lib/activity/milestones";
import type { PositionStats } from "../lib/activity/model";
import { loadWeakSpots } from "../lib/activity/store";
import { cardIdFor, specForCard } from "../lib/openingSpec";
import { todayISO } from "../lib/srs";
import type { ProgressData } from "../lib/types";
import { Button, Eyebrow } from "./ui";

/** Every family of every opening, with its card ids. The trees do not change while the app runs. */
let familiesPromise: Promise<FamilyRef[]> | null = null;
function loadFamilies(): Promise<FamilyRef[]> {
  if (!familiesPromise) {
    // London-named modules must only ever be dynamically imported (offline precache rule).
    familiesPromise = Promise.all([import("../lib/londonOpeningPosition"), import("../lib/londonTree")])
      .then(async ([position, tree]) => {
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

export interface ProgressInsightsProps {
  progress?: ProgressData;
  onPractise?: (nodeId: string, openingId: string) => void;
}

/** Weak spots and milestones from the activity record. Renders nothing until there is something to show. */
export function ProgressInsights({ progress, onPractise }: ProgressInsightsProps) {
  const [weak, setWeak] = useState<PositionStats[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const cards = progress?.cards;

  useEffect(() => {
    let live = true;
    void loadWeakSpots(5)
      .then((rows) => live && setWeak(rows))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!cards) return;
    let live = true;
    void loadFamilies()
      .then((families) => syncMilestones(cards, todayISO(), families))
      .then((rows) => live && setMilestones(rows))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [cards]);

  const rows = weak.flatMap((stats) => {
    const spec = specForCard(stats.key);
    if (!spec) return [];
    return [{ stats, spec, nodeId: stats.key.slice(spec.id.length + 1) }];
  });
  if (rows.length === 0 && milestones.length === 0) return null;

  return (
    <section aria-label="Your progress" className="mt-6 space-y-4" data-testid="progress-insights">
      {rows.length > 0 && (
        <div className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
          <Eyebrow>{progressCopy.weakHeading}</Eyebrow>
          <p className="mt-1 text-sm text-ink-soft">{progressCopy.weakHint}</p>
          <ul className="mt-3 space-y-2">
            {rows.map(({ stats, spec, nodeId }) => (
              <li key={stats.key} className="flex items-center justify-between gap-3">
                <span className="text-sm text-ink">
                  {progressCopy.weakRow(spec.title, stats.wrong[0]?.san ?? null)}
                </span>
                <Button size="sm" variant="secondary" onClick={() => onPractise?.(nodeId, spec.id)}>
                  {progressCopy.practise}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {milestones.length > 0 && (
        <div className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
          <Eyebrow>{progressCopy.milestonesHeading}</Eyebrow>
          <ul className="mt-3 space-y-1">
            {milestones.map((milestone) => (
              <li key={milestone.id} className="flex justify-between gap-3 text-sm text-ink">
                <span>{progressCopy.milestoneTitle(milestone)}</span>
                <span className="text-ink-soft">{milestone.day}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
