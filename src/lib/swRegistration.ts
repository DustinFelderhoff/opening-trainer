export interface ServiceWorkerLike {
  state?: string;
  postMessage(data: unknown): void;
  addEventListener(type: string, listener: () => void): void;
}

export interface ServiceWorkerRegistrationLike {
  installing?: ServiceWorkerLike | null;
  waiting?: ServiceWorkerLike | null;
  update(): Promise<unknown>;
  addEventListener(type: string, listener: () => void): void;
}

export interface SwRegistrationController {
  acceptUpdate(): void;
}

/** Minimal manual SW registration/update flow (replaces workbox-window). */
export function registerServiceWorker(): SwRegistrationController | null {
  const g = globalThis as unknown as {
    navigator?: { serviceWorker?: {
      controller?: unknown;
      register(url: string, options: { scope: string }): Promise<ServiceWorkerRegistrationLike>;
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
  const hadController = Boolean(sw.controller);
  let registration: ServiceWorkerRegistrationLike | null = null;
  let accepted = false;
  let reloaded = false;

  const showUpdate = () => {
    if (!hadController || win.__openingTrainerUpdate) return;
    win.__openingTrainerUpdate = true;
    win.dispatchEvent(new Event("opening-trainer:update-available"));
  };
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    win.location.reload();
  };
  const seeWaiting = () => {
    if (registration?.waiting && hadController) showUpdate();
  };
  const watchInstalling = () => {
    const installing = registration?.installing;
    installing?.addEventListener("statechange", () => {
      if (installing.state === "installed" && hadController) showUpdate();
    });
  };
  const checkForUpdate = () => {
    if (!registration) return;
    Promise.resolve(registration.update()).then(seeWaiting).catch(() => undefined);
  };

  sw.addEventListener("controllerchange", () => {
    if (!hadController) return;
    if (accepted) reloadOnce();
    else showUpdate();
  });
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "visible") checkForUpdate();
  });
  win.addEventListener("focus", checkForUpdate);

  let pending: Promise<ServiceWorkerRegistrationLike> | undefined;
  try {
    pending = sw.register("./sw.js", { scope: "./" });
  } catch {
    pending = undefined;
  }
  Promise.resolve(pending)
    .then((registered) => {
      registration = registered!;
      registered!.addEventListener("updatefound", watchInstalling);
      watchInstalling();
      seeWaiting();
    })
    .catch(() => undefined);

  return {
    acceptUpdate() {
      accepted = true;
      if (registration?.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
      else reloadOnce();
    },
  };
}
