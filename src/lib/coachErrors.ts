/** User-facing coach messages shared by the UI and the analysis runner. */
export class CoachCancelledError extends Error {
  constructor() {
    super("Analysis cancelled. Nothing was changed.");
    this.name = "CoachCancelledError";
  }
}

export class CoachRunError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CoachRunError";
    this.code = code;
  }
}

export function offlineMessage(): string {
  return "You're offline. Connect to the internet to download your games from Chess.com.";
}

export function unknownUserMessage(username: string): string {
  return `Chess.com has no public user named "${username}". Check the spelling in Settings.`;
}

export function noGamesMessage(username: string): string {
  return `No standard Chess.com games were found for "${username}".`;
}

export function fetchFailedMessage(): string {
  return "Couldn't download games from Chess.com right now. Check your connection and try again.";
}

export function workerFailedMessage(): string {
  return "Analysis stopped unexpectedly. Your saved data is unchanged.";
}

export function cancelledMessage(): string {
  return "Analysis cancelled. Nothing was changed.";
}

export type CoachOutcome = "cancelled" | "success" | "error";

/** Alert tone for a finished coach run; cancel is neutral info, never danger. */
export function coachOutcomeTone(
  outcome: CoachOutcome | null | undefined,
  error?: string | null,
): "info" | "success" | "danger" {
  if (error || outcome === "error") return "danger";
  return outcome === "cancelled" ? "info" : "success";
}

/** Maps a fetch failure code to the user-facing message; offline only when truly offline. */
export function fetchErrorOutcome(
  code: string,
  onLine: boolean,
): { code: "offline" | "fetch"; message: string } {
  if (code === "offline" || (code === "network" && !onLine)) {
    return { code: "offline", message: offlineMessage() };
  }
  return { code: "fetch", message: fetchFailedMessage() };
}
