import {
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { ChevronDownIcon, ChevronLeftIcon, LotusIcon } from "./Icons";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "danger"
  | "danger-outline";
export type ButtonSize = "md" | "sm";

const BUTTON_BASE =
  "inline-flex items-center justify-center font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: "min-h-12 rounded-panel px-4 text-row",
  sm: "min-h-11 rounded-control px-3 text-body",
};

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-pine text-white hover:bg-pine-light active:scale-[0.99]",
  secondary: "border border-paper-deep bg-paper text-ink hover:bg-paper-deep",
  ghost: "text-ink-soft hover:text-ink",
  danger: "bg-brick text-white hover:bg-brick/90",
  "danger-outline":
    "border border-brick/30 bg-brick-soft text-brick-text hover:bg-brick/10",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  stacked?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}

export function Button({
  variant = "secondary",
  size = "md",
  block = false,
  stacked = false,
  icon,
  iconRight,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${BUTTON_BASE} ${stacked ? "flex-col gap-0.5" : "gap-2"} ${BUTTON_SIZES[size]} ${BUTTON_VARIANTS[variant]}${block ? " w-full" : ""}${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {icon}
      {children}
      {iconRight}
    </button>
  );
}

const ICON_BUTTON_BASE =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const ICON_BUTTON_VARIANTS = {
  ghost: "text-ink-soft hover:bg-paper hover:text-ink",
  secondary: "border border-paper-deep bg-card text-ink hover:bg-paper",
} as const;

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  "aria-label": string;
  variant?: "ghost" | "secondary";
  children: ReactNode;
}

export function IconButton({
  variant = "ghost",
  className,
  children,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={`${ICON_BUTTON_BASE} ${ICON_BUTTON_VARIANTS[variant]}${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface BackButtonProps {
  label: string;
  onClick: () => void;
  className?: string;
}

export function BackButton({ label, onClick, className }: BackButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`-ml-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-control px-2 pr-3 text-body font-semibold text-ink-soft transition-colors hover:text-ink${className ? ` ${className}` : ""}`}
    >
      <ChevronLeftIcon className="h-5 w-5" aria-hidden="true" />
      {label}
    </button>
  );
}

export interface ProgressBarProps {
  value: number;
  max: number;
  label: string;
  tone?: "accent" | "success";
  size?: "md" | "sm";
  className?: string;
}

export function ProgressBar({
  value,
  max,
  label,
  tone = "accent",
  size = "md",
  className,
}: ProgressBarProps) {
  if (max <= 0) return null;
  const clamped = Math.max(0, Math.min(value, max));
  const percent = Math.round((clamped / max) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
      className={`${size === "sm" ? "h-1.5" : "h-2"} overflow-hidden rounded-full bg-sand${className ? ` ${className}` : ""}`}
    >
      <div
        className={`h-full rounded-full transition-[width] ${tone === "success" ? "bg-pine" : "bg-amber"}`}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export interface StatusLineProps {
  tone?: "muted" | "warning" | "success";
  children: ReactNode;
  className?: string;
  "data-threat-caption"?: string;
}

export function StatusLine({
  tone = "muted",
  children,
  className,
  ...rest
}: StatusLineProps) {
  return (
    <p
      data-status-line={tone}
      {...rest}
      className={`min-w-0 break-words text-body leading-snug [overflow-wrap:anywhere] ${
        tone === "muted"
          ? "text-ink-soft"
          : `font-semibold ${
              tone === "warning" ? "text-brick-text" : "text-pine-text"
            }`
      }${className ? ` ${className}` : ""}`}
    >
      {children}
    </p>
  );
}

export interface CoachBubbleProps {
  heading: ReactNode;
  side?: "white" | "black";
  tone?: "muted" | "warning" | "success";
  badge?: ReactNode;
  children?: ReactNode;
  note?: { text: string; tone?: "muted" | "success" };
  tall?: boolean;
  action?: ReactNode;
}

export function CoachBubble({
  heading,
  side,
  tone = "muted",
  badge,
  children,
  note,
  tall = false,
  action,
}: CoachBubbleProps) {
  const height = tall ? "h-28" : "h-20";
  return (
    <div data-coach-bubble={tone} className={`flex ${height} min-w-0 max-w-full shrink-0 items-start gap-2`}>
      <span
        aria-hidden="true"
        className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper-deep text-pine-text"
      >
        <LotusIcon className="h-5 w-5" />
      </span>
      <div
        className={`flex ${height} min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-x-clip rounded-panel border px-3 py-1.5 ${
          tone === "success"
            ? "border-sage-deep bg-sage/70"
            : tone === "warning"
              ? "border-brick/30 bg-card"
              : "border-paper-deep bg-card"
        }`}
      >
        <p
          data-coach-heading
          className="flex min-w-0 shrink-0 items-center gap-1.5 text-row font-bold leading-snug text-ink"
        >
          {side ? (
            <span
              aria-hidden="true"
              className={`h-3.5 w-3.5 rounded-sm border-2 ${
                side === "white"
                  ? "border-ink bg-ink"
                  : "border-ink-soft bg-card"
              }`}
            />
          ) : null}
          <span className="min-w-0 truncate">{heading}</span>
          {badge ? (
            <span className="ml-auto min-w-0 max-w-[45%] shrink">{badge}</span>
          ) : null}
        </p>
        <div
          role="region"
          aria-label="Coach"
          tabIndex={0}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto break-words [overflow-wrap:anywhere]"
        >
          {children ? <StatusLine tone={tone}>{children}</StatusLine> : null}
          {note ? (
            <p
              className={`text-body leading-snug ${
                note.tone === "success"
                  ? "font-semibold text-pine-text"
                  : "text-ink-soft"
              }`}
            >
              {note.text}
            </p>
          ) : null}
          {action ? <div className="mt-1 shrink-0">{action}</div> : null}
        </div>
      </div>
    </div>
  );
}

export function PracticeActionBar({
  columns = 3,
  children,
  className,
}: {
  columns?: 2 | 3;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Practice actions"
      data-practice-actions
      className={`grid h-12 shrink-0 gap-2 ${
        columns === 2 ? "grid-cols-2" : "grid-cols-3"
      }${className ? ` ${className}` : ""}`}
    >
      {children}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  inline = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  /** Sits in a small row (such as the practice meter): label and switch side by side, no stretching. */
  inline?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      data-toggle={inline ? "inline" : "row"}
      className={
        inline
          ? "flex h-11 shrink-0 items-center gap-2 rounded-control text-body font-semibold text-ink transition-colors hover:bg-paper"
          : "flex min-h-12 w-full items-center justify-between gap-3 rounded-control text-body font-semibold text-ink transition-colors hover:bg-paper"
      }
    >
      <span className="flex min-w-0 flex-1 flex-col text-left">
        {label}
        {description ? (
          <span className="font-normal text-ink-soft">{description}</span>
        ) : null}
      </span>
      {/* Same construction as the shadcn/Radix switch: a flex track centres the thumb,
          which only slides sideways (no absolute positioning, so it can never drift). */}
      <span
        aria-hidden="true"
        className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 ring-1 ring-inset transition-colors ${
          checked
            ? "bg-pine-light ring-pine-light"
            : "bg-ink-soft/60 ring-ink-soft"
        }`}
      >
        <span
          className={`block h-5 w-5 rounded-full bg-ink transition-transform ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}

export interface PracticeShellProps {
  back: { label: string; onClick: () => void };
  title: string;
  coach: CoachBubbleProps;
  meter:
    | {
        value: number;
        max: number;
        label: string;
        count?: string;
        trailing?: ReactNode;
        node?: undefined;
      }
    | { node: ReactNode; label: string };
  actions: ReactNode;
  actionColumns?: 2 | 3;
  children: ReactNode;
}

export function PracticeShell({
  back,
  title,
  coach,
  meter,
  actions,
  actionColumns = 3,
  children,
}: PracticeShellProps) {
  const customMeter = "node" in meter && meter.node !== undefined;
  return (
    <>
      <PlayerHeader
        layout="compact"
        centerTitle
        back={back}
        title={title}
      />
      <CoachBubble {...coach} />
      <div className="puzzle-board-area">{children}</div>
      {customMeter ? (
        <div
          data-practice-meter
          role="group"
          aria-label={meter.label}
          className="flex h-11 shrink-0 items-center gap-3"
        >
          {meter.node}
        </div>
      ) : (
        <div
          data-practice-meter
          className="flex h-11 shrink-0 items-center gap-3"
        >
          {(() => {
            const progress = meter as Extract<
              PracticeShellProps["meter"],
              { value: number }
            >;
            return (
              <>
                <ProgressBar
                  value={progress.value}
                  max={Math.max(1, progress.max)}
                  label={progress.label}
                  size="sm"
                  className="min-w-0 flex-1"
                />
                {progress.count ? (
                  <span
                    data-practice-count
                    className="shrink-0 text-body font-semibold tabular-nums text-ink"
                  >
                    {progress.count}
                  </span>
                ) : null}
                {progress.trailing}
              </>
            );
          })()}
        </div>
      )}
      <PracticeActionBar columns={actionColumns}>{actions}</PracticeActionBar>
    </>
  );
}

export interface EyebrowProps {
  children: ReactNode;
  as?: "p" | "span" | "div";
  tone?: "muted" | "accent";
  id?: string;
  className?: string;
}

export function Eyebrow({
  children,
  as: Tag = "p",
  tone = "muted",
  id,
  className,
}: EyebrowProps) {
  return (
    <Tag
      id={id}
      className={`text-body font-bold uppercase tracking-[0.14em] ${tone === "accent" ? "text-amber-text" : "text-ink-soft"}${className ? ` ${className}` : ""}`}
    >
      {children}
    </Tag>
  );
}

export type AlertTone = "info" | "success" | "warning" | "danger";

const ALERT_TONES: Record<AlertTone, string> = {
  info: "border-paper-deep bg-card text-ink shadow-sm",
  success: "border-sage-deep bg-sage/70 text-pine-text",
  warning: "border-amber/25 bg-amber-soft text-ink",
  danger: "border-brick/20 bg-brick-soft text-brick-text",
};

export interface AlertProps {
  tone: AlertTone;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Alert({
  tone,
  title,
  children,
  action,
  className,
}: AlertProps) {
  const isAlert = tone === "danger" || tone === "warning";
  return (
    <div
      role={isAlert ? "alert" : "status"}
      aria-live={isAlert ? "assertive" : "polite"}
      className={`rounded-panel border px-4 py-3 text-body leading-relaxed ${ALERT_TONES[tone]}${className ? ` ${className}` : ""}`}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      <div>{children}</div>
      {action ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}

export interface ScreenHeaderProps {
  title: string;
  eyebrow?: ReactNode;
  eyebrowRight?: ReactNode;
  subtitle?: ReactNode;
  back?: { label: string; onClick: () => void };
  topRight?: ReactNode;
  className?: string;
}

export function ScreenHeader({
  title,
  eyebrow,
  eyebrowRight,
  subtitle,
  back,
  topRight,
  className,
}: ScreenHeaderProps) {
  const hasTopRow = Boolean(back || topRight);
  return (
    <header className={className}>
      {hasTopRow && (
        <div className="flex items-center justify-between gap-2">
          {back ? <BackButton {...back} /> : <span />}
          {topRight}
        </div>
      )}
      {(eyebrow || eyebrowRight) && (
        <div
          className={`flex flex-wrap items-baseline justify-between gap-2 ${hasTopRow ? "mt-2" : ""}`}
        >
          {eyebrow ? <Eyebrow tone="accent">{eyebrow}</Eyebrow> : <span />}
          {eyebrowRight}
        </div>
      )}
      <h1
        className={`${hasTopRow ? "mt-1" : "mt-0.5"} font-display text-title font-semibold leading-tight text-ink`}
      >
        {title}
      </h1>
      {subtitle ? (
        <p className="mt-1 text-body leading-relaxed text-ink-soft">{subtitle}</p>
      ) : null}
    </header>
  );
}

export interface PlayerHeaderProps {
  title: string;
  hideTitle?: boolean;
  eyebrow?: ReactNode;
  back?: { label: string; onClick: () => void };
  right?: ReactNode;
  meta?: ReactNode;
  caption?: ReactNode;
  belowBack?: ReactNode;
  layout?: "stacked" | "compact";
  centerTitle?: boolean;
  className?: string;
}

export function PlayerHeader({
  title,
  hideTitle = false,
  eyebrow,
  back,
  right,
  meta,
  caption,
  belowBack,
  layout = "stacked",
  centerTitle = false,
  className,
}: PlayerHeaderProps) {
  if (layout === "compact") {
    const body = (
      <div
        className={
          centerTitle
            ? "min-w-0 max-w-full text-center"
            : "min-w-0 flex-1"
        }
      >
        <h1
          className={`truncate font-display text-section font-semibold leading-tight text-ink${centerTitle ? " pointer-events-none" : ""}${hideTitle ? " sr-only" : ""}`}
        >
          {title}
        </h1>
        {caption ? (
          <p className="truncate text-body leading-tight text-ink-soft">
            {caption}
          </p>
        ) : null}
        {meta ? (
          <p className="truncate text-body leading-tight text-ink-soft">{meta}</p>
        ) : null}
      </div>
    );
    return centerTitle ? (
      <header
        className={`grid min-h-12 shrink-0 grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-2${className ? ` ${className}` : ""}`}
      >
        <div className="flex min-w-0 items-center">
          {back && <BackButton {...back} />}
        </div>
        {body}
        <div className="flex min-w-0 items-center justify-end">{right}</div>
      </header>
    ) : (
      <header
        className={`flex min-h-12 shrink-0 items-center gap-2${className ? ` ${className}` : ""}`}
      >
        {back && <BackButton {...back} />}
        {body}
        {right}
      </header>
    );
  }
  return (
    <header className={className}>
      {(back || right) && (
        <div className="flex items-center justify-between gap-2">
          {back ? <BackButton {...back} /> : <span />}
          {right}
        </div>
      )}
      {belowBack}
      {eyebrow && (back || right || belowBack) ? (
        <div className="mt-3">
          <Eyebrow tone="accent">{eyebrow}</Eyebrow>
        </div>
      ) : eyebrow ? (
        <Eyebrow tone="accent">{eyebrow}</Eyebrow>
      ) : null}
      {hideTitle ? (
        <h1 className="sr-only font-display text-section font-semibold">
          {title}
        </h1>
      ) : (
        <h1 className="mt-1 font-display text-section font-semibold leading-tight text-ink">
          {title}
        </h1>
      )}
      {caption ? (
        <p className="mt-1 text-body leading-tight text-ink-soft">{caption}</p>
      ) : null}
      {meta ? <div className="mt-2 text-body text-ink-soft">{meta}</div> : null}
    </header>
  );
}

export interface StickyNextProps {
  label?: string;
  children: ReactNode;
  className?: string;
}

/** Marks the in-place primary action the pinned bar duplicates. */
export const STICKY_NEXT_ANCHOR_ATTR = "data-sticky-next-anchor";

export function StickyNext({
  label = "Next step",
  children,
  className,
}: StickyNextProps) {
  // Hide the pinned duplicate while the card's own primary action is on screen.
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (typeof document === "undefined" || typeof IntersectionObserver === "undefined") {
      return;
    }
    let current: Element | null = null;
    let observer: IntersectionObserver | null = null;
    const attach = () => {
      const anchor = document.querySelector(`[${STICKY_NEXT_ANCHOR_ATTR}]`);
      if (anchor === current) return;
      observer?.disconnect();
      observer = null;
      current = anchor;
      if (!anchor) {
        setCovered(false);
        return;
      }
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (entry) setCovered(entry.isIntersecting);
        },
        { threshold: 0.5 },
      );
      observer.observe(anchor);
    };
    attach();
    const mutation =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(attach)
        : null;
    mutation?.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [STICKY_NEXT_ANCHOR_ATTR],
    });
    return () => {
      mutation?.disconnect();
      observer?.disconnect();
    };
  }, []);
  return (
    <div
      className={`sticky-next${className ? ` ${className}` : ""}`}
      role="region"
      aria-label={label}
      hidden={covered || undefined}
    >
      <div className="mx-auto w-full max-w-xl">{children}</div>
    </div>
  );
}

export interface DisclosureProps {
  id?: string;
  open: boolean;
  onToggle: () => void;
  disabled?: boolean;
  disabledHint?: string;
  trigger: ReactNode;
  variant?: "row" | "button";
  children: ReactNode;
}

export function Disclosure({
  id,
  open,
  onToggle,
  disabled = false,
  disabledHint,
  trigger,
  variant = "row",
  children,
}: DisclosureProps) {
  const generatedId = useId();
  const panelId = id ?? generatedId;
  const hintId = `${panelId}-hint`;
  const hint = disabled ? disabledHint : undefined;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-disabled={disabled || undefined}
        aria-describedby={hint ? hintId : undefined}
        onClick={disabled ? undefined : onToggle}
        className={
          variant === "row"
            ? `flex min-h-11 w-full items-center justify-between gap-2 text-left transition-colors${
                disabled ? "" : " hover:bg-paper/60"
              }`
            : `flex min-h-11 w-full items-center justify-between gap-2 rounded-panel border border-paper-deep bg-card px-3 text-left text-sm font-semibold text-ink transition-colors${
                disabled ? "" : " hover:bg-paper"
              }`
        }
      >
        <span className="min-w-0 flex-1">{trigger}</span>
        <ChevronDownIcon
          className={`h-5 w-5 shrink-0 text-ink-soft transition-transform ${
            open ? "rotate-180" : "-rotate-90"
          }`}
          aria-hidden="true"
        />
      </button>
      {hint && (
        <span id={hintId} className="sr-only">
          {hint}
        </span>
      )}
      <div id={panelId} hidden={!open}>
        {children}
      </div>
    </>
  );
}

export type PillTone = "neutral" | "success" | "accent" | "warning" | "danger";

const PILL_TONES: Record<PillTone, string> = {
  neutral: "bg-sand text-ink-soft",
  success: "bg-sage text-pine-text",
  accent: "bg-amber text-white",
  warning: "bg-amber-soft text-amber-text",
  danger: "bg-brick-soft text-brick-text",
};

export interface PillProps {
  tone?: PillTone;
  uppercase?: boolean;
  children: ReactNode;
  className?: string;
}

export function Pill({
  tone = "neutral",
  uppercase = false,
  children,
  className,
}: PillProps) {
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center break-words rounded-full px-2.5 py-1 text-center text-sm font-semibold [overflow-wrap:anywhere] ${PILL_TONES[tone]}${uppercase ? " uppercase tracking-[0.12em]" : ""}${className ? ` ${className}` : ""}`}
    >
      {children}
    </span>
  );
}

export interface SegmentedControlOption {
  id: string;
  label: ReactNode;
  meta?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps {
  label: string;
  value: string;
  onChange: (id: string) => void;
  options: SegmentedControlOption[];
}

export function SegmentedControl({
  label,
  value,
  onChange,
  options,
}: SegmentedControlProps) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex gap-1 rounded-panel border border-paper-deep bg-card p-1"
    >
      {options.map((option, index) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={option.disabled}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              if (!option.disabled) onChange(option.id);
            }}
            onKeyDown={(event) => {
              const step =
                event.key === "ArrowRight" || event.key === "ArrowDown"
                  ? 1
                  : event.key === "ArrowLeft" || event.key === "ArrowUp"
                    ? -1
                    : 0;
              if (step === 0) return;
              event.preventDefault();
              let nextIndex = index;
              for (let i = 0; i < options.length; i += 1) {
                nextIndex = (nextIndex + step + options.length) % options.length;
                if (!options[nextIndex]?.disabled) break;
              }
              const next = options[nextIndex];
              if (!next || next.disabled) return;
              onChange(next.id);
              const group = event.currentTarget.parentElement;
              const radios = group
                ? Array.from(
                    group.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
                  )
                : [];
              radios[nextIndex]?.focus();
            }}
            className={`flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-xl px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              selected ? "bg-sage text-pine" : "text-ink-soft hover:bg-paper"
            }`}
          >
            <span className="truncate">{option.label}</span>
            {option.meta ? (
              <span className="block text-sm font-normal text-ink-soft">
                {option.meta}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
