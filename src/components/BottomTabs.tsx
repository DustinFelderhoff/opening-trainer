import { BookIcon, SlidersIcon, SunIcon } from "./Icons";

export type Tab = "today" | "openings" | "settings";

interface BottomTabsProps {
  active: Tab;
  onChange: (tab: Tab) => void;
}

const TABS: Array<{ id: Tab; label: string; Icon: typeof SunIcon }> = [
  { id: "today", label: "Today", Icon: SunIcon },
  { id: "openings", label: "Openings", Icon: BookIcon },
  { id: "settings", label: "Settings", Icon: SlidersIcon },
];

export function BottomTabs({ active, onChange }: BottomTabsProps) {
  return (
    <nav
      aria-label="Primary"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-paper-deep bg-card/95 px-2 pt-1.5 shadow-[0_-6px_24px_rgba(28,42,36,0.08)] backdrop-blur"
    >
      <div className="mx-auto flex max-w-xl items-stretch justify-around">
        {TABS.map(({ id, label, Icon }) => {
          const selected = active === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={selected ? "page" : undefined}
              onClick={() => onChange(id)}
              className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-1 text-[11px] font-semibold tracking-wide transition-colors ${
                selected
                  ? "bg-sage text-pine"
                  : "text-ink-soft hover:bg-paper hover:text-ink"
              }`}
            >
              <Icon className="h-6 w-6" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
