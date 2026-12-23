import { useState } from "react";
import { normalizeChesscomUsername } from "../lib/profile";
import { Button } from "./ui";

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
    <div data-username-prompt className="rounded-xl bg-paper px-3 py-2">
      <p className="text-sm font-semibold text-ink">
        Save your Chess.com username on this device?
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Chess.com username</span>
          <input
            type="text"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              if (error) setError(null);
            }}
            placeholder="Chess.com username"
            autoComplete="off"
            className="min-h-11 w-full rounded-xl border border-paper-deep bg-card px-3 text-base text-ink"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "username-prompt-error" : undefined}
          />
        </label>
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={onDismiss}
        >
          Not now
        </Button>
      </div>
      {error && (
        <p id="username-prompt-error" role="alert" className="mt-1 text-sm text-brick">
          {error}
        </p>
      )}
    </div>
  );
}
