/**
 * Tauri implementation of `Platform` — the only module in the UI that talks to
 * `@tauri-apps/*`. Tauri APIs are resolved lazily (inside each call) so the
 * dev preview can install its IPC mocks before anything touches them.
 */
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  isRegistered as tauriIsShortcutRegistered,
  register as tauriRegisterShortcut,
  unregister as tauriUnregisterShortcut,
} from "@tauri-apps/plugin-global-shortcut";
import {
  isPermissionGranted as tauriIsNotificationPermissionGranted,
  requestPermission as tauriRequestNotificationPermission,
  sendNotification as tauriSendNotification,
} from "@tauri-apps/plugin-notification";
import { openPath as tauriOpenPath, openUrl as tauriOpenUrl } from "@tauri-apps/plugin-opener";
import { relaunch as tauriRelaunch } from "@tauri-apps/plugin-process";
import { check as tauriCheckUpdate, type Update } from "@tauri-apps/plugin-updater";
import type {
  GlobalShortcutApi,
  InstallKind,
  NotificationsApi,
  Platform,
  UpdateResource,
  UpdaterApi,
  WindowControls,
} from "./types";

function isPreviewRuntime(): boolean {
  return Boolean((globalThis as Record<string, unknown>).__BIBALAK_PREVIEW__);
}

function previewUpdater(): UpdaterApi | null {
  if (!isPreviewRuntime()) return null;
  return (
    ((globalThis as Record<string, unknown>).__BIBALAK_PREVIEW_UPDATER__ as
      | UpdaterApi
      | undefined) ?? null
  );
}

export const desktopPlatform: Platform = {
  kind: "desktop",

  isAvailable() {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  },

  invoke<T>(
    command: string,
    args?: Record<string, unknown> | number[] | ArrayBuffer | Uint8Array,
    options?: { headers?: Record<string, string> },
  ) {
    return tauriInvoke<T>(
      command,
      args,
      options?.headers ? { headers: options.headers } : undefined,
    );
  },

  listen<T>(event: string, handler: (payload: T) => void) {
    const pending = tauriListen<T>(event, ({ payload }) => handler(payload));
    return () => {
      void pending.then((dispose) => dispose());
    };
  },

  async pickPath({ title, directory = false, filters }) {
    return tauriInvoke<string | null>("pick_open_path", {
      title: title ?? null,
      directory,
      filters: filters ?? [],
    });
  },

  async pickSavePath({ defaultPath, filters }) {
    return tauriInvoke<string | null>("pick_save_path", {
      defaultPath,
      filters: filters ?? [],
    });
  },

  async openPath(path: string) {
    if (!path.trim() || !this.isAvailable()) return;
    await tauriOpenPath(path);
  },

  // Null outside the Tauri webview (e.g. `pnpm dev:web` without mocks), so the
  // title bar simply hides its window buttons instead of throwing.
  get window() {
    return this.isAvailable() ? windowControls : null;
  },

  get globalShortcut() {
    return this.isAvailable() ? globalShortcutApi : null;
  },

  get notifications() {
    return this.isAvailable() && !isPreviewRuntime() ? notificationsApi : null;
  },

  get updater() {
    return updaterApi;
  },
};

const INSTALL_KINDS = new Set<InstallKind>([
  "nsis",
  "msi",
  "app",
  "appimage",
  "deb",
  "rpm",
  "unknown",
]);

function makeUpdateResource(update: Update): UpdateResource {
  return {
    async download(onProgress) {
      let contentLength: number | undefined;
      let downloadedBytes = 0;
      await update.download((event) => {
        if (event.event === "Started") {
          contentLength = event.data.contentLength;
          onProgress?.({ kind: "started", contentLength });
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          onProgress?.({
            kind: "progress",
            chunkLength: event.data.chunkLength,
            downloadedBytes,
            contentLength,
          });
        } else if (event.event === "Finished") {
          onProgress?.({ kind: "finished" });
        }
      });
    },
    async install() {
      await update.install();
    },
    async close() {
      await update.close();
    },
  };
}

const updaterApi: UpdaterApi = {
  async check() {
    const mock = previewUpdater();
    if (mock) return mock.check();
    if (!desktopPlatform.isAvailable()) return "not-available";
    const update = await tauriCheckUpdate({ timeout: 30_000 });
    if (!update) return null;
    return {
      version: update.version,
      notes: update.body ?? undefined,
      date: update.date ?? undefined,
      resource: makeUpdateResource(update),
    };
  },

  async download(onProgress, resource) {
    const mock = previewUpdater();
    if (mock) return mock.download(onProgress, resource);
    if (!desktopPlatform.isAvailable()) {
      throw new Error("Updates are not available in this environment.");
    }
    if (!resource) {
      throw new Error("No checked update is ready to download.");
    }
    await resource.download(onProgress);
  },

  async install(resource) {
    const mock = previewUpdater();
    if (mock) return mock.install(resource);
    if (!desktopPlatform.isAvailable()) {
      throw new Error("Updates are not available in this environment.");
    }
    if (!resource) {
      throw new Error("No downloaded update is ready to install.");
    }
    // Windows updater installers terminate the process with exit(0) without
    // firing RunEvent::Exit; flush window geometry first (UPD-04).
    await Promise.resolve(tauriInvoke("save_window_state")).catch(() => {});
    await resource.install();
  },

  async cancelDownload(resource) {
    const mock = previewUpdater();
    if (mock) return mock.cancelDownload(resource);
    // tauri-plugin-updater cannot abort an in-flight reqwest download socket:
    // the download may finish in the background and is discarded once closed.
    if (resource) {
      await resource.close().catch(() => {});
    }
  },

  async relaunch() {
    const mock = previewUpdater();
    if (mock) return mock.relaunch();
    if (!desktopPlatform.isAvailable()) {
      throw new Error("Relaunch is not available in this environment.");
    }
    await tauriRelaunch();
  },

  async isPortable() {
    const mock = previewUpdater();
    if (mock) return mock.isPortable();
    if (!desktopPlatform.isAvailable() || isPreviewRuntime()) return false;
    return Boolean(await tauriInvoke<boolean>("is_portable", undefined));
  },

  async installKind() {
    const mock = previewUpdater();
    if (mock) return mock.installKind();
    if (!desktopPlatform.isAvailable() || isPreviewRuntime()) return "unknown";
    const kind = await tauriInvoke<string>("install_kind", undefined);
    return INSTALL_KINDS.has(kind as InstallKind) ? (kind as InstallKind) : "unknown";
  },

  async openReleasePage(url) {
    if (new URL(url).protocol !== "https:") {
      throw new Error("Only https release pages can be opened.");
    }
    const mock = previewUpdater();
    if (mock) return mock.openReleasePage(url);
    if (desktopPlatform.isAvailable()) {
      await tauriOpenUrl(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  },
};

const globalShortcutApi: GlobalShortcutApi = {
  async register(shortcut, onTrigger) {
    await tauriRegisterShortcut(shortcut, (event) => {
      if (event.state === "Pressed") {
        onTrigger();
      }
    });
  },
  unregister: (shortcut) => tauriUnregisterShortcut(shortcut),
  isRegistered: (shortcut) => tauriIsShortcutRegistered(shortcut),
};

const notificationsApi: NotificationsApi = {
  isPermissionGranted: () => tauriIsNotificationPermissionGranted(),
  requestPermission: () => tauriRequestNotificationPermission(),
  async sendNotification(payload) {
    tauriSendNotification({ title: payload.title, body: payload.body });
  },
};

const windowControls: WindowControls = {
  minimize: () => getCurrentWindow().minimize(),
  toggleMaximize: () => getCurrentWindow().toggleMaximize(),
  close: () => getCurrentWindow().close(),
  hide: () => getCurrentWindow().hide(),
  isMaximized: () => getCurrentWindow().isMaximized(),
  label: () => getCurrentWindow().label,
  onResized(handler) {
    const pending = getCurrentWindow().onResized(() => handler());
    return () => {
      void pending.then((dispose) => dispose());
    };
  },
};
