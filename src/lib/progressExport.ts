import { emptyProfile } from "./profile";
import { emptyRewards } from "./rewards";
import { emptyStreakMeta } from "./streak";
import { APP_ID, EXPORT_VERSION, loadProgress } from "./storage";
import type { ProgressData } from "./types";

/** Serialises progress for moving between phone and PC (export format v2). */
export function exportJSON(
  data: ProgressData,
  now: Date = new Date(),
  activity?: Record<string, unknown>,
  appVersion: string = __APP_VERSION__,
): string {
  return JSON.stringify(
    {
      app: APP_ID,
      version: EXPORT_VERSION,
      exportedAt: now.toISOString(),
      // Additive and optional fields, so the export version stays 2 and older files still import.
      ...(appVersion ? { appVersion } : {}),
      ...(activity ? { activity } : {}),
      progress: {
        cards: data.cards,
        reviews: data.reviews,
        streak: data.streak,
        introduced: data.introduced,
        rewards: data.rewards ?? emptyRewards(),
        profile: data.profile ?? emptyProfile(),
        streakMeta: data.streakMeta ?? emptyStreakMeta(),
      },
    },
    null,
    2,
  );
}

/**
 * Serialises the persisted snapshot for export. Reads from storage (after any
 * in-flight save) instead of an in-memory snapshot that may still be the empty
 * initial state while the app's async progress load is running. Loaded on
 * demand from Settings so none of the export code sits in the entry chunk.
 */
export async function exportProgressJSON(
  now: Date = new Date(),
  activity?: Record<string, unknown>,
  appVersion: string = __APP_VERSION__,
): Promise<string> {
  return exportJSON(await loadProgress(), now, activity, appVersion);
}