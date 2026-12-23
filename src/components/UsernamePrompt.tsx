import { useState } from "react";
import { normalizeChesscomUsername } from "../lib/profile";
import { Button } from "./ui";
import { UsernameField } from "./UsernameField";

export interface UsernamePromptProps {
  onSave: (username: string) => Promise<void>;
  onDismiss: () => void;
}

export function UsernamePrompt({ onSave, onDismiss }: UsernamePromptProps) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const normalized = normalizeChesscomUsername(value);
    if (!normalized) {
      setError("Use 3–25 letters, digits, underscores or hyphens.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onSave(normalized);
    } catch {
      setError("Could not save the Chess.com username on this device.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-username-prompt
      role="group"
      aria-labelledby="username-prompt-title"
      className="rounded-xl bg-paper px-3 py-2"
    >
      <p
        id="username-prompt-title"
        className="text-sm font-semibold text-ink"
      >
        Save your Chess.com username on this device?
      </p>
      <UsernameField
        value={value}
        onChange={(next) => {
          setValue(next);
          if (error) setError(null);
        }}
        onSave={save}
        busy={busy}
        error={error}
        submitLabel="Save"
        inputId="username-prompt-input"
        errorId="username-prompt-error"
        className="mt-2"
        rowClassName="flex flex-wrap items-center gap-2"
        secondaryAction={
          <Button
            variant="secondary"
            disabled={busy}
            onClick={onDismiss}
          >
            Not now
          </Button>
        }
      />
    </div>
  );
}
