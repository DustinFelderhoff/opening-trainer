import { describe, expect, it, vi } from "vitest";
import {
  createLearningStartController,
  learningStartCancelKey,
} from "./lib/learningStart";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("learning start guard", () => {
  it("keeps a pending start when only session or board-player state changes", async () => {
    const view = { kind: "tabs", tab: "today" };
    const before = learningStartCancelKey({
      view,
      session: null,
      boardPlayer: "none",
    });
    const after = learningStartCancelKey({
      view,
      session: { kind: "learn", queue: ["a"], index: 0, passed: 1, failed: 0, xp: 5 },
      boardPlayer: "solver",
    });
    expect(Object.is(before, after)).toBe(true);

    const controller = createLearningStartController();
    const pending = deferred<string>();
    const apply = vi.fn();
    controller.start(() => pending.promise, apply);
    // Simulate the [view] effect: only a changed cancel key triggers cancel().
    if (!Object.is(before, after)) controller.cancel();
    pending.resolve("next-line");
    await pending.promise;
    await Promise.resolve();
    expect(apply).toHaveBeenCalledWith("next-line");
  });

  it("discards a pending start when the view changes", async () => {
    const before = learningStartCancelKey({
      view: { kind: "tabs", tab: "today" },
      session: null,
      boardPlayer: "none",
    });
    const after = learningStartCancelKey({
      view: { kind: "tabs", tab: "puzzles" },
      session: null,
      boardPlayer: "none",
    });
    expect(Object.is(before, after)).toBe(false);

    const controller = createLearningStartController();
    const pending = deferred<string>();
    const apply = vi.fn();
    controller.start(() => pending.promise, apply);
    if (!Object.is(before, after)) controller.cancel();
    pending.resolve("next-line");
    await pending.promise;
    await Promise.resolve();
    expect(apply).not.toHaveBeenCalled();
  });
});
