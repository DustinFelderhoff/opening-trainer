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
  doneHeading: (plan: string) => `Done: ${plan}`,
  doneFallback: "Both moves played. Same setup, new reply next.",
  blackPlayed: (san: string) => `Black played ${san}`,
  loading: "Loading replies…",
  empty: "No replies to practise yet.",
  progress: (index: number, total: number) =>
    `Reply ${index} of ${total}`,
} as const;
