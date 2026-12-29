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

function renderSettings() {
  return renderToStaticMarkup(
    <SettingsScreen
      progress={emptyProgress()}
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
    // Play on: Easy 1500 default / Hard 1900 via SegmentedControl.
    expect(out).toContain('aria-label="Play on strength"');
    expect(out).toContain(">Easy<");
    expect(out).toContain(">1500<");
    expect(out).toContain(">Hard<");
    expect(out).toContain(">1900<");
    // Existing pinned next action unchanged.
    expect(out).toContain('aria-label="Settings next step"');
    expect(out).toContain(">Done<");
    expect(out).not.toMatch(/Engine:/i);
  });
});
