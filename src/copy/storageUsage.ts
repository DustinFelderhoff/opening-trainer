/** Short, plain text for the storage line in Settings (110 characters or fewer). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return mb < 100 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

/**
 * "Stored on this device: 3.2 MB of 2 GB. 412 recent activity records."
 * Returns null when nothing is known, so the line is simply not shown.
 */
export function storageUsageLine(
  used: number | null,
  quota: number | null,
  events: number | null,
): string | null {
  const parts: string[] = [];
  if (used !== null) {
    parts.push(
      quota !== null && quota > 0
        ? `Stored on this device: ${formatBytes(used)} of ${formatBytes(quota)}.`
        : `Stored on this device: ${formatBytes(used)}.`,
    );
  }
  if (events !== null) {
    parts.push(`${events} recent activity ${events === 1 ? "record" : "records"}.`);
  }
  return parts.length ? parts.join(" ") : null;
}
