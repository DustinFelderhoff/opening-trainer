import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMetaValue: vi.fn(),
  setMetaValue: vi.fn(),
}));

vi.mock("../lib/storage", () => ({
  getMetaValue: mocks.getMetaValue,
  setMetaValue: mocks.setMetaValue,
}));

import { ExplainSettings } from "./ExplainSettings";

describe("ExplainSettings", () => {
  it("renders two toggle switches with the planned defaults", () => {
    const out = renderToStaticMarkup(<ExplainSettings />);
    expect(out).toContain("Explanations");
    expect(out).toContain("Your progress is not affected.");
    expect(out.match(/role="switch"/g)).toHaveLength(2);
    expect(out).toContain("Opening lessons");
    expect(out).toContain(
      "Show attacks and unprotected pieces during opening lessons.",
    );
    expect(out).toContain("Puzzles &amp; Crush");
    expect(out).toContain(
      "Show an idea before the move and threats after you answer.",
    );
    const switches = out.match(/<button[^>]*role="switch"[^>]*>.*?<\/button>/g) ?? [];
    expect(switches).toHaveLength(2);
    expect(switches[0]).toContain('aria-checked="true"');
    expect(switches[0]).toContain("Opening lessons");
    expect(switches[0]).toContain("min-h-11");
    expect(switches[1]).toContain('aria-checked="false"');
    expect(switches[1]).toContain("Puzzles &amp; Crush");
    expect(switches[1]).toContain("min-h-11");
    expect(out).not.toMatch(/Engine:/i);
    expect(out).not.toContain('type="checkbox"');
    expect(mocks.setMetaValue).not.toHaveBeenCalled();
  });
});
