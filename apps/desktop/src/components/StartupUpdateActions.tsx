import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FolderOpen, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/lib/i18n";
import { errorMessage, ipc } from "@/lib/ipc";
import { platform } from "@/lib/platform";
import { queryKeys } from "@/lib/queryKeys";
import { latestReleasePageUrl, releasePageUrl, updateManifestUrl } from "@/lib/releases";
import { useUpdateCheck } from "@/features/settings/updateCheck";
import { deriveDataDir } from "@/features/settings/settingsUtils";

/**
 * Ways out of the startup error screen (F15). When the collection is newer
 * than this build, the app cannot open it, so the screen itself checks for an
 * update, installs it and restarts; it also links to the download page and
 * opens the data folder. Nothing here touches the collection.
 */
export function StartupUpdateActions({ canUpdate }: { canUpdate: boolean }) {
  const manifestUrl = updateManifestUrl();
  const updatable = canUpdate && manifestUrl !== null;
  const checking = useUpdateCheck((s) => s.checking);
  const result = useUpdateCheck((s) => s.result);
  const check = useUpdateCheck((s) => s.check);
  const setResult = useUpdateCheck((s) => s.setResult);
  const [installing, setInstalling] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const portableQuery = useQuery({
    queryKey: queryKeys.isPortable,
    queryFn: () => platform.updater.isPortable(),
    staleTime: Infinity,
  });
  const portable = portableQuery.data === true;
  const appInfoQuery = useQuery({ queryKey: queryKeys.appInfo, queryFn: ipc.appInfo });
  const dataDir = appInfoQuery.data?.media_dir ? deriveDataDir(appInfoQuery.data.media_dir) : "";

  useEffect(() => {
    if (updatable) void useUpdateCheck.getState().check();
  }, [updatable]);

  async function installAndRestart() {
    setInstalling(true);
    setDownloadPercent(null);
    try {
      await platform.updater.downloadAndInstall((progress) => {
        if (progress.kind === "progress" && progress.contentLength && progress.contentLength > 0) {
          setDownloadPercent(
            Math.min(100, Math.round((progress.downloadedBytes / progress.contentLength) * 100)),
          );
        }
      });
      await platform.updater.relaunch();
    } catch (e) {
      setResult({ kind: "error", message: errorMessage(e) });
    } finally {
      setInstalling(false);
      setDownloadPercent(null);
    }
  }

  async function openPage(url: string) {
    setActionError(null);
    try {
      await platform.updater.openReleasePage(url);
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  async function openDataFolder() {
    setActionError(null);
    try {
      await platform.openPath?.(dataDir);
    } catch (e) {
      setActionError(errorMessage(e) || t("settings.about.openFailed"));
    }
  }

  return (
    <div className="space-y-3 pt-1">
      {canUpdate && !updatable && (
        <p className="text-sm text-muted-foreground">{t("safe.update.cannotUpdate")}</p>
      )}
      {updatable && result?.kind === "available" && (
        <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
          <p className="font-medium">{t("safe.update.available", { version: result.version })}</p>
          {portable ? (
            <>
              <p className="text-xs text-muted-foreground">{t("settings.updates.portableHint")}</p>
              <Button size="sm" onClick={() => void openPage(releasePageUrl(result.version))}>
                {t("settings.updates.openReleasePage")}
              </Button>
            </>
          ) : (
            <Button size="sm" disabled={installing} onClick={() => void installAndRestart()}>
              {installing && <Spinner size="md" />}
              {installing
                ? downloadPercent !== null
                  ? t("settings.updates.downloading", { percent: downloadPercent })
                  : t("settings.updates.installing")
                : t("settings.updates.install")}
            </Button>
          )}
        </div>
      )}
      {updatable && result?.kind === "up-to-date" && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {t("safe.update.noneFound")}
        </p>
      )}
      {updatable && result?.kind === "error" && (
        <p role="alert" className="text-sm text-destructive" dir="auto">
          {result.message}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-destructive" dir="auto">
          {actionError}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {updatable && (
          <Button
            size="sm"
            variant="outline"
            disabled={checking || installing}
            onClick={() => void check()}
          >
            {checking ? <Spinner size="md" /> : <RefreshCw className="size-4" aria-hidden="true" />}
            {checking ? t("settings.updates.checking") : t("settings.updates.check")}
          </Button>
        )}
        {canUpdate && (
          <Button size="sm" variant="outline" onClick={() => void openPage(latestReleasePageUrl())}>
            <Download className="size-4" aria-hidden="true" />
            {t("safe.update.download")}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={!dataDir} onClick={() => void openDataFolder()}>
          <FolderOpen className="size-4" aria-hidden="true" />
          {t("safe.update.openDataFolder")}
        </Button>
      </div>
    </div>
  );
}
