import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  ReviewMeter,
  handleReviewMeterKey,
  meterStepFromClientX,
  type ReviewMeterProps,
} from "./ReviewMeter";

const { iconButtons } = vi.hoisted(() => ({
  iconButtons: [] as Record<string, unknown>[],
}));

vi.mock("./ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ui")>();
  return {
    ...actual,
    IconButton: (props: ComponentProps<typeof actual.IconButton>) => {
      iconButtons.push(props as unknown as Record<string, unknown>);
      return actual.IconButton(props);
    },
  };
});

function renderMeter(overrides: Partial<ReviewMeterProps> = {}) {
  iconButtons.length = 0;
  const props: ReviewMeterProps = {
    points: [
      { winPctWhite: 52 },
      { winPctWhite: 60 },
      { winPctWhite: null },
      { winPctWhite: 40 },
    ],
    step: 1,
    onSeek: vi.fn(),
    valueText: (step) => `value-${step}`,
    keyPlies: [1, 3],
    dangerPlies: [3],
    keyCount: "1/2",
    onPrevMistake: vi.fn(),
    prevDisabled: false,
    ...overrides,
  };
  const out = renderToStaticMarkup(<ReviewMeter {...props} />);
  return { out, props };
}

describe("ReviewMeter", () => {
  it("renders one labelled slider with min/max/now/valuetext and no progressbar/img", () => {
    const { out } = renderMeter();
    expect(out.match(/role="slider"/g)).toHaveLength(1);
    expect(out).toContain('tabindex="0"');
    expect(out).toContain('aria-label="Evaluation graph — jump to move"');
    expect(out).toContain('aria-valuemin="0"');
    expect(out).toContain('aria-valuemax="3"');
    expect(out).toContain('aria-valuenow="1"');
    expect(out).toContain('aria-valuetext="value-1"');
    expect(out).not.toContain('role="progressbar"');
    expect(out).not.toContain('role="img"');
    expect(out).toContain("h-11");
    expect(out).toContain("touch-none");
    expect(out).toContain("width:60%");
    expect(out).toContain("bg-ink");
    expect(out).toContain("bg-sage");
    expect(out).not.toContain("text-xs");
    expect(out).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    expect(out).not.toContain("rgba(");
  });

  it("renders the Previous mistake button and key count", () => {
    const { out, props } = renderMeter();
    expect(out).toContain('aria-label="Previous mistake"');
    expect(out).toContain("1/2");
    expect(iconButtons).toHaveLength(1);
    expect(iconButtons[0]["aria-label"]).toBe("Previous mistake");
    expect(iconButtons[0].variant).toBe("secondary");
    expect(iconButtons[0].disabled).toBe(false);
    (iconButtons[0].onClick as () => void)();
    expect(props.onPrevMistake).toHaveBeenCalledTimes(1);

    const disabled = renderMeter({ prevDisabled: true, keyCount: "0/0" });
    expect(iconButtons[0].disabled).toBe(true);
    expect(disabled.out).toContain('disabled=""');
    expect(disabled.out).toContain("0/0");
  });

  it("breaks the line at null points, plots ticks with danger/accent tones and a cursor", () => {
    const { out } = renderMeter();
    expect(out.match(/<polyline/g)).toHaveLength(1);
    const polyline = out.match(/<polyline points="([^"]+)"/)?.[1] ?? "";
    expect(polyline).toContain("0.0,14.4");
    expect(polyline).toContain("33.3,12.0");
    expect(polyline).not.toContain("66.7");
    expect(out).toContain('stroke="var(--color-brick)"');
    expect(out.match(/stroke="var\(--color-amber\)"/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(out).toContain('stroke="var(--color-sage-deep)"');
    expect(out).toContain('fill-opacity="0.18"');
    // Cursor sits at step 1 (x = 33.3).
    expect(out).toMatch(/x1="33.3" y1="0" x2="33.3" y2="30"/);
  });

  it("uses 50/50 when the current point has no eval", () => {
    const { out } = renderMeter({ step: 2, keyCount: "1/2" });
    expect(out).toContain("width:50%");
    expect(out).toContain('aria-valuenow="2"');
    expect(out).toContain('aria-valuetext="value-2"');
    expect(out).toContain("text-body");
    expect(out).not.toContain("text-xs");
  });

  it("handles pointer positions and slider keys with a single preventDefault", () => {
    expect(meterStepFromClientX(10, 10, 300, 6)).toBe(0);
    expect(meterStepFromClientX(160, 10, 300, 6)).toBe(3);
    expect(meterStepFromClientX(310, 10, 300, 6)).toBe(6);
    expect(meterStepFromClientX(-50, 10, 300, 6)).toBe(0);
    expect(meterStepFromClientX(999, 10, 300, 6)).toBe(6);
    expect(meterStepFromClientX(50, 10, 0, 6)).toBe(0);
    expect(meterStepFromClientX(50, 10, 300, 0)).toBe(0);

    const onSeek = vi.fn();
    const back = { key: "ArrowLeft", preventDefault: vi.fn() };
    expect(handleReviewMeterKey(back, 2, 4, onSeek)).toBe(true);
    expect(back.preventDefault).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenLastCalledWith(1);

    const forward = { key: "ArrowRight", preventDefault: vi.fn() };
    expect(handleReviewMeterKey(forward, 4, 4, onSeek)).toBe(true);
    expect(forward.preventDefault).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenLastCalledWith(4);

    const home = { key: "Home", preventDefault: vi.fn() };
    expect(handleReviewMeterKey(home, 3, 4, onSeek)).toBe(true);
    expect(home.preventDefault).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenLastCalledWith(0);

    const end = { key: "End", preventDefault: vi.fn() };
    expect(handleReviewMeterKey(end, 0, 4, onSeek)).toBe(true);
    expect(end.preventDefault).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenLastCalledWith(4);

    const ignored = { key: "a", preventDefault: vi.fn() };
    expect(handleReviewMeterKey(ignored, 1, 4, onSeek)).toBe(false);
    expect(ignored.preventDefault).not.toHaveBeenCalled();
  });
});
