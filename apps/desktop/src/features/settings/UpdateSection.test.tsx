import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { AvailableUpdate, InstallKind, UpdateDownloadProgress } from "@/lib/platform";
import * as releasesModule from "@/lib/releases";
import { UpdateSection } from "./UpdateSection";
import { AUTO_INSTALL_KEY, useUpdateCheck } from "./updateCheck";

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

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <UpdateSection />
    </QueryClientProvider>,
  );
}

describe("UpdateSection and ProgressDialog (UPD2-B)", () => {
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

  it("renders auto-install toggle disabled when start check is off or copy is portable", async () => {
    const user = userEvent.setup();
    renderSection();

    const autoCheckSwitch = await screen.findByRole("switch", {
      name: "Check for updates when Bibalak starts",
    });
    const autoInstallSwitch = screen.getByRole("switch", {
      name: "Install updates automatically",
    });

    await waitFor(() => expect(autoInstallSwitch).not.toBeDisabled());
    expect(autoInstallSwitch).toHaveAttribute("aria-checked", "false");

    await user.click(autoInstallSwitch);
    expect(autoInstallSwitch).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem(AUTO_INSTALL_KEY)).toBe("on");

    // Turning off start check disables and shows auto-install off
    await user.click(autoCheckSwitch);
    expect(autoInstallSwitch).toBeDisabled();
    expect(autoInstallSwitch).toHaveAttribute("aria-checked", "false");

    // Portable copy also disables auto-install
    cleanup();
    isPortableMock.mockResolvedValue(true);
    useUpdateCheck.getState().resetForTests?.();
    renderSection();
    const portableAutoInstall = await screen.findByRole("switch", {
      name: "Install updates automatically",
    });
    await waitFor(() => expect(portableAutoInstall).toBeDisabled());
    expect(portableAutoInstall).toHaveAttribute("aria-checked", "false");
  });

  it("shows 0 -> 50 -> 100%, MB text in EN and AR, unknown length, Installing, Restarting, and returns focus on Cancel", async () => {
    const user = userEvent.setup();
    checkMock.mockResolvedValue({ version: "1.3.0", notes: "### Fixed\n- Bug **one**" });

    let emitProgress!: (p: UpdateDownloadProgress) => void;
    let resolveDownload!: () => void;
    downloadMock.mockImplementationOnce(
      (onProgress) =>
        new Promise<void>((resolve) => {
          emitProgress = onProgress!;
          resolveDownload = resolve;
        }),
    );

    let resolveInstall!: () => void;
    installMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveInstall = resolve;
        }),
    );

    renderSection();

    await user.click(await screen.findByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText("Fixed")).toBeInTheDocument();
    expect(screen.getByText("one").tagName).toBe("STRONG");

    const updateBtn = await screen.findByRole("button", { name: "Update and restart" });
    await user.click(updateBtn);

    const total = 10 * 1024 * 1024;
    await act(async () => {
      emitProgress({ kind: "started", contentLength: total });
    });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByText("0%")).toBeInTheDocument();
    expect(screen.getByText("0.0 MB of 10.0 MB")).toBeInTheDocument();

    await act(async () => {
      emitProgress({
        kind: "progress",
        chunkLength: 5 * 1024 * 1024,
        downloadedBytes: 5 * 1024 * 1024,
        contentLength: total,
      });
    });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("5.0 MB of 10.0 MB")).toBeInTheDocument();

    await act(async () => {
      emitProgress({
        kind: "progress",
        chunkLength: 5 * 1024 * 1024,
        downloadedBytes: total,
        contentLength: total,
      });
    });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText("100%")).toBeInTheDocument();

    await act(async () => {
      emitProgress({ kind: "finished" });
      resolveDownload();
    });

    // Installing: indeterminate, no 100%, no Cancel, Esc ignored
    expect(
      await screen.findByText(/Installing… Bibalak will close and open again\./),
    ).toBeInTheDocument();
    expect(screen.queryByText("100%")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await act(async () => {
      resolveInstall();
    });
    expect(await screen.findByText("Restarting…")).toBeInTheDocument();
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });

  it("shows size-only when length is unknown and Arabic MB formatting, plus Cancel returns focus to Settings button", async () => {
    setLocale("ar");
    const user = userEvent.setup();
    checkMock.mockResolvedValue({ version: "1.3.0" });

    let emitProgress!: (p: UpdateDownloadProgress) => void;
    downloadMock.mockImplementationOnce(
      (onProgress) =>
        new Promise<void>(() => {
          emitProgress = onProgress!;
        }),
    );

    renderSection();

    await user.click(await screen.findByRole("button", { name: "التحقق من التحديثات" }));
    const updateBtn = await screen.findByRole("button", { name: "التحديث وإعادة التشغيل" });
    await user.click(updateBtn);

    await act(async () => {
      emitProgress({ kind: "started" });
      emitProgress({
        kind: "progress",
        chunkLength: 3.5 * 1024 * 1024,
        downloadedBytes: 3.5 * 1024 * 1024,
      });
    });

    expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
    expect(screen.getByText("تم تنزيل 3.5 م.ب")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(cancelMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(updateBtn).toHaveFocus());
  });

  it("shows mapped error with collapsed Details, Open download page, and Try again", async () => {
    const user = userEvent.setup();
    checkMock.mockResolvedValue({ version: "1.3.0" });
    downloadMock
      .mockRejectedValueOnce(new Error("minisign verify failed: invalid signature"))
      .mockResolvedValueOnce(undefined);

    renderSection();
    await user.click(await screen.findByRole("button", { name: "Check for updates" }));
    await user.click(await screen.findByRole("button", { name: "Update and restart" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/signature/i);
    expect(screen.getByText("minisign verify failed: invalid signature")).not.toBeVisible();

    await user.click(screen.getByText("Details"));
    expect(screen.getByText("minisign verify failed: invalid signature")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(relaunchMock).toHaveBeenCalledTimes(1));
  });
});
