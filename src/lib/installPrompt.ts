export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Listener = () => void;

let deferred: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
let started = false;
const listeners = new Set<Listener>();

function notify() {
  listeners.forEach((fn) => fn());
}

/**
 * Starts listening at app startup. The browser fires beforeinstallprompt once,
 * often before the Today screen (and its install row) has mounted, so the event
 * must be captured here and handed to the UI later.
 */
export function startInstallPromptCapture(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installedFlag = true;
    notify();
  });
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferred;
}

export function clearDeferredInstallPrompt(): void {
  deferred = null;
  notify();
}

export function wasInstalledThisSession(): boolean {
  return installedFlag;
}

export function subscribeInstallPrompt(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
