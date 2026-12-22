import { describe, expect, it } from "vitest";
import {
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
