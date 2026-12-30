/** Core XP/tier copy shown on Today and Openings. Plain, <= 110 characters per line. */
export const xpCopy = {
  tierLevel: (tier: string, level: number) => `${tier} · Level ${level}`,
  xpTotal: (xp: number) => `${xp} XP`,
  toNextLevel: (remaining: number, nextLevel: number) =>
    `${remaining} XP to Level ${nextLevel}`,
  tierProgressLabel: (nextLevel: number) =>
    `Progress to Level ${nextLevel} (training progress, not a chess rating)`,
  tierDisclaimer: "Training progress, not a chess rating.",
} as const;
