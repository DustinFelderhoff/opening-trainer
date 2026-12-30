import { describe, expect, it, vi } from "vitest";
import { withTimeout } from "./moveTimeout";

describe("withTimeout", () => {
  it("returns the result and clears its timer", async () => {
    vi.useFakeTimers();
    try {
      await expect(withTimeout(async () => "e2e4", 1000)).resolves.toBe("e2e4");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects with TimeoutError when the work never resolves", async () => {
    vi.useFakeTimers();
    try {
      const promise = withTimeout(() => new Promise<string>(() => {}), 1000);
      const assertion = expect(promise).rejects.toMatchObject({ name: "TimeoutError" });
      await vi.advanceTimersByTimeAsync(1000);
      await assertion;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects with AbortError as soon as the caller aborts a stuck request", async () => {
    const controller = new AbortController();
    const promise = withTimeout(() => new Promise<string>(() => {}), 60_000, controller.signal);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });

  it("aborts the derived signal when the deadline passes", async () => {
    vi.useFakeTimers();
    try {
      let seen: AbortSignal | undefined;
      const promise = withTimeout<string>((signal) => {
        seen = signal;
        return new Promise<string>(() => {});
      }, 500);
      const assertion = expect(promise).rejects.toMatchObject({ name: "TimeoutError" });
      await vi.advanceTimersByTimeAsync(500);
      await assertion;
      expect(seen?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
