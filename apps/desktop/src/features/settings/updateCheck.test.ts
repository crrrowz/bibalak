import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as releasesModule from "@/lib/releases";
import type { AvailableUpdate, InstallKind, UpdateDownloadProgress } from "@/lib/platform";
import {
  AUTO_CHECK_KEY,
  AUTO_INSTALL_KEY,
  LEGACY_LAST_CHECK_KEY,
  runStartupUpdateCheck,
  useUpdateCheck,
} from "./updateCheck";

const {
  checkMock,
  downloadMock,
  installMock,
  cancelMock,
  relaunchMock,
  isPortableMock,
  installKindMock,
} = vi.hoisted(() => ({
  checkMock: vi.fn<() => Promise<AvailableUpdate | null | "not-available">>(async () => null),
  downloadMock: vi.fn<
    (onProgress?: (p: UpdateDownloadProgress) => void, resource?: unknown) => Promise<void>
  >(async () => {}),
  installMock: vi.fn<(resource?: unknown) => Promise<void>>(async () => {}),
  cancelMock: vi.fn<(resource?: unknown) => Promise<void>>(async () => {}),
  relaunchMock: vi.fn<() => Promise<void>>(async () => {}),
  isPortableMock: vi.fn<() => Promise<boolean>>(async () => false),
  installKindMock: vi.fn<() => Promise<InstallKind>>(async () => "nsis"),
}));

vi.mock("@/lib/platform", () => ({
  platform: {
    updater: {
      check: () => checkMock(),
      download: (onProgress?: (p: UpdateDownloadProgress) => void, resource?: unknown) =>
        downloadMock(onProgress, resource),
      install: (resource?: unknown) => installMock(resource),
      cancelDownload: (resource?: unknown) => cancelMock(resource),
      relaunch: () => relaunchMock(),
      isPortable: () => isPortableMock(),
      installKind: () => installKindMock(),
      openReleasePage: vi.fn(),
    },
  },
}));

function signedBuild() {
  vi.spyOn(releasesModule, "updateManifestUrl").mockReturnValue(
    "https://github.com/crrrowz/bibalak/releases/latest/download/latest.json",
  );
}

describe("updater store (UPD2-B)", () => {
  beforeEach(() => {
    checkMock.mockReset().mockResolvedValue(null);
    downloadMock.mockReset().mockResolvedValue(undefined);
    installMock.mockReset().mockResolvedValue(undefined);
    cancelMock.mockReset().mockResolvedValue(undefined);
    relaunchMock.mockReset().mockResolvedValue(undefined);
    isPortableMock.mockReset().mockResolvedValue(false);
    installKindMock.mockReset().mockResolvedValue("nsis");
    localStorage.clear();
    useUpdateCheck.getState().resetForTests?.();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("defaults autoCheck on and autoInstall off, and persists both", () => {
    expect(useUpdateCheck.getState().autoCheck).toBe(true);
    expect(useUpdateCheck.getState().autoInstall).toBe(false);

    useUpdateCheck.getState().setAutoInstall(true);
    expect(localStorage.getItem(AUTO_INSTALL_KEY)).toBe("on");

    useUpdateCheck.getState().setAutoCheck(false);
    expect(localStorage.getItem(AUTO_CHECK_KEY)).toBe("off");
  });

  it("transitions idle -> checking -> available -> downloading -> installing -> restarting", async () => {
    signedBuild();
    const phases: string[] = [];
    const unsub = useUpdateCheck.subscribe((s) => {
      if (phases[phases.length - 1] !== s.phase) phases.push(s.phase);
    });

    const resource = { download: vi.fn(), install: vi.fn(), close: vi.fn() };
    checkMock.mockResolvedValueOnce({ version: "1.3.0", notes: "### New\n- Fast", resource });
    downloadMock.mockImplementationOnce(async (onProgress) => {
      onProgress?.({ kind: "started", contentLength: 1000 });
      onProgress?.({
        kind: "progress",
        chunkLength: 500,
        downloadedBytes: 500,
        contentLength: 1000,
      });
      onProgress?.({ kind: "finished" });
    });

    await useUpdateCheck.getState().check();
    expect(useUpdateCheck.getState().phase).toBe("available");

    await useUpdateCheck.getState().startInstall("settings");
    unsub();

    expect(phases).toEqual(["checking", "available", "downloading", "installing", "restarting"]);
    expect(installMock).toHaveBeenCalledWith(resource);
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });

  it("transitions to upToDate when check returns null", async () => {
    signedBuild();
    checkMock.mockResolvedValueOnce(null);
    await useUpdateCheck.getState().check();
    expect(useUpdateCheck.getState().phase).toBe("upToDate");
  });

  it("cancels download, drops resource, returns to available, and ignores late completion", async () => {
    signedBuild();
    const resource = { download: vi.fn(), install: vi.fn(), close: vi.fn() };
    checkMock.mockResolvedValueOnce({ version: "1.3.0", resource });

    let resolveDownload!: () => void;
    downloadMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    await useUpdateCheck.getState().check();
    const installPromise = useUpdateCheck.getState().startInstall("settings");
    expect(useUpdateCheck.getState().phase).toBe("downloading");

    await useUpdateCheck.getState().cancelDownload();
    expect(cancelMock).toHaveBeenCalledWith(resource);
    expect(useUpdateCheck.getState().phase).toBe("available");
    expect(useUpdateCheck.getState().available?.resource).toBeUndefined();

    // Background socket finishes after cancel -> must be discarded without calling install().
    resolveDownload();
    await installPromise;
    expect(installMock).not.toHaveBeenCalled();
    expect(useUpdateCheck.getState().phase).toBe("available");
  });

  it("refuses a second check while downloading or installing", async () => {
    signedBuild();
    checkMock.mockResolvedValueOnce({ version: "1.3.0" });
    let resolveDownload!: () => void;
    downloadMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDownload = resolve;
        }),
    );

    await useUpdateCheck.getState().check();
    const pending = useUpdateCheck.getState().startInstall("settings");
    expect(useUpdateCheck.getState().phase).toBe("downloading");

    await useUpdateCheck.getState().check();
    expect(checkMock).toHaveBeenCalledTimes(1);

    let resolveInstall!: () => void;
    installMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveInstall = resolve;
        }),
    );
    resolveDownload();
    await vi.waitFor(() => expect(useUpdateCheck.getState().phase).toBe("installing"));

    await useUpdateCheck.getState().check();
    expect(checkMock).toHaveBeenCalledTimes(1);

    resolveInstall();
    await pending;
  });

  it("classifies errors and retry re-checks then downloads", async () => {
    signedBuild();
    checkMock
      .mockResolvedValueOnce({ version: "1.3.0" })
      .mockResolvedValueOnce({ version: "1.3.0" });
    downloadMock
      .mockRejectedValueOnce(
        new Error("error sending request for url (https://example.test): timed out"),
      )
      .mockResolvedValueOnce(undefined);

    await useUpdateCheck.getState().check();
    await useUpdateCheck.getState().startInstall("settings");

    expect(useUpdateCheck.getState().phase).toBe("error");
    expect(useUpdateCheck.getState().error?.kind).toBe("offline");

    await useUpdateCheck.getState().retry();
    expect(checkMock).toHaveBeenCalledTimes(2);
    expect(downloadMock).toHaveBeenCalledTimes(2);
    expect(useUpdateCheck.getState().phase).toBe("restarting");
  });

  it("checks on every start, deletes legacy last-check key, and never calls check when off", async () => {
    signedBuild();
    localStorage.setItem(LEGACY_LAST_CHECK_KEY, String(Date.now()));
    checkMock.mockResolvedValueOnce(null);

    await runStartupUpdateCheck();
    expect(checkMock).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(LEGACY_LAST_CHECK_KEY)).toBeNull();

    // Second call on next start also checks (no 24h throttle).
    checkMock.mockResolvedValueOnce(null);
    await runStartupUpdateCheck();
    expect(checkMock).toHaveBeenCalledTimes(2);

    // Off -> zero calls.
    useUpdateCheck.getState().setAutoCheck(false);
    await runStartupUpdateCheck();
    expect(checkMock).toHaveBeenCalledTimes(2);
  });

  it("fails closed when isPortable rejects or is true (UPD-11)", async () => {
    signedBuild();
    useUpdateCheck.getState().setAutoInstall(true);
    checkMock.mockResolvedValueOnce({ version: "1.3.0" });
    isPortableMock.mockRejectedValueOnce(new Error("ipc failed"));

    await runStartupUpdateCheck();
    expect(useUpdateCheck.getState().portable).toBe(true);
    expect(useUpdateCheck.getState().activeDialog).toBe("prompt");
    expect(downloadMock).not.toHaveBeenCalled();
    expect(installMock).not.toHaveBeenCalled();
  });
});
