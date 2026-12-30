import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMetaValue: vi.fn().mockResolvedValue(undefined),
  setMetaValue: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../lib/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/storage")>();
  return {
    ...actual,
    getMetaValue: mocks.getMetaValue,
    setMetaValue: mocks.setMetaValue,
  };
});

import { emptyProgress } from "../lib/progress";
import { SettingsScreen } from "./SettingsScreen";

function renderSettings(progress = emptyProgress()) {
  return renderToStaticMarkup(
    <SettingsScreen
      progress={progress}
      coachPack={null}
      coachRun={{ running: false, text: "", percent: 0, result: null, error: null }}
      onAnalyseGames={() => {}}
      onCancelAnalysis={() => {}}
      onImportCoachPack={async () => {}}
      onDecodeCoachPackFile={async () => ({ ok: false, message: "bad" })}
      onReplaceProgress={async () => {}}
      onResetProgress={async () => {}}
      onSaveUsername={async () => {}}
      newLinesPerDay={5}
      onNewLinesPerDayChange={() => {}}
      onDone={() => {}}
    />,
  );
}

describe("SettingsScreen", () => {
  it("places the Explanations toggles and Play on strength together, with Done pinned", () => {
    const out = renderSettings();
    // Explanations: three switches, evaluation bar ON by default.
    const switches = out.match(/<button[^>]*role="switch"[^>]*>.*?<\/button>/g) ?? [];
    expect(switches).toHaveLength(3);
    expect(switches[2]).toContain("Evaluation bar");
    expect(switches[2]).toContain('aria-checked="true"');
    expect(out).toContain("Show the evaluation bar in Crush and Play on.");
    // Play on: Easy 1500 default / Hard 1900 / Human-like 1500 via SegmentedControl.
    expect(out).toContain('aria-label="Play on strength"');
    expect(out).toContain(">Easy<");
    expect(out).toContain(">1500<");
    expect(out).toContain(">Hard<");
    expect(out).toContain(">1900<");
    expect(out).toContain(">Human-like<");
    expect(out).toContain("Maia-2 human-like opponent");
    expect(out).toContain("CSSLab/maia2");
    expect(out).toContain("maia2-onnx");
    expect(out).toContain("onnxruntime-web");
    expect(out).toContain("maia/NOTICE");
    // Existing pinned next action unchanged.
    expect(out).toContain('aria-label="Settings next step"');
    expect(out).toContain(">Done<");
    expect(out).not.toMatch(/Engine:/i);
  });

  it("shows tier, level, XP sources, daily goal target and the PracticeXP credit", () => {
    const out = renderSettings();
    expect(out).toContain("Pawn · Level 0");
    expect(out).toContain("0 XP total");
    expect(out).toContain("120 XP to Level 1");
    expect(out).toContain("Positions");
    expect(out).toContain("Accuracy");
    expect(out).toContain("Milestones");
    expect(out).toContain("Daily goal");
    expect(out).toContain("Reviews");
    expect(out).toContain("Mastery");
    expect(out).toContain("Puzzles");
    expect(out).toContain("Streak");
    expect(out).toContain("Puzzle of the day");
    expect(out).toContain("Daily goal: 10 positions");
    expect(out).toContain("A target, not a cap");
    expect(out).toContain("PracticeXP");
    expect(out).toContain("MIT licence");
    expect(out).not.toMatch(/weekly recap|speed bonus/i);
  });

  it("recomputes the level from legacy XP under the new curve", () => {
    const progress = emptyProgress();
    progress.rewards = {
      ...progress.rewards!,
      xp: 53_600,
      xpBySource: { ...progress.rewards!.xpBySource, review: 53_600 },
    };
    const out = renderSettings(progress);
    expect(out).toContain("Rook · Level 19");
    expect(out).toContain("53600 XP total");
  });
});
