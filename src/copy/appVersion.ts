/** User-facing version and update wording (plain text, every line under 110 characters). */
export const appVersionCopy = {
  checking: "Checking…",
  current: (version: string) => `You're on v${version} (latest)`,
  ready: (version: string) => `v${version} is ready. Restart to use it`,
  offline: "Couldn't check (offline)",
  updated: (version: string) => `Updated to v${version}`,
};

/** Next release in the v0.N scheme: N counts deploys. */
export function nextAppVersion(version: string): string {
  const match = /^(\d+)\.(\d+)$/.exec(version);
  if (!match) return version;
  return `${match[1]}.${Number(match[2]) + 1}`;
}
