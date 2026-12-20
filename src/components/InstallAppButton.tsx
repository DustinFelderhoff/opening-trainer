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

export function InstallAppButton() {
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
    <section
      aria-labelledby="download-app-heading"
      className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
    >
      <h2
        id="download-app-heading"
        className="font-display text-xl font-semibold text-ink"
      >
        Download the app
      </h2>
      {installed ? (
        <p role="status" className="mt-1 text-sm leading-relaxed text-ink-soft">
          Opening Trainer is installed on this device.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            Install Opening Trainer on this device to open it from your home screen
            and train offline.
          </p>
          <button
            type="button"
            onClick={() => void handleClick()}
            className="mt-3 min-h-12 w-full rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
          >
            Download app
          </button>
          {showHint && (
            <p role="status" className="mt-2 text-sm leading-relaxed text-ink-soft">
              Open your browser menu and choose &quot;Install app&quot; or &quot;Add
              to Home screen&quot; (iPhone or iPad: Share, then Add to Home Screen).
            </p>
          )}
        </>
      )}
    </section>
  );
}
