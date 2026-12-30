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

import { PlayOnSettings } from "./PlayOnSettings";
import { maiaCopy } from "../copy/maia";

describe("PlayOnSettings", () => {
  it("renders the Play on card with Easy (1500) default, Hard (1900) and Human-like", () => {
    const out = renderToStaticMarkup(<PlayOnSettings />);
    expect(out).toContain("Play on");
    expect(out).toContain("<h2");
    expect(out).toContain("Your progress is not affected.");
    expect(out).toContain('role="radiogroup"');
    expect(out).toContain('aria-label="Play on strength"');
    const radios = out.match(/<button[^>]*role="radio"[^>]*>.*?<\/button>/g) ?? [];
    expect(radios).toHaveLength(3);
    expect(radios[0]).toContain('aria-checked="true"');
    expect(radios[0]).toContain("Easy");
    expect(radios[0]).toContain("1500");
    expect(radios[0]).toContain("min-h-11");
    expect(radios[1]).toContain('aria-checked="false"');
    expect(radios[1]).toContain("Hard");
    expect(radios[1]).toContain("1900");
    expect(radios[2]).toContain('aria-checked="false"');
    expect(radios[2]).toContain(maiaCopy.humanLabel);
    expect(radios[2]).toContain("1500");
    expect(out).not.toContain('role="switch"');
    expect(out).not.toContain('type="checkbox"');
    expect(out).not.toMatch(/role="status"|aria-live|role="alert"/);
    expect(out).not.toMatch(/Engine:|Stockfish/i);
    // The opt-in download is never started automatically.
    expect(out).not.toContain("Download human-like");
    expect(mocks.setMetaValue).not.toHaveBeenCalled();
  });
});
