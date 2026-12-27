/** All user-facing text for the reply drill. Lines stay at 110 characters or less. */
export const branchCopy = {
  title: "Practice replies",
  back: "Openings",
  yourMove: "Your move. Play the London move for this position.",
  replying: "Black replies…",
  hint: "Hint",
  skip: "Skip",
  again: "Again",
  next: "Next",
  doneFallback: "Both moves played. Same setup, new reply next.",
  empty: "No replies to practise yet.",
  blackPlayed: (san: string) => `Black played ${san}`,
  boardLabel: (san: string) => `Chessboard: Black played ${san}`,
  progress: (index: number, total: number) => `Reply ${index} of ${total}`,
  count: (index: number, total: number) => `${index} of ${total}`,
  pick: "Replies",
  listTitle: "All replies",
  listBack: "Back to drill",
  scenarioName: (first: string, second: string | null) =>
    second ? `Black ${first}, then ${second}` : `Black ${first}`,
  summary: (mastered: number, due: number, fresh: number, total: number) =>
    `${mastered} of ${total} mastered · ${due} due · ${fresh} new`,
  status: {
    new: "New",
    missed: "Missed",
    due: "Due",
    learning: "Learning",
    mastered: "Mastered",
  },
} as const;
