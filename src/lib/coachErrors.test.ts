import { describe, expect, it } from "vitest";
import {
  coachOutcomeTone,
  fetchErrorOutcome,
  fetchFailedMessage,
  offlineMessage,
} from "./coachErrors";

describe("fetchErrorOutcome", () => {
  it("reports offline only when the browser is truly offline", () => {
    expect(fetchErrorOutcome("offline", true)).toEqual({
      code: "offline",
      message: offlineMessage(),
    });
    expect(fetchErrorOutcome("network", false)).toEqual({
      code: "offline",
      message: offlineMessage(),
    });
  });

  it("reports a truthful fetch failure for a network error while online", () => {
    expect(fetchErrorOutcome("network", true)).toEqual({
      code: "fetch",
      message: fetchFailedMessage(),
    });
    expect(fetchErrorOutcome("other", true)).toEqual({
      code: "fetch",
      message: fetchFailedMessage(),
    });
  });
});

describe("coachOutcomeTone", () => {
  it("renders cancel as neutral info, success as success and errors as danger", () => {
    expect(coachOutcomeTone("cancelled")).toBe("info");
    expect(coachOutcomeTone("success")).toBe("success");
    expect(coachOutcomeTone("error")).toBe("danger");
    expect(coachOutcomeTone("cancelled", "boom")).toBe("danger");
    expect(coachOutcomeTone(null)).toBe("success");
  });
});
