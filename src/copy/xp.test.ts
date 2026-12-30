import { describe, expect, it } from "vitest";
import { xpCopy } from "./xp";
import { xpSettingsCopy } from "./xpSettings";

describe("xp copy", () => {
  it("keeps every visible line plain and at most 110 characters", () => {
    const lines: string[] = [
      xpCopy.tierLevel("Knight", 7),
      xpCopy.xpTotal(123_456),
      xpCopy.toNextLevel(12_345, 20),
      xpCopy.tierProgressLabel(20),
      xpCopy.tierDisclaimer,
      xpSettingsCopy.settingsNote,
      xpSettingsCopy.dailyGoal(10),
      xpSettingsCopy.dailyGoalNote,
      xpSettingsCopy.xpBySourceHeading,
      xpSettingsCopy.sourcePositions,
      xpSettingsCopy.sourceAccuracy,
      xpSettingsCopy.sourceMilestones,
      xpSettingsCopy.sourceDailyGoal,
      xpSettingsCopy.sourceReviews,
      xpSettingsCopy.sourceMastery,
      xpSettingsCopy.sourcePuzzles,
      xpSettingsCopy.sourceStreak,
      xpSettingsCopy.sourcePotd,
      xpSettingsCopy.creditTitle,
      xpSettingsCopy.creditLinkLabel,
      xpSettingsCopy.creditBody,
    ];
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(110);
      expect(line).not.toMatch(/\b(engine|stockfish|depth|weekly recap|speed bonus)\b/i);
    }
    expect(xpCopy.tierLevel("Knight", 7)).toBe("Knight · Level 7");
    expect(xpSettingsCopy.dailyGoal(10)).toBe("Daily goal: 10 positions");
  });
});
