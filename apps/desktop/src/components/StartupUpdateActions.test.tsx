import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/releases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/releases")>();
  return {
    ...actual,
    updateManifestUrl: vi.fn(() => "https://example.test/latest.json"),
  };
});

import { StartupErrorGate } from "./StartupErrorScreen";
import { platform } from "@/lib/platform";
import { setLocale } from "@/lib/i18n";
import { updateManifestUrl } from "@/lib/releases";
import { useUpdateCheck } from "@/features/settings/updateCheck";

const SCHEMA_TOO_NEW = {
  kind: "schema_too_new",
  found: 18,
  supported: 15,
  message: "collection was saved by a newer Bibalak (schema v18, supported v15)",
};

function mockInvoke(startupError: unknown = SCHEMA_TOO_NEW) {
  return vi.spyOn(platform, "invoke").mockImplementation(async (cmd: string) => {
    if (cmd === "get_startup_error") return startupError as never;
    if (cmd === "app_info") {
      return {
        name: "Bibalak",
        version: "1.1.1",
        tauri_version: "2",
        media_dir: "C:\\Users\\u\\AppData\\Roaming\\com.bibalak.desktop\\collection.media",
      } as never;
    }
    return null as never;
  });
}

function renderGate() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(platform, "isAvailable").mockReturnValue(true);
  return render(
    <QueryClientProvider client={queryClient}>
      <StartupErrorGate>
        <div>App Content</div>
      </StartupErrorGate>
    </QueryClientProvider>,
  );
}

describe("StartupUpdateActions (F15): the update-to-open screen is not a dead end", () => {
  beforeEach(() => {
    useUpdateCheck.getState().resetForTests?.();
    vi.mocked(updateManifestUrl).mockReturnValue("https://example.test/latest.json");
    vi.spyOn(platform.updater, "isPortable").mockResolvedValue(false);
    vi.spyOn(platform.updater, "installKind").mockResolvedValue("nsis");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setLocale("en");
  });

  it("checks for an update on its own and downloads, installs, and restarts from the screen", async () => {
    mockInvoke();
    const check = vi
      .spyOn(platform.updater, "check")
      .mockResolvedValue({ version: "1.2.1", notes: "Card Studio" });
    const download = vi
      .spyOn(platform.updater, "download")
      .mockImplementation(async (onProgress) => {
        onProgress?.({
          kind: "progress",
          chunkLength: 50,
          downloadedBytes: 50,
          contentLength: 100,
        });
        onProgress?.({ kind: "finished" });
      });
    const install = vi.spyOn(platform.updater, "install").mockResolvedValue();
    const relaunch = vi.spyOn(platform.updater, "relaunch").mockResolvedValue();

    renderGate();

    expect(await screen.findByText(/Bibalak 1\.2\.1 is available/i)).toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(1);

    fireEvent.click(await screen.findByRole("button", { name: /Update and restart/i }));
    await waitFor(() => expect(relaunch).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it("says when no newer version is found and offers the download page and a manual re-check", async () => {
    mockInvoke();
    const check = vi.spyOn(platform.updater, "check").mockResolvedValue(null);
    const openPage = vi.spyOn(platform.updater, "openReleasePage").mockResolvedValue();

    renderGate();

    expect(await screen.findByText(/No newer version was found/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Check for updates/i }));
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole("button", { name: /Download from the website/i }));
    await waitFor(() => expect(openPage).toHaveBeenCalledTimes(1));
    expect(openPage.mock.calls[0]![0]).toMatch(/github\.com\/.+\/releases\/latest$/);
  });

  it("shows a mapped check error and keeps the download page", async () => {
    mockInvoke();
    vi.spyOn(platform.updater, "check").mockRejectedValue(
      new Error("error sending request: timed out"),
    );

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent(/connection/i);
    expect(screen.getByRole("button", { name: /Download from the website/i })).toBeInTheDocument();
  });

  it("opens the data folder", async () => {
    mockInvoke();
    vi.spyOn(platform.updater, "check").mockResolvedValue(null);
    const openPath = vi.fn().mockResolvedValue(undefined);
    platform.openPath = openPath;

    renderGate();

    fireEvent.click(await screen.findByRole("button", { name: /Open data folder/i }));
    await waitFor(() =>
      expect(openPath).toHaveBeenCalledWith("C:\\Users\\u\\AppData\\Roaming\\com.bibalak.desktop"),
    );
  });

  it("a build that cannot update itself offers only the download page", async () => {
    vi.mocked(updateManifestUrl).mockReturnValue(null);
    mockInvoke();
    const check = vi.spyOn(platform.updater, "check");

    renderGate();

    expect(await screen.findByText(/This copy cannot update itself/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Check for updates/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download from the website/i })).toBeInTheDocument();
    expect(check).not.toHaveBeenCalled();
  });

  it("a portable copy links to the release page instead of installing", async () => {
    mockInvoke();
    vi.spyOn(platform.updater, "isPortable").mockResolvedValue(true);
    vi.spyOn(platform.updater, "check").mockResolvedValue({ version: "1.2.1" });
    const download = vi.spyOn(platform.updater, "download");
    const install = vi.spyOn(platform.updater, "install");

    renderGate();

    expect(await screen.findByText(/Bibalak 1\.2\.1 is available/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Update and restart/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open the release page/i })).toBeInTheDocument();
    expect(download).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it("fails closed when isPortable rejects on the startup error screen (UPD-11)", async () => {
    mockInvoke();
    vi.spyOn(platform.updater, "isPortable").mockRejectedValue(new Error("ipc failed"));
    vi.spyOn(platform.updater, "check").mockResolvedValue({ version: "1.2.1" });
    const download = vi.spyOn(platform.updater, "download");

    renderGate();

    expect(await screen.findByText(/Bibalak 1\.2\.1 is available/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Update and restart/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open the release page/i })).toBeInTheDocument();
    expect(download).not.toHaveBeenCalled();
  });

  it("the open-failed screen offers the data folder but no update check", async () => {
    mockInvoke({ kind: "open_failed", found: null, supported: null, message: "locked" });
    const check = vi.spyOn(platform.updater, "check");

    renderGate();

    expect(await screen.findByRole("button", { name: /Open data folder/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Check for updates/i })).not.toBeInTheDocument();
    expect(check).not.toHaveBeenCalled();
  });

  it("is translated in Arabic", async () => {
    setLocale("ar");
    mockInvoke();
    vi.spyOn(platform.updater, "check").mockResolvedValue({ version: "1.2.1" });

    renderGate();

    expect(await screen.findByText(/الإصدار 1\.2\.1 متوفّر/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "فتح مجلد البيانات" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "التنزيل من الموقع" })).toBeInTheDocument();
  });
});
