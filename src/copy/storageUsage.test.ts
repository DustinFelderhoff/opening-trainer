import { describe, expect, it } from "vitest";
import { formatBytes, storageUsageLine } from "./storageUsage";

describe("storage usage line", () => {
  it("formats sizes plainly", () => {
    expect(formatBytes(500)).toBe("1 KB");
    expect(formatBytes(300 * 1024)).toBe("300 KB");
    expect(formatBytes(3.2 * 1024 * 1024)).toBe("3.2 MB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
  });

  it("says what is known and nothing when nothing is", () => {
    expect(storageUsageLine(3.2 * 1024 * 1024, 2048 * 1024 * 1024, 412)).toBe(
      "Stored on this device: 3.2 MB of 2048 MB. 412 recent activity records.",
    );
    expect(storageUsageLine(1024 * 1024, null, 1)).toBe("Stored on this device: 1.0 MB. 1 recent activity record.");
    expect(storageUsageLine(null, null, 0)).toBe("0 recent activity records.");
    expect(storageUsageLine(null, null, null)).toBeNull();
  });

  it("stays short and plain", () => {
    const line = storageUsageLine(12 * 1024 * 1024, 50000 * 1024 * 1024, 20000)!;
    expect(line.length).toBeLessThanOrEqual(110);
    expect(line).not.toMatch(/engine|stockfish|\bcp\b|\beval|\bdepth\b|\[CONFIRM/i);
  });
});
