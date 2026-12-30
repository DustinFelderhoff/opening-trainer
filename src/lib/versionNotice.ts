import { appVersionCopy } from "../copy/appVersion";
import { getMetaValue, setMetaValue } from "./storage";

export const LAST_SEEN_VERSION_KEY = "lastSeenVersion";

/**
 * Decides the one-time "Updated to vN" line from the stored last-seen version:
 * - no stored version (fresh install) -> record the current one, no notice
 * - same version -> nothing to do
 * - different version -> show the notice and record the new version
 */
export function resolveVersionNotice(
  lastSeen: unknown,
  current: string,
): { notice: string | null; store: string | null } {
  if (typeof lastSeen !== "string" || lastSeen.length === 0) {
    return { notice: null, store: current };
  }
  if (lastSeen === current) return { notice: null, store: null };
  return { notice: appVersionCopy.updated(current), store: current };
}

/** Reads the last-seen version from meta and updates it; best-effort. */
export async function takeVersionNotice(
  current: string,
  read: (key: string) => Promise<unknown> = getMetaValue,
  write: (key: string, value: unknown) => Promise<void> = setMetaValue,
): Promise<string | null> {
  try {
    const lastSeen = await read(LAST_SEEN_VERSION_KEY);
    const result = resolveVersionNotice(lastSeen, current);
    if (result.store !== null) {
      await write(LAST_SEEN_VERSION_KEY, result.store);
    }
    return result.notice;
  } catch {
    return null;
  }
}
