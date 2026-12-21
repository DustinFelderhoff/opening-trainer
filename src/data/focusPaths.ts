import type { BandId } from "../lib/types";

/**
 * Curated Focus flow inputs. Line ids must exist in src/data/repertoire.json;
 * buildFocusPaths() defensively drops any id that is missing.
 */
export const LONDON_LINE_IDS: readonly string[] = [
  "d02-queen-s-pawn-game-london-system",
  "a48-london-system",
  "d02-queen-s-pawn-game-london-system-2",
  "a48-london-system-2",
  "d02-queen-s-pawn-game-london-system-3",
  "a48-london-system-with-be2",
  "d02-london-system-poisoned-pawn-variation",
  "a48-london-system-with-bd3",
  "d00-queen-s-pawn-game-accelerated-london-system-steinitz-countergambit-accepted",
  "d02-queen-s-pawn-game-london-system-4",
  "a48-london-system-with-be2-3",
  "d02-queen-s-pawn-game-london-system-with-e6-2",
];

export const CARO_KANN_LINE_IDS: readonly string[] = [
  "b10-caro-kann-defense",
  "b12-caro-kann-defense-advance-variation",
  "b13-caro-kann-defense-exchange-variation",
  "b15-caro-kann-defense-main-line",
  "b17-caro-kann-defense-karpov-variation",
  "b18-caro-kann-defense-classical-variation",
  "b13-caro-kann-defense-panov-attack",
  "b13-caro-kann-defense-exchange-variation-2",
  "b10-caro-kann-defense-accelerated-panov-attack-van-weersel-attack",
  "b10-caro-kann-defense-accelerated-panov-attack-pseudo-scandinavian",
  "b15-caro-kann-defense-tartakower-variation",
  "b17-caro-kann-defense-karpov-variation-modern-main-line",
];

export const FOCUS_LINES_PER_UNIT = 3;
export const FOCUS_PUZZLES_PER_SET = 5;
export const TACTICS_UNIT_COUNT = 4;

/**
 * Bands whose puzzle chunks contain middlegame-tactics puzzles. The 1600-1800
 * band only ships opening chunks today, so the Tactics focus is unavailable there.
 */
export const TACTICS_AVAILABLE_BANDS: readonly BandId[] = [
  "800-999",
  "1000-1199",
  "1200-1399",
  "1400-1599",
];

export const GAMES_FOCUS_UNAVAILABLE_REASON =
  "Run Get latest games on Today to add your own puzzles.";
