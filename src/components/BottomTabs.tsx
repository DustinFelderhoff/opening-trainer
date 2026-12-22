import { BookIcon, CrushIcon, PuzzleIcon, SlidersIcon, SunIcon } from "./Icons";

export type Tab = "today" | "openings" | "puzzles" | "crush" | "settings";

interface BottomTabsProps {
  active: Tab;
  onChange: (tab: Tab) => void;
}

const TABS: Array<{ id: Tab; label: string; Icon: typeof SunIcon }> = [
  { id: "today", label: "Today", Icon: SunIcon },
  { id: "openings", label: "Openings", Icon: BookIcon },
  { id: "puzzles", label: "Puzzles", Icon: PuzzleIcon },
  { id: "crush", label: "Crush", Icon: CrushIcon },
  { id: "settings", label: "Settings", Icon: SlidersIcon },
];

export function BottomTabs({ active, onChange }: BottomTabsProps) {
  return (
    <nav
      aria-label="Primary"
      className="pb-safe sticky bottom-0 z-40 w-full shrink-0 border-t border-paper-deep bg-card px-1 pt-1.5 shadow-[0_-6px_24px_rgba(28,42,36,0.08)]"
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
              className={`flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0 py-1.5 text-sm font-semibold leading-tight tracking-tight transition-colors ${
                selected
                  ? "bg-sage text-pine"
                  : "text-ink-soft hover:bg-paper hover:text-ink"
              }`}
            >
              <Icon className="h-6 w-6" />
              <span className="max-w-full whitespace-nowrap text-center">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
