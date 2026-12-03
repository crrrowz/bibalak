import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { ipc } from "@/lib/ipc";
import type { AvailableUpdate, InstallKind, UpdateDownloadProgress } from "@/lib/platform";
import * as releasesModule from "@/lib/releases";
import { UpdateCheckHost } from "./UpdateCheckHost";
import { useUpdateCheck } from "./updateCheck";

const {
  checkMock,
  downloadMock,
  installMock,
  cancelMock,
  relaunchMock,
  isPortableMock,
  installKindMock,
  openReleasePageMock,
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
  openReleasePageMock: vi.fn<(url: string) => Promise<void>>(async () => {}),
}));

vi.mock("@/lib/platform", () => ({
  platform: {
    kind: "desktop",
    isAvailable: () => true,
    invoke: vi.fn(async (cmd: string) => {
      if (cmd === "app_info") {
        return { name: "Bibalak", version: "1.2.1", tauri_version: "2", media_dir: "" };
      }
      return null;
    }),
    updater: {
      check: () => checkMock(),
      download: (onProgress?: (p: UpdateDownloadProgress) => void, resource?: unknown) =>
        downloadMock(onProgress, resource),
      install: (resource?: unknown) => installMock(resource),
      cancelDownload: (resource?: unknown) => cancelMock(resource),
      relaunch: () => relaunchMock(),
      isPortable: () => isPortableMock(),
      installKind: () => installKindMock(),
      openReleasePage: (url: string) => openReleasePageMock(url),
    },
  },
}));

describe("UpdateCheckHost start flow (UPD2-B)", () => {
  beforeEach(() => {
    checkMock.mockReset().mockResolvedValue(null);
    downloadMock.mockReset().mockResolvedValue(undefined);
    installMock.mockReset().mockResolvedValue(undefined);
    cancelMock.mockReset().mockResolvedValue(undefined);
    relaunchMock.mockReset().mockResolvedValue(undefined);
    isPortableMock.mockReset().mockResolvedValue(false);
    installKindMock.mockReset().mockResolvedValue("nsis");
    openReleasePageMock.mockReset().mockResolvedValue(undefined);
    localStorage.clear();
    useUpdateCheck.getState().resetForTests?.();
    vi.spyOn(releasesModule, "updateManifestUrl").mockReturnValue(
      "https://github.com/crrrowz/bibalak/releases/latest/download/latest.json",
    );
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    vi.restoreAllMocks();
  });

  it("makes no network call when start check is off", async () => {
    useUpdateCheck.getState().setAutoCheck(false);
    render(<UpdateCheckHost />);
    await act(async () => {});
    expect(checkMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders nothing when no update is available", async () => {
    checkMock.mockResolvedValueOnce(null);
    render(<UpdateCheckHost />);
    await waitFor(() => expect(checkMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("stays silent on startup check error and logs console.warn", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkMock.mockRejectedValueOnce(new Error("timed out"));
    render(<UpdateCheckHost />);
    await waitFor(() => expect(warnSpy).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens Update dialog with rendered notes, permission hint, initial focus on Update now, and Later via Esc", async () => {
    installKindMock.mockResolvedValueOnce("msi");
    checkMock.mockResolvedValueOnce({
      version: "1.3.0",
      notes: "### Highlights\n- Faster **FSRS** queue",
    });

    render(<UpdateCheckHost />);

    const dialog = await screen.findByRole("dialog");
    expect(screen.getByText("Bibalak 1.3.0 is ready")).toBeInTheDocument();
    expect(screen.getByText(/You have/)).toBeInTheDocument();
    // Rendered notes without raw markdown syntax
    expect(screen.getByText("Highlights")).toBeInTheDocument();
    expect(screen.getByText("FSRS").tagName).toBe("STRONG");
    expect(dialog.innerHTML).not.toContain("###");
    expect(screen.getByText(/Windows will ask for permission/)).toBeInTheDocument();

    const updateNowBtn = screen.getByRole("button", { name: "Update now" });
    await waitFor(() => expect(updateNowBtn).toHaveFocus());
    expect(downloadMock).not.toHaveBeenCalled();

    // Esc acts as Later and suppresses further prompts in this session
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(useUpdateCheck.getState().promptDismissed).toBe(true);
    expect(useUpdateCheck.getState().phase).toBe("available");
  });

  it("auto-install on opens Progress dialog immediately and downloads without a click", async () => {
    useUpdateCheck.getState().setAutoInstall(true);
    checkMock.mockResolvedValueOnce({ version: "1.3.0" });
    let resolveDownload!: () => void;
    downloadMock.mockImplementationOnce(
      (onProgress) =>
        new Promise<void>((resolve) => {
          onProgress?.({ kind: "started", contentLength: 10 * 1024 * 1024 });
          onProgress?.({
            kind: "progress",
            chunkLength: 4 * 1024 * 1024,
            downloadedBytes: 4 * 1024 * 1024,
            contentLength: 10 * 1024 * 1024,
          });
          resolveDownload = resolve;
        }),
    );

    render(<UpdateCheckHost />);

    await waitFor(() => expect(downloadMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "Update now" })).not.toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");

    resolveDownload();
    await waitFor(() => expect(relaunchMock).toHaveBeenCalledTimes(1));
  });

  it("portable or rejected isPortable shows release page link only and never downloads", async () => {
    useUpdateCheck.getState().setAutoInstall(true);
    isPortableMock.mockRejectedValueOnce(new Error("boom"));
    checkMock.mockResolvedValueOnce({ version: "1.3.0" });

    render(<UpdateCheckHost />);

    expect(
      await screen.findByRole("button", { name: "Open the release page" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update now" })).not.toBeInTheDocument();
    expect(downloadMock).not.toHaveBeenCalled();
    expect(installMock).not.toHaveBeenCalled();
  });

  it("waits until onboarding is closed before checking for updates", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let onboardingCompleted = false;
    vi.spyOn(ipc, "getMotivationState").mockImplementation(
      async () =>
        ({
          onboarding_completed: onboardingCompleted,
        }) as never,
    );
    checkMock.mockResolvedValueOnce({ version: "1.3.0" });

    render(
      <QueryClientProvider client={qc}>
        <UpdateCheckHost />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(ipc.getMotivationState).toHaveBeenCalled());
    await act(async () => {});
    expect(checkMock).not.toHaveBeenCalled();

    onboardingCompleted = true;
    await act(async () => {
      await qc.invalidateQueries();
    });

    await waitFor(() => expect(checkMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Bibalak 1.3.0 is ready")).toBeInTheDocument();
  });

  it("busy guard waits until active React Query mutations finish before installing (UPD-04)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useUpdateCheck.getState().setAutoInstall(true);
    checkMock.mockResolvedValueOnce({ version: "1.3.0" });
    downloadMock.mockImplementationOnce(async (onProgress) => {
      onProgress?.({ kind: "finished" });
    });

    // Simulate an in-flight React Query mutation.
    let resolveMutation!: () => void;
    const mutation = qc.getMutationCache().build(qc, {
      mutationFn: () =>
        new Promise<void>((resolve) => {
          resolveMutation = resolve;
        }),
    });
    const mutPromise = mutation.execute(undefined);

    render(
      <QueryClientProvider client={qc}>
        <UpdateCheckHost />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Finishing your last change/)).toBeInTheDocument();
    expect(installMock).not.toHaveBeenCalled();

    await act(async () => {
      resolveMutation();
      await mutPromise;
    });

    await waitFor(() => expect(installMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(relaunchMock).toHaveBeenCalledTimes(1));
  });
});
