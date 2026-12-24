import { setMetaValue } from "./storage";

export interface ServiceWorkerLike {
  state?: string;
  postMessage(data: unknown): void;
  addEventListener(type: string, listener: () => void): void;
}

export interface ServiceWorkerRegistrationLike {
  installing?: ServiceWorkerLike | null;
  waiting?: ServiceWorkerLike | null;
  active?: ServiceWorkerLike | null;
  update(): Promise<unknown>;
  addEventListener(type: string, listener: () => void): void;
}

export interface SwRegistrationController {
  acceptUpdate(): void;
}

const UPDATE_THROTTLE_MS = 5000;
let activeController: SwRegistrationController | null = null;

/** Explicitly installs a waiting update, or reloads once when no worker is waiting. */
export function installPendingUpdate(): void {
  if (activeController) {
    activeController.acceptUpdate();
    return;
  }
  if (typeof window !== "undefined") {
    window.location.reload();
  }
}

/** Minimal manual SW registration/update flow (replaces workbox-window). */
export function registerServiceWorker(): SwRegistrationController | null {
  activeController = null;
  const g = globalThis as unknown as {
    navigator?: { serviceWorker?: {
      controller?: unknown;
      register(
        url: string,
        options: { scope: string; updateViaCache?: "none" | "imports" | "all" },
      ): Promise<ServiceWorkerRegistrationLike>;
      addEventListener(type: string, listener: () => void): void;
    } };
    window?: {
      __openingTrainerUpdate?: boolean;
      location: { reload(): void };
      addEventListener(type: string, listener: () => void): void;
      dispatchEvent(event: Event): boolean;
    };
    document?: {
      visibilityState: string;
      addEventListener(type: string, listener: () => void): void;
    };
  };
  const sw = g.navigator?.serviceWorker;
  if (!sw) return null;
  const win = g.window!;
  const doc = g.document!;
  let registration: ServiceWorkerRegistrationLike | null = null;
  let hasActiveWorker = Boolean(sw.controller);
  let accepted = false;
  let reloaded = false;
  let lastCheckAt: number | null = null;

  const showUpdate = () => {
    if (!hasActiveWorker || win.__openingTrainerUpdate) return;
    win.__openingTrainerUpdate = true;
    win.dispatchEvent(new Event("opening-trainer:update-available"));
  };
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    win.location.reload();
  };
  const rememberCheck = () => {
    try {
      void setMetaValue("updateLastCheckedAt", Date.now()).catch(() => undefined);
    } catch {
      // Best-effort metadata only.
    }
  };
  const seeWaiting = () => {
    if (registration?.waiting && hasActiveWorker) showUpdate();
  };
  const watchInstalling = () => {
    const installing = registration?.installing;
    if (!installing) return;
    const isUpdate = hasActiveWorker;
    const onChange = () => {
      if (installing.state === "installed" && isUpdate) showUpdate();
    };
    installing.addEventListener("statechange", onChange);
    onChange();
  };
  const checkForUpdate = () => {
    if (!registration) return;
    const now = Date.now();
    if (lastCheckAt !== null && now - lastCheckAt < UPDATE_THROTTLE_MS) return;
    lastCheckAt = now;
    Promise.resolve()
      .then(() => registration!.update())
      .then(seeWaiting, () => undefined)
      .then(rememberCheck);
  };

  sw.addEventListener("controllerchange", () => {
    if (accepted) {
      reloadOnce();
      return;
    }
    if (hasActiveWorker) showUpdate();
    hasActiveWorker = true;
  });
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "visible") checkForUpdate();
  });
  win.addEventListener("focus", checkForUpdate);
  win.addEventListener("pageshow", checkForUpdate);

  let pending: Promise<ServiceWorkerRegistrationLike> | undefined;
  try {
    pending = sw.register("./sw.js", {
      scope: "./",
      updateViaCache: "none",
    });
  } catch {
    pending = undefined;
  }
  Promise.resolve(pending)
    .then((registered) => {
      registration = registered!;
      if (registered!.active) hasActiveWorker = true;
      registered!.addEventListener("updatefound", watchInstalling);
      watchInstalling();
      seeWaiting();
      checkForUpdate();
    })
    .catch(() => undefined);

  const controller: SwRegistrationController = {
    acceptUpdate() {
      accepted = true;
      if (registration?.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
      else reloadOnce();
    },
  };
  activeController = controller;
  return controller;
}
