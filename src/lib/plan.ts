import {
  gateResultReusable,
  type CheckpointGateCache,
  type CheckpointRecord,
} from "./checkpointGate";
import {
  buildTodayQueue,
  dueLineIds,
  remainingNewAllowance,
  unintroducedLineIds,
} from "./progress";
import {
  emptyRewards,
  ensurePuzzleOfDay,
  levelProgress,
  pickPuzzleSet,
  plannedFocus,
  plannedPuzzleBand,
  type CorePackLike,
} from "./rewards";
import { activeStreak, emptyStreakMeta } from "./streak";
import type { BandId, PotdEntry, ProfileData, ProgressData } from "./types";

export interface CoachPackLike {
  id?: string;
  username?: string;
  puzzles?: Array<{ id: string }>;
  openingCards?: Array<{ id: string }>;
}

export interface DailyPlanInput {
  today: string;
  progress: ProgressData;
  profile?: ProfileData | null;
  repertoire: { openings: Array<{ id: string }> };
  corePack: CorePackLike;
  checkpoints?: CheckpointRecord[];
  gateCache?: CheckpointGateCache | null;
  coachPack?: CoachPackLike | null;
}

export interface DailyPlan {
  date: string;
  level: {
    level: number;
    xp: number;
    into: number;
    span: number;
    fraction: number;
  };
  lineReview: {
    due: string[];
    newLines: string[];
    queue: string[];
  };
  puzzles: {
    band: BandId;
    bandSource: "chesscom" | "default";
    focus: "all" | "london" | "caro-kann" | "middlegame-tactics";
    set: string[];
  };
  puzzleOfTheDay: PotdEntry;
  checkpoints: {
    visibleIds: string[];
    suggestedIds: string[];
  };
  personal: {
    duePuzzleIds: string[];
    dueOpeningCardIds: string[];
    packId: string | null;
  };
  streak: {
    active: number;
    qualifyingDoneToday: boolean;
  };
  reasons: string[];
}

/**
 * Pure deterministic daily plan (04-content-spec.md §6.1): no I/O, network,
 * randomness or clock beyond the supplied `today`.
 */
export function buildDailyPlan(input: DailyPlanInput): DailyPlan {
  const { today, progress, profile, repertoire, corePack } = input;
  const rewards = progress.rewards ?? emptyRewards();
  const checkpoints = input.checkpoints ?? [];
  const gateCache = input.gateCache ?? null;

  const due = dueLineIds(
    repertoire as never,
    progress,
    today,
  );
  const newLines = unintroducedLineIds(
    repertoire as never,
    progress,
  ).slice(0, remainingNewAllowance(progress, today));
  const queue = buildTodayQueue(repertoire as never, progress, today);

  const band = plannedPuzzleBand(profile, rewards);
  const bandSource: "chesscom" | "default" = profile?.chesscom ? "chesscom" : "default";
  const focus = plannedFocus(rewards);
  const ensuredPotd = ensurePuzzleOfDay(
    rewards,
    profile ?? null,
    corePack,
    today,
  );

  const candidates = corePack.puzzles
    .filter(
      (puzzle) =>
        typeof puzzle.rating === "number" &&
        typeof puzzle.focus === "string" &&
        puzzle.focus !== "own-game",
    )
    .map((puzzle) => ({
      id: puzzle.id,
      band: puzzle.band,
      focus: puzzle.focus as string,
      rating: puzzle.rating as number,
    }));
  const set = pickPuzzleSet(candidates, rewards, band, focus, 5, [
    ensuredPotd.entry.puzzleId,
  ]).map((puzzle) => puzzle.id);

  const visibleIds = checkpoints
    .filter((checkpoint) => {
      if (!gateResultReusable(checkpoint, gateCache)) return false;
      return gateCache?.results[checkpoint.id]?.passed === true;
    })
    .map((checkpoint) => checkpoint.id);
  const visibleSet = new Set(visibleIds);
  const suggestedIds = checkpoints
    .map((checkpoint, order) => ({ checkpoint, order }))
    .filter(
      ({ checkpoint }) =>
        visibleSet.has(checkpoint.id) &&
        progress.introduced[checkpoint.lineId] !== undefined &&
        rewards.checkpointLog[checkpoint.id]?.firstTry !== true,
    )
    .sort((a, b) => {
      const aLogged = rewards.checkpointLog[a.checkpoint.id] ? 1 : 0;
      const bLogged = rewards.checkpointLog[b.checkpoint.id] ? 1 : 0;
      return aLogged - bLogged || a.order - b.order;
    })
    .slice(0, 3)
    .map(({ checkpoint }) => checkpoint.id);

  const pack = input.coachPack ?? null;
  const puzzleIds = new Set((pack?.puzzles ?? []).map((p) => p.id));
  const openingIds = new Set((pack?.openingCards ?? []).map((c) => c.id));
  const duePuzzleIds: string[] = [];
  const dueOpeningCardIds: string[] = [];
  if (pack) {
    for (const card of Object.values(progress.cards)) {
      if (card.due > today) continue;
      if (card.lineId.startsWith("pz-") && puzzleIds.has(card.lineId)) {
        duePuzzleIds.push(card.lineId);
      } else if (card.lineId.startsWith("od-") && openingIds.has(card.lineId)) {
        dueOpeningCardIds.push(card.lineId);
      }
    }
    duePuzzleIds.sort();
    dueOpeningCardIds.sort();
  }

  const meta = progress.streakMeta ?? emptyStreakMeta();
  const active = activeStreak(progress.streak, meta, today);
  const qualifyingDoneToday = Object.values(rewards.granted).includes(today);

  const reasons: string[] = [];
  if (profile?.chesscom) {
    const c = profile.chesscom;
    let detail: string;
    if (c.tacticsHigh !== null) {
      detail = `Chess.com tactics high ${c.tacticsHigh} - 350 = ${c.tacticsHigh - 350}`;
    } else if (c.tacticsLow !== null) {
      detail = `Chess.com tactics low ${c.tacticsLow} - 350 = ${c.tacticsLow - 350}`;
    } else {
      detail = "Chess.com rapid/daily best + 100";
    }
    reasons.push(`Band ${band}: ${detail}`);
  } else {
    reasons.push(`Band ${band}: default (no Chess.com snapshot)`);
  }
  reasons.push(
    focus === "all"
      ? "Focus all: no focus below 60% with >= 5 attempts"
      : `Focus ${focus}: lowest first-try rate below 60% with >= 5 attempts`,
  );
  reasons.push(
    `Line queue: ${due.length} due + ${newLines.length} new; Checkpoints: ${visibleIds.length} verified, ${suggestedIds.length} suggested`,
  );

  return {
    date: today,
    level: levelProgress(rewards.xp),
    lineReview: { due, newLines, queue },
    puzzles: { band, bandSource, focus, set },
    puzzleOfTheDay: ensuredPotd.entry,
    checkpoints: { visibleIds, suggestedIds },
    personal: {
      duePuzzleIds,
      dueOpeningCardIds,
      packId: pack ? (pack.id ?? pack.username ?? "coach-pack") : null,
    },
    streak: { active, qualifyingDoneToday },
    reasons,
  };
}
