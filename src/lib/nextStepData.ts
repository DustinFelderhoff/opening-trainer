import { loadWeakSpots } from "./activity/store";
import { dueLineIds } from "./progress";
import type { LondonTree } from "./londonContent";
import { cardIdFor, specForCard, type OpeningSpec } from "./openingSpec";
import { chooseNextStep, familyProgress, type NextStep, type WeakSpot } from "./nextStep";
import type { ProgressData, Repertoire } from "./types";

/** The trees do not change while the app runs, so load them once. */
let treesPromise: Promise<Array<{ spec: OpeningSpec; tree: LondonTree }>> | null = null;
function trees() {
  // Dynamic: the London content loader is a lazy, runtime-cached chunk and must stay that way.
  if (!treesPromise) treesPromise = import("./londonOpeningPosition").then((module) => module.loadAllOpeningTrees());
  return treesPromise;
}

/**
 * Gathers what the next-step card needs (due count, weak spots, family progress, the next new
 * position) and picks the step. Lazy: none of this is in the main bundle.
 */
export async function computeNextStep(
  progress: ProgressData,
  repertoire: Repertoire,
  today: string,
): Promise<NextStep> {
  const loaded = await trees();
  const { orderedFamilies, teachingSequence } = await import("./londonTree");
  const cards = progress.cards;
  const dueIds = new Set(dueLineIds(repertoire, progress, today));

  const weakRows = await loadWeakSpots(20).catch(() => []);
  const weak: WeakSpot[] = [];
  for (const row of weakRows) {
    const spec = specForCard(row.key);
    if (!spec || !cards[row.key]) continue;
    weak.push({
      openingId: spec.id,
      openingTitle: spec.title,
      nodeId: row.key.slice(spec.cardPrefix.length + 1),
      wrong: row.wrong[0]?.san ?? null,
      due: dueIds.has(row.key),
    });
  }

  const families = loaded.flatMap(({ spec, tree }) => familyProgress(spec, orderedFamilies(tree), cards));
  const openings = loaded.map(({ spec }) => ({
    id: spec.id,
    title: spec.title,
    started: Object.values(cards).some(
      (card) => card.reps >= 1 && card.lineId.startsWith(`${spec.cardPrefix}:`),
    ),
  }));

  // First opening (in teaching order) that still has a position never introduced.
  let nextNewCardId: string | null = null;
  let nextNewOpeningId: string | null = null;
  let nextNewOpeningTitle: string | null = null;
  for (const { spec, tree } of loaded) {
    const node = teachingSequence(tree).find((candidate) => {
      const id = cardIdFor(spec, candidate.id);
      return !cards[id] && !progress.introduced?.[id];
    });
    if (node) {
      nextNewCardId = cardIdFor(spec, node.id);
      nextNewOpeningId = spec.id;
      nextNewOpeningTitle = spec.title;
      break;
    }
  }

  return chooseNextStep({
    dueCount: dueIds.size,
    weak,
    families,
    nextNewCardId,
    nextNewOpeningId,
    nextNewOpeningTitle,
    openings,
  });
}
