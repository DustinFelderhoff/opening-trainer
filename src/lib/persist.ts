const REQUESTED_KEY = "opening-trainer:persist-requested";

export interface PersistenceInfo {
  supported: boolean;
  persisted: boolean;
  requested: boolean;
}

let cached: Promise<PersistenceInfo> | null = null;

/**
 * Asks the browser to persist saved progress at most once (never nags on later
 * loads) and reports the current persisted status for Settings.
 */
export function ensurePersisted(): Promise<PersistenceInfo> {
  if (cached) return cached;
  cached = (async () => {
    const storage =
      typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage || typeof storage.persisted !== "function") {
      return { supported: false, persisted: false, requested: false };
    }
    let persisted = false;
    try {
      persisted = await storage.persisted();
    } catch {
      persisted = false;
    }
    if (persisted) {
      return { supported: true, persisted: true, requested: false };
    }
    let alreadyRequested = false;
    try {
      alreadyRequested =
        typeof localStorage !== "undefined" &&
        localStorage.getItem(REQUESTED_KEY) === "1";
    } catch {
      alreadyRequested = false;
    }
    if (alreadyRequested || typeof storage.persist !== "function") {
      return { supported: true, persisted: false, requested: alreadyRequested };
    }
    let granted = false;
    try {
      granted = await storage.persist();
    } catch {
      granted = false;
    }
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(REQUESTED_KEY, "1");
      }
    } catch {
      // Storage may be unavailable; the in-memory memo still prevents nagging.
    }
    if (granted) {
      try {
        persisted = await storage.persisted();
      } catch {
        persisted = granted;
      }
    }
    return { supported: true, persisted: granted || persisted, requested: true };
  })();
  return cached;
}

/** Test helper to reset the cached request promise. */
export function resetPersistCacheForTests(): void {
  cached = null;
}
