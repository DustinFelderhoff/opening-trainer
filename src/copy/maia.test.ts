import { describe, expect, it } from "vitest";
import { maiaCopy, maiaCredits } from "./maia";

function allStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return [String(value(12, 42))];
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(allStrings);
  }
  return [];
}

describe("maia copy", () => {
  it("keeps every Play on string at 110 characters or less with plain wording", () => {
    const strings = allStrings(maiaCopy);
    expect(strings.length).toBeGreaterThan(8);
    for (const text of strings) {
      expect(text.length).toBeLessThanOrEqual(110);
      expect(text).not.toMatch(/engine|stockfish|onnx|\bmaia\b/i);
      expect(text).not.toContain("[CONFIRM");
    }
  });

  it("keeps the credit lines short and names the three MIT pieces", () => {
    const strings = allStrings(maiaCredits);
    for (const text of strings) expect(text.length).toBeLessThanOrEqual(110);
    const joined = strings.join(" ");
    expect(joined).toContain("Maia-2");
    expect(joined).toContain("CSSLab");
    expect(joined).toContain("maia2-onnx");
    expect(joined).toContain("onnxruntime-web");
    expect(joined).toContain("MIT");
  });
});
