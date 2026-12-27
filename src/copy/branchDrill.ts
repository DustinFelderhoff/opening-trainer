import { LONDON_SPEC, colorName, opponentSide, type OpeningSpec } from "../lib/openingSpec";

/** The drill text that depends on which side the learner plays. */
export function sideCopy(spec: OpeningSpec) {
  const me = colorName(spec.side);
  const them = colorName(opponentSide(spec.side));
  return {
    yourMove: `Your move. Play the ${spec.title} move for this position.`,
    replying: `${them} replies…`,
    mistakeName: (moveNumber: number, san: string) => `Move ${moveNumber}: ${them} played ${san}`,
    slipHeading: `${them} slipped`,
    offBookMove: `Beyond the usual lines. Find a strong move for ${me}.`,
    opponentPlayed: (san: string) => `${them} played ${san}`,
    boardLabel: (san: string) => `Chessboard: ${them} played ${san}`,
    scenarioName: (replies: readonly string[]) => `${them} ${replies.join(", ")}`,
  };
}

/** All user-facing text for the reply drill. Lines stay at 110 characters or less. */
export const branchCopy = {
  title: "Practice replies",
  back: "Openings",
  yourMove: sideCopy(LONDON_SPEC).yourMove,
  replying: sideCopy(LONDON_SPEC).replying,
  thinking: "Your turn is next…",
  hint: "Hint",
  skip: "Skip",
  again: "Again",
  next: "Next",
  doneFallback: "Both moves played. Same setup, new reply next.",
  empty: "No replies to practise yet.",
  loading: "Loading replies…",
  offBook: "Off book",
  sectionMistakes: "Mistakes played against you",
  sectionCommon: "Common mistakes",
  mistakeName: sideCopy(LONDON_SPEC).mistakeName,
  mistakeChip: "Punish it",
  mistakeLabel: "Mistake from your games",
  mistakeCount: "Mistake",
  slipHeading: sideCopy(LONDON_SPEC).slipHeading,
  punishHeading: "You punished it",
  opponentGroup: "Opponent after the book",
  opponentClub: "Club",
  opponentWeaker: "Weaker",
  offBookMove: sideCopy(LONDON_SPEC).offBookMove,
  offBookMiss: (san: string) => (san ? `Not this move — try ${san}.` : "Not this move — look again."),
  engineFailed: "Cannot continue past the book right now. Try again online.",

  progress: (index: number, total: number) => `Reply ${index} of ${total}`,
  count: (index: number, total: number) => `${index} of ${total}`,
  pick: "Replies",
  listTitle: "All replies",
  listBack: "Back to drill",
  sectionMine: "Played against you",
  sectionBook: "Book replies",
  games: (count: number) => (count === 1 ? "1 game" : `${count} games`),
  scenarioName: sideCopy(LONDON_SPEC).scenarioName,
  summary: (mastered: number, due: number, fresh: number, total: number) =>
    `${mastered} of ${total} mastered · ${due} due · ${fresh} new`,
  depthGroup: "Practise up to move",
  fewerMoves: "Fewer moves",
  moreMoves: "More moves",
  depthLabel: (depth: number) => (depth === 0 ? "Play on" : `Up to move ${depth}`),
  status: {
    new: "New",
    missed: "Missed",
    due: "Due",
    learning: "Learning",
    mastered: "Mastered",
  },
} as const;
