import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { openPath as tauriOpenPath, openUrl as tauriOpenUrl } from "@tauri-apps/plugin-opener";
import { check as tauriCheckUpdate } from "@tauri-apps/plugin-updater";
import { desktopPlatform } from "./desktop";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(async () => {}),
  openPath: vi.fn(async () => {}),
}));

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: vi.fn(),
}));

describe("desktopPlatform updater install kind and release page (UPD1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    vi.mocked(tauriInvoke).mockReset();
    vi.unstubAllGlobals();
  });

  it("asks the Rust is_portable command whether this copy is portable", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    vi.mocked(tauriInvoke).mockResolvedValueOnce(true);
    await expect(desktopPlatform.updater.isPortable()).resolves.toBe(true);
    expect(tauriInvoke).toHaveBeenCalledWith("is_portable", undefined);
  });

  it("is never portable outside Tauri and makes no call", async () => {
    await expect(desktopPlatform.updater.isPortable()).resolves.toBe(false);
    expect(tauriInvoke).not.toHaveBeenCalled();
  });

  it("opens the release page in the system browser, only for https links", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const url = "https://github.com/crrrowz/bibalak/releases/tag/v1.1.0";
    await desktopPlatform.updater.openReleasePage(url);
    expect(tauriOpenUrl).toHaveBeenCalledWith(url);
    await expect(desktopPlatform.updater.openReleasePage("file:///C:/x.exe")).rejects.toThrow();
    expect(tauriOpenUrl).toHaveBeenCalledTimes(1);
  });

  it("opens the release page in a new tab outside Tauri", async () => {
    const openSpy = vi.fn();
    vi.stubGlobal("open", openSpy);
    const url = "https://github.com/crrrowz/bibalak/releases/tag/v1.1.0";
    await desktopPlatform.updater.openReleasePage(url);
    expect(openSpy).toHaveBeenCalledWith(url, "_blank", "noopener,noreferrer");
    expect(tauriOpenUrl).not.toHaveBeenCalled();
  });

  it("checks with 30s timeout and splits download, install, cancelDownload, and installKind (UPD2-B)", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const downloadSpy = vi.fn(
      async (onEvent?: (ev: { event: string; data?: Record<string, unknown> }) => void) => {
        onEvent?.({ event: "Started", data: { contentLength: 200 } });
        onEvent?.({ event: "Progress", data: { chunkLength: 100 } });
        onEvent?.({ event: "Finished" });
      },
    );
    const installSpy = vi.fn(async () => {});
    const closeSpy = vi.fn(async () => {});
    vi.mocked(tauriCheckUpdate).mockResolvedValueOnce({
      version: "1.3.0",
      body: "Notes",
      date: "2026-12-03",
      download: downloadSpy,
      install: installSpy,
      close: closeSpy,
    } as never);

    const update = await desktopPlatform.updater.check();
    expect(tauriCheckUpdate).toHaveBeenCalledWith({ timeout: 30_000 });
    expect(update).not.toBeNull();
    expect(update).not.toBe("not-available");
    if (!update || update === "not-available") throw new Error("expected update");

    const events: unknown[] = [];
    await desktopPlatform.updater.download((p) => events.push(p), update.resource);
    expect(events).toEqual([
      { kind: "started", contentLength: 200 },
      { kind: "progress", chunkLength: 100, downloadedBytes: 100, contentLength: 200 },
      { kind: "finished" },
    ]);

    await desktopPlatform.updater.install(update.resource);
    expect(tauriInvoke).toHaveBeenCalledWith("save_window_state");
    expect(installSpy).toHaveBeenCalledTimes(1);

    await desktopPlatform.updater.cancelDownload(update.resource);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    vi.mocked(tauriInvoke).mockResolvedValueOnce("msi");
    await expect(desktopPlatform.updater.installKind()).resolves.toBe("msi");
    expect(tauriInvoke).toHaveBeenCalledWith("install_kind", undefined);
  });

  it("returns unknown installKind outside Tauri without calling invoke", async () => {
    await expect(desktopPlatform.updater.installKind()).resolves.toBe("unknown");
    expect(tauriInvoke).not.toHaveBeenCalled();
  });
});

describe("desktopPlatform dialog pickers (H1/F1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("routes pickPath through the Rust pick_open_path command", async () => {
    vi.mocked(tauriInvoke).mockResolvedValueOnce("C:/exports/deck.apkg");
    const picked = await desktopPlatform.pickPath({
      title: "Import",
      directory: false,
      filters: [{ name: "Anki", extensions: ["apkg"] }],
    });
    expect(picked).toBe("C:/exports/deck.apkg");
    expect(tauriInvoke).toHaveBeenCalledWith("pick_open_path", {
      title: "Import",
      directory: false,
      filters: [{ name: "Anki", extensions: ["apkg"] }],
    });
  });

  it("routes pickSavePath through the Rust pick_save_path command", async () => {
    vi.mocked(tauriInvoke).mockResolvedValueOnce("C:/exports/out.apkg");
    const picked = await desktopPlatform.pickSavePath({
      defaultPath: "collection.apkg",
      filters: [{ name: "Anki", extensions: ["apkg"] }],
    });
    expect(picked).toBe("C:/exports/out.apkg");
    expect(tauriInvoke).toHaveBeenCalledWith("pick_save_path", {
      defaultPath: "collection.apkg",
      filters: [{ name: "Anki", extensions: ["apkg"] }],
    });
  });

  it("opens local app folders via plugin-opener when running in Tauri (A5-11)", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    await desktopPlatform.openPath?.("C:/Users/me/AppData/bibalak");
    expect(tauriOpenPath).toHaveBeenCalledWith("C:/Users/me/AppData/bibalak");
  });
});
