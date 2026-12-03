import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useState } from "react";
import { Download, FolderOpen, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/lib/i18n";
import { errorMessage, ipc } from "@/lib/ipc";
import { platform } from "@/lib/platform";
import { queryKeys } from "@/lib/queryKeys";
import { latestReleasePageUrl, releasePageUrl, updateManifestUrl } from "@/lib/releases";
import { UpdateProgressDialog } from "@/features/settings/UpdateProgressDialog";
import { useUpdateCheck } from "@/features/settings/updateCheck";
import { updateErrorText } from "@/features/settings/updateErrors";
import { deriveDataDir } from "@/features/settings/settingsUtils";

/**
 * Ways out of the startup error screen (F15). When the collection is newer
 * than this build, the app cannot open it, so the screen itself checks for an
 * update, installs it and restarts; it also links to the download page and
 * opens the data folder. Nothing here touches the collection.
 */
export function StartupUpdateActions({ canUpdate }: { canUpdate: boolean }) {
  const queryClient = useContext(QueryClientContext);
  const manifestUrl = updateManifestUrl();
  const updatable = canUpdate && manifestUrl !== null;

  const phase = useUpdateCheck((s) => s.phase);
  const activeDialog = useUpdateCheck((s) => s.activeDialog);
  const available = useUpdateCheck((s) => s.available);
  const error = useUpdateCheck((s) => s.error);
  const check = useUpdateCheck((s) => s.check);
  const startInstall = useUpdateCheck((s) => s.startInstall);
  const [actionError, setActionError] = useState<string | null>(null);

  const portableQuery = useQuery({
    queryKey: queryKeys.isPortable,
    queryFn: () => platform.updater.isPortable(),
    staleTime: Infinity,
  });
  const portable = portableQuery.data !== false;
  const appInfoQuery = useQuery({ queryKey: queryKeys.appInfo, queryFn: ipc.appInfo });
  const dataDir = appInfoQuery.data?.media_dir ? deriveDataDir(appInfoQuery.data.media_dir) : "";

  useEffect(() => {
    if (updatable) void useUpdateCheck.getState().check();
  }, [updatable]);

  const checking = phase === "checking";
  const busy =
    phase === "checking" ||
    phase === "downloading" ||
    phase === "installing" ||
    phase === "restarting";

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
      {updatable &&
        available &&
        (phase === "available" ||
          phase === "downloading" ||
          phase === "installing" ||
          phase === "restarting") && (
          <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
            <p className="font-medium">
              {t("safe.update.available", { version: available.version })}
            </p>
            {portable ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {t("settings.updates.portableHint")}
                </p>
                <Button size="sm" onClick={() => void openPage(releasePageUrl(available.version))}>
                  {t("settings.updates.openReleasePage")}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void startInstall("startup", queryClient)}
              >
                {t("settings.updates.install")}
              </Button>
            )}
          </div>
        )}
      {updatable && phase === "upToDate" && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {t("safe.update.noneFound")}
        </p>
      )}
      {updatable && phase === "error" && error && activeDialog !== "progress" && (
        <p role="alert" className="text-sm text-destructive" dir="auto">
          {updateErrorText(error.kind)}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-destructive" dir="auto">
          {actionError}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {updatable && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void check()}>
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
      <UpdateProgressDialog owner="startup" />
    </div>
  );
}
