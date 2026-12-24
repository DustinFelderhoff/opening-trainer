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
      getRegistration?(): Promise<ServiceWorkerRegistrationLike | null | undefined>;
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
  // A document that starts uncontrolled gets its first controllerchange from this
  // registration's own install (skipWaiting + clientsClaim); never treat that as an update.
  let controlled = Boolean(sw.controller);
  let hasActiveWorker = controlled;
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
  let watchedInstalling: ServiceWorkerLike | null = null;
  const watchInstalling = () => {
    const installing = registration?.installing;
    if (!installing) return;
    const onChange = () => {
      if (installing.state === "installed" && hasActiveWorker) showUpdate();
    };
    if (installing !== watchedInstalling) {
      watchedInstalling = installing;
      installing.addEventListener("statechange", onChange);
    }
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
    if (!controlled) {
      controlled = true;
      hasActiveWorker = true;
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

  let firstWorker: ServiceWorkerLike | null = null;
  const startRegistration = () => {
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
        // An active worker alongside installing/waiting pre-dates this registration.
        // An active worker alone may be the one this registration just activated.
        if (registered!.active && (registered!.installing || registered!.waiting)) {
          hasActiveWorker = true;
        } else if (!registered!.active) {
          firstWorker = registered!.installing ?? null;
        }
        registered!.addEventListener("updatefound", watchInstalling);
        watchInstalling();
        seeWaiting();
        checkForUpdate();
      })
      .catch(() => undefined);
  };

  // Check for an already-active worker before register(): skipWaiting + clientsClaim
  // can activate this document's own worker before register() resolves, and
  // getRegistration() resolves the live registration, so a late settle must ignore
  // the first-install worker (firstWorker). Never delay register() on this API;
  // when a pre-existing active worker is found late, re-evaluate pending updates.
  if (typeof sw.getRegistration === "function") {
    let snapshot: Promise<ServiceWorkerRegistrationLike | null | undefined>;
    try {
      snapshot = Promise.resolve(sw.getRegistration());
    } catch {
      snapshot = Promise.resolve(undefined);
    }
    snapshot.then(
      (existing) => {
        const active = existing?.active;
        if (!active || active === firstWorker || active === existing?.installing || hasActiveWorker) {
          return;
        }
        hasActiveWorker = true;
        seeWaiting();
        watchInstalling();
      },
      () => undefined,
    );
  }
  startRegistration();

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
