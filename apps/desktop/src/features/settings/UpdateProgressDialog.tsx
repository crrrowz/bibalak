import { QueryClientContext } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useContext, useId } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { formatBytes, formatNumber, t } from "@/lib/i18n";
import { platform } from "@/lib/platform";
import { latestReleasePageUrl, releasePageUrl } from "@/lib/releases";
import { useUpdateCheck, type DialogOwner } from "./updateCheck";
import { installPermissionHint, updateErrorText } from "./updateErrors";

/**
 * Shared modal progress dialog for downloading, installing, restarting, and
 * mapped error recovery across startup auto-install, Settings, and F15.
 */
export function UpdateProgressDialog({ owner }: { owner: DialogOwner }) {
  const titleId = useId();
  const queryClient = useContext(QueryClientContext);

  const activeDialog = useUpdateCheck((s) => s.activeDialog);
  const dialogOwner = useUpdateCheck((s) => s.dialogOwner);
  const phase = useUpdateCheck((s) => s.phase);
  const available = useUpdateCheck((s) => s.available);
  const progress = useUpdateCheck((s) => s.progress);
  const waitingForMutations = useUpdateCheck((s) => s.waitingForMutations);
  const error = useUpdateCheck((s) => s.error);
  const installKind = useUpdateCheck((s) => s.installKind);
  const cancelDownload = useUpdateCheck((s) => s.cancelDownload);
  const closeProgress = useUpdateCheck((s) => s.closeProgress);
  const retry = useUpdateCheck((s) => s.retry);

  const open = activeDialog === "progress" && dialogOwner === owner;
  if (!open) return null;

  const isInstallingOrRestarting = phase === "installing" || phase === "restarting";
  const isError = phase === "error";
  const isDownloading = phase === "downloading" || phase === "checking";

  const canClose = !isInstallingOrRestarting;
  const handleClose = () => {
    if (phase === "downloading") {
      void cancelDownload();
    } else if (canClose) {
      closeProgress();
    }
  };

  const percent = progress?.percent ?? null;
  const downloadedBytes = progress?.downloadedBytes ?? 0;
  const contentLength = progress?.contentLength ?? null;
  const permissionHint = installPermissionHint(installKind);
  const downloadPageUrl = available?.version
    ? releasePageUrl(available.version)
    : latestReleasePageUrl();

  let stageLabel = t("settings.updates.checking");
  if (phase === "downloading") {
    stageLabel = t("settings.updates.downloadingTitle");
  } else if (phase === "installing") {
    stageLabel = waitingForMutations
      ? t("settings.updates.finishingChange")
      : t("settings.updates.installingNotice");
  } else if (phase === "restarting") {
    stageLabel = t("settings.updates.restarting");
  }

  let sizeLine: string | null = null;
  if (phase === "downloading" && progress) {
    sizeLine =
      contentLength !== null && contentLength > 0
        ? t("settings.updates.bytesOf", {
            done: formatBytes(downloadedBytes),
            total: formatBytes(contentLength),
          })
        : t("settings.updates.bytesDownloaded", { done: formatBytes(downloadedBytes) });
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      ariaLabelledBy={titleId}
      closeOnEscape={canClose}
      closeOnBackdrop={isError}
      className="max-w-md p-6"
    >
      <h2 id={titleId} className="text-base font-semibold text-foreground">
        {t("settings.updates.progressTitle")}
      </h2>

      {isError && error ? (
        <div className="mt-4 space-y-4">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="size-4" aria-hidden="true" />
            </span>
            <p role="alert" className="text-sm text-foreground leading-relaxed">
              {updateErrorText(error.kind)}
            </p>
          </div>

          {error.raw ? (
            <details className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
              <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground">
                {t("settings.updates.details")}
              </summary>
              <pre
                dir="ltr"
                className="mt-2 max-h-32 overflow-auto font-mono text-xs text-muted-foreground whitespace-pre-wrap break-words select-text"
              >
                {error.raw}
              </pre>
            </details>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={closeProgress}>
              {t("common.close")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void platform.updater.openReleasePage(downloadPageUrl)}
            >
              {t("settings.updates.openReleasePage")}
            </Button>
            <Button size="sm" onClick={() => void retry(queryClient)}>
              {t("settings.updates.tryAgain")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium text-foreground" aria-live="polite">
                {stageLabel}
              </span>
              {phase === "downloading" && percent !== null && (
                <span className="tnum text-xs text-muted-foreground" dir="ltr">
                  {formatNumber(percent)}%
                </span>
              )}
            </div>

            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={phase === "downloading" && percent !== null ? percent : undefined}
              className="h-2 w-full overflow-hidden rounded-full bg-secondary"
            >
              {phase === "downloading" && percent !== null ? (
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-150"
                  style={{ width: `${percent}%` }}
                />
              ) : (
                <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
              )}
            </div>

            {sizeLine ? (
              <p className="tnum text-xs text-muted-foreground" aria-live="polite">
                {sizeLine}
              </p>
            ) : null}
          </div>

          {phase === "installing" && permissionHint ? (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground leading-relaxed">
              {permissionHint}
            </p>
          ) : null}

          {isDownloading ? (
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => void cancelDownload()}>
                {t("common.cancel")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
