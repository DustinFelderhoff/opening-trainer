import { useEffect, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { Alert, Button, StatusLine } from "./ui";
import { Card } from "./Card";
import { getMetaValue, setMetaValue } from "../lib/storage";
import { installPendingUpdate } from "../lib/swRegistration";
import { appVersionCopy, nextAppVersion } from "../copy/appVersion";

export type UpdateCheckResult = "ready" | "current" | "offline";
type CheckState = "idle" | "checking" | UpdateCheckResult;

const LAST_CHECKED_KEY = "updateLastCheckedAt";

export async function readLastChecked(): Promise<number | null> {
  try {
    const value = await getMetaValue(LAST_CHECKED_KEY);
    return typeof value === "number" && Number.isFinite(value) && value > 0
      ? value
      : null;
  } catch {
    return null;
  }
}

export async function writeLastChecked(ms: number): Promise<void> {
  try {
    await setMetaValue(LAST_CHECKED_KEY, ms);
  } catch {
    // Best-effort metadata only.
  }
}

export function formatLastChecked(ms: number | null): string {
  return ms !== null && Number.isFinite(ms) && ms > 0
    ? new Date(ms).toLocaleString()
    : "Never checked";
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const finish = async (result: UpdateCheckResult): Promise<UpdateCheckResult> => {
    await writeLastChecked(Date.now());
    return result;
  };
  const sw = navigator.serviceWorker;
  if (!sw || typeof sw.getRegistration !== "function") {
    return finish("offline");
  }
  if (navigator.onLine === false) return finish("offline");
  let registration: ServiceWorkerRegistration | undefined;
  try {
    registration = await sw.getRegistration();
  } catch {
    return finish("offline");
  }
  if (!registration) return finish("offline");
  if (registration.waiting) return finish("ready");
  try {
    await registration.update();
  } catch {
    return finish("offline");
  }
  if (registration.waiting) return finish("ready");
  const installing = registration.installing;
  if (installing) {
    // autoUpdate activates immediately after install; "activated" can be observed
    // before "installed" and must not fall through to the 8 s timeout as "current".
    const settled = () =>
      installing.state === "installed" ||
      installing.state === "activated" ||
      installing.state === "redundant";
    if (!settled()) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => resolve(), 8000);
        installing.addEventListener("statechange", () => {
          if (settled()) {
            clearTimeout(timer);
            resolve();
          }
        });
      });
    }
    if (
      sw.controller &&
      (installing.state === "installed" || installing.state === "activated")
    ) {
      return finish("ready");
    }
  }
  return finish("current");
}

/** Unregisters SWs and clears Cache Storage only; never touches progress storage. */
export async function clearAppCache(): Promise<boolean> {
  try {
    const sw = navigator.serviceWorker;
    if (sw && typeof sw.getRegistrations === "function") {
      for (const registration of await sw.getRegistrations()) {
        await registration.unregister();
      }
    }
    if (typeof caches !== "undefined") {
      for (const key of await caches.keys()) await caches.delete(key);
    }
    return true;
  } catch {
    return false;
  }
}

export function AppVersionSection() {
  const [state, setState] = useState<CheckState>(() =>
    !navigator.serviceWorker
      ? "idle"
      : (window as Window & { __openingTrainerUpdate?: boolean })
            .__openingTrainerUpdate
        ? "ready"
        : "idle",
  );
  const [lastChecked, setLastChecked] = useState<number | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const [clearError, setClearError] = useState(false);

  useEffect(() => {
    const refresh = () => {
      void readLastChecked().then(setLastChecked);
    };
    const onUpdate = () => setState("ready");
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("opening-trainer:update-available", onUpdate);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", refresh);
    refresh();
    const sw = navigator.serviceWorker;
    if (sw && typeof sw.getRegistration === "function") {
      void sw
        .getRegistration()
        .then((registration) => {
          if (registration?.waiting || registration?.installing) {
            setState("ready");
          }
        })
        .catch(() => undefined);
    }
    return () => {
      window.removeEventListener("opening-trainer:update-available", onUpdate);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const handleCheck = async () => {
    if (state === "checking") return;
    if (state === "ready") return installPendingUpdate();
    setState("checking");
    try {
      setState(await checkForAppUpdate());
    } catch {
      setState("offline");
    }
    setLastChecked(await readLastChecked());
  };

  const handleClearConfirm = async () => {
    setClearBusy(true);
    setClearError(false);
    if (await clearAppCache()) return window.location.reload();
    setClearBusy(false);
    setClearOpen(false);
    setClearError(true);
  };

  const checking = state === "checking";
  const status =
    state === "current"
      ? appVersionCopy.current(__APP_VERSION__)
      : state === "ready"
        ? appVersionCopy.ready(nextAppVersion(__APP_VERSION__))
        : state === "offline"
          ? appVersionCopy.offline
          : undefined;
  const lastCheckedText =
    lastChecked === null
      ? "Never checked"
      : `Last checked ${formatLastChecked(lastChecked)}`;

  return (
    <>
      <Card padding="sm">
        <h2 className="font-display text-xl font-semibold text-ink">App version</h2>
        <p className="mt-1 text-sm text-ink-soft">{__APP_BUILD__}</p>
        <Button
          variant="secondary"
          block
          className="mt-3"
          disabled={checking}
          aria-busy={checking ? "true" : undefined}
          onClick={handleCheck}
        >
          {checking ? appVersionCopy.checking : "Check for updates"}
        </Button>
        {status && (
          <StatusLine
            tone={
              state === "current" || state === "ready"
                ? "success"
                : state === "offline"
                  ? "warning"
                  : "muted"
            }
            className="mt-2"
          >
            {status}
          </StatusLine>
        )}
        <StatusLine className="mt-1">{lastCheckedText}</StatusLine>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {checking ? appVersionCopy.checking : (status ?? "")}
        </p>
        <Button
          variant="danger-outline"
          block
          className="mt-3"
          onClick={() => setClearOpen(true)}
        >
          Clear app cache and reload
        </Button>
        {clearError && (
          <Alert tone="danger" className="mt-2">
            Couldn't clear the app cache. Your progress was not touched. Try again.
          </Alert>
        )}
      </Card>
      <ConfirmDialog
        open={clearOpen}
        title="Clear app cache and reload?"
        body="This removes the app's downloaded files and reloads it. Your progress, saved username and settings are kept — nothing in your progress is deleted."
        confirmLabel="Clear cache and reload"
        tone="danger"
        busy={clearBusy}
        onConfirm={handleClearConfirm}
        onCancel={() => setClearOpen(false)}
      />
    </>
  );
}
