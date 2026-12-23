import { normalizeStoredChesscomUsername } from "./profile";
import { getMetaValue, setMetaValue } from "./storage";

/** Device-local meta key (never exported; cleared by clearProgress on reset). */
export const USERNAME_PROMPT_KEY = "chesscomPromptDismissed";

export function isUsernamePromptDismissed(value: unknown): boolean {
  return value === true;
}

export function shouldShowUsernamePrompt(
  username: string | null | undefined,
  dismissed: boolean,
): boolean {
  return !normalizeStoredChesscomUsername(username) && !dismissed;
}

export function loadUsernamePromptDismissed(): Promise<boolean> {
  return getMetaValue(USERNAME_PROMPT_KEY)
    .then(isUsernamePromptDismissed)
    .catch(() => false);
}

export function dismissUsernamePrompt(): Promise<void> {
  return setMetaValue(USERNAME_PROMPT_KEY, true);
}
