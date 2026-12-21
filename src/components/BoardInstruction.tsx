import type { ReactNode } from "react";

interface BoardInstructionProps {
  children: ReactNode;
  tone?: "calm" | "warning";
  announce?: boolean;
}

export function BoardInstruction({
  children,
  tone = "calm",
  announce = true,
}: BoardInstructionProps) {
  const warning = tone === "warning";
  return (
    <div
      className={`board-instruction flex items-start gap-2 rounded-2xl border px-3 py-2 text-sm leading-snug shadow-sm ${
        warning
          ? "border-brick/20 bg-brick-soft text-brick"
          : "border-paper-deep bg-card text-ink-soft"
      }`}
      role={announce ? "status" : undefined}
      aria-live={announce ? "polite" : undefined}
      aria-atomic={announce ? "true" : undefined}
      aria-hidden={announce ? undefined : "true"}
    >
      <span
        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
          warning ? "bg-brick" : "bg-amber"
        }`}
        aria-hidden="true"
      />
      <p>{children}</p>
    </div>
  );
}
