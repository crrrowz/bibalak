import type { InstallKind, UpdateDownloadProgress, UpdaterApi } from "@/lib/platform";

export type PreviewUpdaterMode = "available" | "auto" | "portable" | "error" | "slow" | null;

const LONG_NOTES = `### Highlights
- **Faster study queue:** smoother card transitions and lower memory usage on large decks.
- **Improved Arabic & RTL:** cleaner progress alignment, Latin numerals, and logical spacing across dialogs.
- **Safer updates:** downloads show exact MB progress, verify signatures, and save your window state before restarting.

### Bug fixes
- Fixed backup restore prompt not clearing after creating a new snapshot.
- Fixed release notes displaying raw Markdown headings and bold markers.
- Fixed quick-add window remembering the wrong deck after switching profiles.
- Polished dark mode contrast on secondary settings cards.`;

const PREVIEW_TOTAL_BYTES = 14_700_000;

export function parsePreviewUpdaterMode(
  search: string = typeof location !== "undefined" ? location.search : "",
): PreviewUpdaterMode {
  const mode = new URLSearchParams(search).get("updater");
  if (
    mode === "available" ||
    mode === "auto" ||
    mode === "portable" ||
    mode === "error" ||
    mode === "slow"
  ) {
    return mode;
  }
  return null;
}

function parseInstallKind(
  search: string = typeof location !== "undefined" ? location.search : "",
): InstallKind {
  const kind = new URLSearchParams(search).get("installKind");
  if (
    kind === "nsis" ||
    kind === "msi" ||
    kind === "app" ||
    kind === "appimage" ||
    kind === "deb" ||
    kind === "rpm"
  ) {
    return kind;
  }
  return "nsis";
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * Installs a mock `UpdaterApi` on `globalThis.__BIBALAK_PREVIEW_UPDATER__`
 * for `preview.html` driven by `?updater=available|auto|portable|error|slow`
 * (and optional `&installKind=msi|deb|nsis`).
 */
export function installUpdaterPreviewMock(): void {
  const search = typeof location !== "undefined" ? location.search : "";
  const mode = parsePreviewUpdaterMode(search);
  const kind = parseInstallKind(search);

  // Ensure startup check runs and auto-install reflects ?updater=auto|slow|error.
  if (mode !== null) {
    try {
      localStorage.setItem("keepsake-update-auto-check", "on");
      localStorage.setItem(
        "keepsake-update-auto-install",
        mode === "auto" || mode === "slow" || mode === "error" ? "on" : "off",
      );
    } catch {
      // ignore storage failures
    }
  }

  let cancelled = false;

  const mockUpdater: UpdaterApi = {
    async check() {
      if (mode === null) return null;
      return {
        version: "1.3.0",
        notes: LONG_NOTES,
        date: "2026-12-03T12:00:00Z",
      };
    },

    async download(onProgress?: (progress: UpdateDownloadProgress) => void) {
      cancelled = false;
      if (mode === "error") {
        await sleep(80);
        throw new Error(
          "error sending request for url (https://github.com/crrrowz/bibalak/releases/download/v1.3.0/Bibalak_1.3.0_x64-setup.exe): operation timed out",
        );
      }

      const steps = mode === "slow" ? [0.15, 0.4, 0.4, 0.65, 0.9, 1] : [0.25, 0.55, 0.85, 1];
      const stepDelayMs = mode === "slow" ? 1800 : 250;

      onProgress?.({ kind: "started", contentLength: PREVIEW_TOTAL_BYTES });
      let prevBytes = 0;
      for (const ratio of steps) {
        await sleep(stepDelayMs);
        if (cancelled) return;
        const downloadedBytes = Math.round(PREVIEW_TOTAL_BYTES * ratio);
        onProgress?.({
          kind: "progress",
          chunkLength: Math.max(0, downloadedBytes - prevBytes),
          downloadedBytes,
          contentLength: PREVIEW_TOTAL_BYTES,
        });
        prevBytes = downloadedBytes;
      }
      onProgress?.({ kind: "finished" });
    },

    async install() {
      // Hold in Installing briefly so screenshots can capture the Installing state.
      await sleep(mode === "slow" ? 5000 : 1200);
    },

    async cancelDownload() {
      cancelled = true;
    },

    async relaunch() {
      // No-op in browser preview.
    },

    async isPortable() {
      return mode === "portable";
    },

    async installKind() {
      return kind;
    },

    async openReleasePage(url) {
      if (typeof window !== "undefined") {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
  };

  (globalThis as Record<string, unknown>).__BIBALAK_PREVIEW_UPDATER__ = mockUpdater;
}
