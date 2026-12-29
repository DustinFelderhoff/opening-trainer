import { useEffect, useState } from "react";
import { formatBytes, storageUsageLine } from "../copy/storageUsage";

/** One quiet line in Settings: what the app stores on this device. Renders nothing if unknown. */
export function StorageUsage() {
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      let used: number | null = null;
      let quota: number | null = null;
      try {
        const estimate = await navigator.storage?.estimate?.();
        if (estimate && typeof estimate.usage === "number") used = estimate.usage;
        if (estimate && typeof estimate.quota === "number") quota = estimate.quota;
      } catch {
        // Storage estimate is optional.
      }
      let events: number | null = null;
      try {
        events = await import("../lib/activity/store").then((module) => module.countEvents());
      } catch {
        // Activity count is optional.
      }
      if (live) setLine(storageUsageLine(used, quota, events));
    })();
    return () => {
      live = false;
    };
  }, []);

  if (!line) return null;
  return (
    <p className="mt-2 text-sm text-ink-soft" data-testid="storage-usage">
      {line}
    </p>
  );
}

export { formatBytes };
