import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

/**
 * Compact, always-visible install row at the bottom of Today: one line plus an
 * outline Install button, instead of a full card with a filled primary.
 */
export function InstallRow() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(
    null,
  );
  const [installed, setInstalled] = useState(isStandalone);
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setPromptEvent(null);
      setShowHint(false);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const handleClick = async () => {
    if (!promptEvent) {
      setShowHint(true);
      return;
    }
    const event = promptEvent;
    setPromptEvent(null);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") {
        setInstalled(true);
        setShowHint(false);
      }
    } catch {
      setShowHint(true);
    }
  };

  return (
    <div className="rounded-2xl border border-paper-deep bg-card px-4 py-1.5">
      {installed ? (
        <p role="status" className="text-sm leading-relaxed text-ink-soft">
          Opening Trainer is installed on this device.
        </p>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-sm leading-snug text-ink-soft">
            <span className="font-semibold text-ink">Download the app</span> · train
            offline from your home screen
          </p>
          <button
            type="button"
            onClick={() => void handleClick()}
            className="min-h-11 shrink-0 rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
          >
            Install
          </button>
        </div>
      )}
      {!installed && showHint && (
        <p role="status" className="mt-1 text-sm leading-relaxed text-ink-soft">
          Open your browser menu and choose &quot;Install app&quot; or &quot;Add
          to Home screen&quot; (iPhone or iPad: Share, then Add to Home Screen).
        </p>
      )}
    </div>
  );
}
