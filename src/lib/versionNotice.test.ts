import { describe, expect, it, vi } from "vitest";
import {
  LAST_SEEN_VERSION_KEY,
  resolveVersionNotice,
  takeVersionNotice,
} from "./versionNotice";
import { nextAppVersion } from "../copy/appVersion";

describe("resolveVersionNotice", () => {
  it("records the version silently on a fresh install", () => {
    expect(resolveVersionNotice(undefined, "0.40")).toEqual({
      notice: null,
      store: "0.40",
    });
  });

  it("shows the one-time line when the version changed, then records it", () => {
    expect(resolveVersionNotice("0.40", "0.41")).toEqual({
      notice: "Updated to v0.41",
      store: "0.41",
    });
  });

  it("does nothing when the version is unchanged", () => {
    expect(resolveVersionNotice("0.40", "0.40")).toEqual({
      notice: null,
      store: null,
    });
  });
});

describe("takeVersionNotice", () => {
  it("shows the line once and stores the new version", async () => {
    const write = vi.fn(async () => undefined);
    const read = vi.fn(async () => "0.40");
    expect(await takeVersionNotice("0.41", read, write)).toBe("Updated to v0.41");
    expect(read).toHaveBeenCalledWith(LAST_SEEN_VERSION_KEY);
    expect(write).toHaveBeenCalledWith(LAST_SEEN_VERSION_KEY, "0.41");

    const second = vi.fn(async () => "0.41");
    expect(await takeVersionNotice("0.41", second, write)).toBeNull();
  });

  it("returns null when meta storage fails", async () => {
    const read = vi.fn(async () => {
      throw new Error("no db");
    });
    expect(await takeVersionNotice("0.41", read)).toBeNull();
  });
});

describe("nextAppVersion", () => {
  it("steps v0.N to v0.(N+1)", () => {
    expect(nextAppVersion("0.40")).toBe("0.41");
    expect(nextAppVersion("0.9")).toBe("0.10");
  });
});
