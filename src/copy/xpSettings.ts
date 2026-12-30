/** Settings-only XP copy (lazy chunk). Plain, <= 110 characters per line. */
export const xpSettingsCopy = {
  settingsNote:
    "Training progress only — tiers, levels and badges are not a chess rating.",
  dailyGoal: (positions: number) => `Daily goal: ${positions} positions`,
  dailyGoalNote: "A target, not a cap. Keep going after it if you like.",
  xpBySourceHeading: "XP by source",
  sourcePositions: "Positions",
  sourceAccuracy: "Accuracy",
  sourceMilestones: "Milestones",
  sourceDailyGoal: "Daily goal",
  sourceReviews: "Reviews",
  sourceMastery: "Mastery",
  sourcePuzzles: "Puzzles",
  sourceStreak: "Streak",
  sourcePotd: "Puzzle of the day",
  creditTitle: "PracticeXP",
  creditLinkLabel: "rooster117/PracticeXP",
  creditBody:
    "MIT licence. Its XP curve, milestone bonuses and daily goal inspired our training XP.",
} as const;
