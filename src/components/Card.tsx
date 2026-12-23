import type { ReactNode } from "react";

export interface CardProps {
  padding?: "none" | "sm" | "md";
  className?: string;
  children: ReactNode;
}

export function Card({
  padding = "none",
  className,
  children,
}: CardProps) {
  return (
    <section
      className={`overflow-hidden rounded-3xl border border-paper-deep bg-card shadow-sm${
        padding === "sm" ? " p-4" : padding === "md" ? " p-6" : ""
      }${className ? ` ${className}` : ""}`}
    >
      {children}
    </section>
  );
}
