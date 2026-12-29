/** Short, plain text for the "Your next step" card (each line 110 characters or fewer). */
export const nextStepCopy = {
  eyebrow: "Your next step",
  review: {
    headline: (due: number) => `Review ${due} due ${due === 1 ? "position" : "positions"}`,
    reason: (missedLately: number) =>
      missedLately > 0
        ? `${missedLately} ${missedLately === 1 ? "is a position" : "are positions"} you missed lately.`
        : "Keeps what you learned from fading.",
    button: "Start review",
  },
  fix: {
    headline: (opening: string) => `Fix a slip in the ${opening}`,
    reason: (wrong: string | null) =>
      wrong ? `You often play ${wrong} here.` : "You needed a hint here last time.",
    button: "Practise it",
  },
  family: {
    headline: (left: number, family: string) =>
      `${left} ${left === 1 ? "position" : "positions"} left in ${family}`,
    reason: "Finish it while it is fresh.",
    button: "Continue",
  },
  next: {
    headline: (opening: string) => `Next position: ${opening}`,
    reason: "New positions come one at a time.",
    button: "Learn it",
  },
  start: {
    headline: (opening: string) => `You have not started the ${opening}`,
    reason: "Built from the Lichess lines, one position at a time.",
    button: "Start it",
  },
  caughtUp: {
    headline: "All caught up",
    reason: "A puzzle keeps your tactics sharp.",
    button: "Open Puzzles",
  },
} as const;
