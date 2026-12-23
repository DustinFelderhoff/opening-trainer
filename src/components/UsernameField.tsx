import type { KeyboardEvent, ReactNode } from "react";
import { Button } from "./ui";

export interface UsernameFieldProps {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void | Promise<void>;
  busy?: boolean;
  error?: string | null;
  status?: string | null;
  submitLabel?: string;
  busyLabel?: string;
  inputId?: string;
  errorId?: string;
  className?: string;
  rowClassName?: string;
  secondaryAction?: ReactNode;
}

export function usernameFieldKeyDown(
  key: string,
  preventDefault: () => void,
  submit: () => void,
) {
  if (key !== "Enter") return;
  preventDefault();
  submit();
}

/** Shared Chess.com username input + save + alerts for the Today prompt and Settings. */
export function UsernameField({
  value,
  onChange,
  onSave,
  busy = false,
  error = null,
  status = null,
  submitLabel = "Save username",
  busyLabel = "Saving…",
  inputId = "chesscom-username",
  errorId = "chesscom-username-error",
  className,
  rowClassName = "flex flex-col gap-2 min-[360px]:flex-row",
  secondaryAction,
}: UsernameFieldProps) {
  const submit = () => {
    if (!busy) void onSave();
  };

  return (
    <div className={className}>
      <div className={rowClassName}>
        <label className="min-w-0 flex-1">
          <span className="sr-only">Chess.com username</span>
          <input
            id={inputId}
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) =>
              usernameFieldKeyDown(
                event.key,
                () => event.preventDefault(),
                submit,
              )
            }
            aria-label="Chess.com username"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder="Chess.com username"
            autoComplete="off"
            className="min-h-12 w-full rounded-2xl border border-paper-deep bg-paper px-4 text-[15px] text-ink focus:border-amber"
          />
        </label>
        <Button variant="secondary" disabled={busy} onClick={submit}>
          {busy ? busyLabel : submitLabel}
        </Button>
        {secondaryAction}
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 rounded-xl border border-brick/20 bg-brick-soft px-3 py-2 text-sm text-brick"
        >
          {error}
        </p>
      )}
      {status && (
        <p role="status" aria-live="polite" className="mt-2 text-sm text-ink-soft">
          {status}
        </p>
      )}
    </div>
  );
}
