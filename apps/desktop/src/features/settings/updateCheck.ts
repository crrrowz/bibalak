/**
 * Unified updater store and state machine (ADR-021, UPD2-B).
 * Owns the pending plugin `Update` resource, prevents concurrent checks/downloads
 * (UPD-10), fails closed on portable checks (UPD-11), and coordinates the startup
 * prompt, automatic install, Settings → Updates, and F15 recovery screen.
 */
import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { errorMessage } from "@/lib/ipc";
import { platform } from "@/lib/platform";
import type { AvailableUpdate, InstallKind } from "@/lib/platform";
import { updateManifestUrl } from "@/lib/releases";
import { classifyUpdateError, type UpdateErrorKind } from "./updateErrors";

export const AUTO_CHECK_KEY = "keepsake-update-auto-check";
export const AUTO_INSTALL_KEY = "keepsake-update-auto-install";
export const LEGACY_LAST_CHECK_KEY = "keepsake-update-last-check";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "installing"
  | "restarting"
  | "upToDate"
  | "error";

export interface UpdateProgressState {
  percent: number | null;
  downloadedBytes: number;
  contentLength: number | null;
}

export interface UpdateErrorState {
  kind: UpdateErrorKind;
  raw: string;
}

export type DialogOwner = "host" | "settings" | "startup";

function readStorage(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable: keep the in-memory value
  }
}

function removeStorage(key: string) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

function consumeLegacyLastCheckKey() {
  if (readStorage(LEGACY_LAST_CHECK_KEY) !== null) {
    removeStorage(LEGACY_LAST_CHECK_KEY);
  }
}

async function resolvePortableFailClosed(): Promise<boolean> {
  try {
    return Boolean(await platform.updater.isPortable());
  } catch {
    // UPD-11: fail closed — never self-install when portability is uncertain.
    return true;
  }
}

async function resolveInstallKindSafe(): Promise<InstallKind> {
  try {
    return await platform.updater.installKind();
  } catch {
    return "unknown";
  }
}

function isBusyPhase(phase: UpdatePhase): boolean {
  return (
    phase === "checking" ||
    phase === "downloading" ||
    phase === "installing" ||
    phase === "restarting"
  );
}

function waitForNoMutations(
  queryClient: QueryClient,
  isStillValid: () => boolean,
): Promise<boolean> {
  if (queryClient.isMutating() === 0) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      unsub();
      clearInterval(poll);
      resolve(ok);
    };
    const check = () => {
      if (!isStillValid()) {
        finish(false);
        return;
      }
      if (queryClient.isMutating() === 0) {
        finish(true);
      }
    };
    const unsub = queryClient.getMutationCache().subscribe(check);
    const poll = setInterval(check, 200);
    check();
  });
}

interface UpdateCheckState {
  autoCheck: boolean;
  autoInstall: boolean;
  phase: UpdatePhase;
  available: AvailableUpdate | null;
  needsFreshCheck: boolean;
  progress: UpdateProgressState | null;
  waitingForMutations: boolean;
  error: UpdateErrorState | null;
  portable: boolean | null;
  installKind: InstallKind;
  promptDismissed: boolean;
  activeDialog: "none" | "prompt" | "progress";
  dialogOwner: DialogOwner | null;
  downloadSeq: number;

  setAutoCheck: (on: boolean) => void;
  setAutoInstall: (on: boolean) => void;
  check: () => Promise<void>;
  startInstall: (owner?: DialogOwner, queryClient?: QueryClient | null) => Promise<void>;
  cancelDownload: () => Promise<void>;
  dismissPrompt: () => void;
  closeProgress: () => void;
  retry: (queryClient?: QueryClient | null) => Promise<void>;
  resetForTests?: () => void;
}

const INITIAL_STATE = {
  phase: "idle" as UpdatePhase,
  available: null as AvailableUpdate | null,
  needsFreshCheck: false,
  progress: null as UpdateProgressState | null,
  waitingForMutations: false,
  error: null as UpdateErrorState | null,
  portable: null as boolean | null,
  installKind: "unknown" as InstallKind,
  promptDismissed: false,
  activeDialog: "none" as "none" | "prompt" | "progress",
  dialogOwner: null as DialogOwner | null,
  downloadSeq: 0,
};

export const useUpdateCheck = create<UpdateCheckState>((set, get) => ({
  autoCheck: readStorage(AUTO_CHECK_KEY) !== "off",
  autoInstall: readStorage(AUTO_INSTALL_KEY) === "on",
  ...INITIAL_STATE,

  setAutoCheck: (on) => {
    writeStorage(AUTO_CHECK_KEY, on ? "on" : "off");
    set({ autoCheck: on });
  },

  setAutoInstall: (on) => {
    writeStorage(AUTO_INSTALL_KEY, on ? "on" : "off");
    set({ autoInstall: on });
  },

  check: async () => {
    if (!updateManifestUrl()) return;
    const prev = get();
    if (isBusyPhase(prev.phase)) return;

    const prevResource = prev.available?.resource;
    if (prevResource) {
      await platform.updater.cancelDownload(prevResource);
    }

    set({
      phase: "checking",
      error: null,
      progress: null,
      waitingForMutations: false,
      needsFreshCheck: false,
    });

    try {
      const [update, portable, installKind] = await Promise.all([
        platform.updater.check(),
        resolvePortableFailClosed(),
        resolveInstallKindSafe(),
      ]);

      if (update === "not-available") {
        set({
          phase: "error",
          available: null,
          portable,
          installKind,
          error: { kind: "unknown", raw: "In-app updates are only available in the desktop app." },
        });
        return;
      }

      if (update === null) {
        set({
          phase: "upToDate",
          available: null,
          portable,
          installKind,
          error: null,
        });
        return;
      }

      set({
        phase: "available",
        available: update,
        needsFreshCheck: false,
        portable,
        installKind,
        error: null,
      });
    } catch (e) {
      set({
        phase: "error",
        available: null,
        error: { kind: classifyUpdateError(e), raw: errorMessage(e) },
      });
    }
  },

  startInstall: async (owner, queryClient) => {
    const state = get();
    if (
      state.phase === "checking" ||
      state.phase === "downloading" ||
      state.phase === "installing" ||
      state.phase === "restarting"
    ) {
      return;
    }

    const effectiveOwner = owner ?? state.dialogOwner ?? "settings";
    const mySeq = state.downloadSeq + 1;
    set({
      downloadSeq: mySeq,
      activeDialog: "progress",
      dialogOwner: effectiveOwner,
      error: null,
      progress: null,
      waitingForMutations: false,
    });

    // If the previous resource was closed (e.g. after Cancel) or we don't have one yet, re-check first.
    if (state.needsFreshCheck || !state.available) {
      set({ phase: "checking" });
      try {
        const [fresh, portable, installKind] = await Promise.all([
          platform.updater.check(),
          resolvePortableFailClosed(),
          resolveInstallKindSafe(),
        ]);
        if (get().downloadSeq !== mySeq) return;
        if (fresh === "not-available") {
          set({
            phase: "error",
            available: null,
            portable,
            installKind,
            error: {
              kind: "unknown",
              raw: "In-app updates are only available in the desktop app.",
            },
          });
          return;
        }
        if (fresh === null) {
          set({
            phase: "upToDate",
            available: null,
            portable,
            installKind,
            activeDialog: "none",
          });
          return;
        }
        if (portable) {
          set({
            phase: "available",
            available: fresh,
            needsFreshCheck: false,
            portable: true,
            installKind,
            activeDialog: effectiveOwner === "host" ? "prompt" : "none",
          });
          return;
        }
        set({
          available: fresh,
          needsFreshCheck: false,
          portable,
          installKind,
        });
      } catch (e) {
        if (get().downloadSeq !== mySeq) return;
        set({
          phase: "error",
          error: { kind: classifyUpdateError(e), raw: errorMessage(e) },
        });
        return;
      }
    }

    const current = get();
    if (current.portable === true) {
      set({ phase: "available", activeDialog: "none" });
      return;
    }
    const targetUpdate = current.available;
    if (!targetUpdate) {
      set({ phase: "idle", activeDialog: "none" });
      return;
    }

    set({ phase: "downloading", progress: null, waitingForMutations: false, error: null });

    try {
      await platform.updater.download((ev) => {
        if (get().downloadSeq !== mySeq) return;
        if (ev.kind === "started") {
          const contentLength = ev.contentLength && ev.contentLength > 0 ? ev.contentLength : null;
          set({
            progress: {
              percent: contentLength !== null ? 0 : null,
              downloadedBytes: 0,
              contentLength,
            },
          });
        } else if (ev.kind === "progress") {
          const contentLength = ev.contentLength && ev.contentLength > 0 ? ev.contentLength : null;
          const percent =
            contentLength !== null
              ? Math.min(100, Math.round((ev.downloadedBytes / contentLength) * 100))
              : null;
          set({
            progress: {
              percent,
              downloadedBytes: ev.downloadedBytes,
              contentLength,
            },
          });
        } else if (ev.kind === "finished") {
          set({ phase: "installing", progress: null });
        }
      }, targetUpdate.resource);

      if (get().downloadSeq !== mySeq) return;

      if (queryClient && queryClient.isMutating() > 0) {
        set({ phase: "installing", progress: null, waitingForMutations: true });
        const ready = await waitForNoMutations(queryClient, () => get().downloadSeq === mySeq);
        if (!ready || get().downloadSeq !== mySeq) return;
      }

      set({ phase: "installing", progress: null, waitingForMutations: false });
      await platform.updater.install(targetUpdate.resource);

      if (get().downloadSeq !== mySeq) return;
      set({ phase: "restarting" });
      await platform.updater.relaunch();
    } catch (e) {
      if (get().downloadSeq !== mySeq) return;
      set({
        phase: "error",
        progress: null,
        waitingForMutations: false,
        error: { kind: classifyUpdateError(e), raw: errorMessage(e) },
      });
    }
  },

  cancelDownload: async () => {
    const state = get();
    if (state.phase !== "downloading") return;
    const nextSeq = state.downloadSeq + 1;
    const resource = state.available?.resource;
    const strippedAvailable = state.available
      ? {
          version: state.available.version,
          notes: state.available.notes,
          date: state.available.date,
        }
      : null;

    set({
      downloadSeq: nextSeq,
      phase: strippedAvailable ? "available" : "idle",
      available: strippedAvailable,
      needsFreshCheck: Boolean(strippedAvailable),
      progress: null,
      waitingForMutations: false,
      activeDialog: "none",
    });

    await platform.updater.cancelDownload(resource);
  },

  dismissPrompt: () => {
    const state = get();
    set({
      activeDialog: "none",
      promptDismissed: true,
      phase: state.available ? "available" : state.phase,
    });
  },

  closeProgress: () => {
    const state = get();
    if (state.phase === "installing" || state.phase === "restarting") return;
    set({ activeDialog: "none" });
  },

  retry: async (queryClient) => {
    const state = get();
    const owner = state.dialogOwner ?? "settings";
    const oldResource = state.available?.resource;
    if (oldResource) {
      await platform.updater.cancelDownload(oldResource);
    }
    set({
      needsFreshCheck: true,
      error: null,
      phase: "idle",
    });
    await get().startInstall(owner, queryClient);
  },

  resetForTests: () => {
    set({
      autoCheck: readStorage(AUTO_CHECK_KEY) !== "off",
      autoInstall: readStorage(AUTO_INSTALL_KEY) === "on",
      ...INITIAL_STATE,
    });
  },
}));

/**
 * Check on every app start when "Check for updates when Bibalak starts" is on.
 * Never makes a network call when disabled or in an unsigned build; logs failed
 * checks silently via `console.warn` without showing UI.
 */
export async function runStartupUpdateCheck(
  queryClient?: QueryClient | null,
): Promise<AvailableUpdate | null> {
  consumeLegacyLastCheckKey();
  const state = useUpdateCheck.getState();
  if (!updateManifestUrl() || !state.autoCheck || isBusyPhase(state.phase)) return null;

  try {
    const update = await platform.updater.check();
    if (update === "not-available" || update === null) {
      return null;
    }

    const [portable, installKind] = await Promise.all([
      resolvePortableFailClosed(),
      resolveInstallKindSafe(),
    ]);

    const current = useUpdateCheck.getState();
    useUpdateCheck.setState({
      phase: "available",
      available: update,
      needsFreshCheck: false,
      portable,
      installKind,
      error: null,
    });

    if (current.autoInstall && !portable) {
      void useUpdateCheck.getState().startInstall("host", queryClient);
    } else if (!current.promptDismissed) {
      useUpdateCheck.setState({
        activeDialog: "prompt",
        dialogOwner: "host",
      });
    }
    return update;
  } catch (e) {
    console.warn("Startup update check failed:", e);
    return null;
  }
}
