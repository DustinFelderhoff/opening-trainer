import { useEffect, useRef } from "react";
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
  const navRef = useRef<HTMLElement | null>(null);

  // Publish the real rendered height so page content always reserves enough
  // space for the bar at any zoom, font size or safe-area inset.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) {
      return;
    }
    const root = document.documentElement;
    const update = () => {
      root.style.setProperty(
        "--tabbar-height",
        `${Math.ceil(nav.getBoundingClientRect().height)}px`,
      );
    };
    update();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(update);
      observer.observe(nav);
    }
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      root.style.removeProperty("--tabbar-height");
    };
  }, []);

  return (
    <nav
      ref={navRef}
      aria-label="Primary"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-paper-deep bg-card px-1 pt-1.5 shadow-[0_-6px_24px_rgba(28,42,36,0.08)]"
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
              className={`flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1.5 text-sm font-semibold tracking-wide transition-colors ${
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
