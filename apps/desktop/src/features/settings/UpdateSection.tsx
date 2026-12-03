import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { Button } from "@/components/ui/button";
import {
  SettingsCard,
  SettingsSectionHeader,
  SettingsToggleRow,
} from "@/components/ui/settings-kit";
import { formatDate, t } from "@/lib/i18n";
import { errorMessage, ipc } from "@/lib/ipc";
import { platform } from "@/lib/platform";
import { queryKeys } from "@/lib/queryKeys";
import { latestReleasePageUrl, releasePageUrl, updateManifestUrl } from "@/lib/releases";
import { ReleaseNotes } from "./ReleaseNotes";
import { Spinner } from "./SettingsSpinner";
import { UpdateProgressDialog } from "./UpdateProgressDialog";
import { useUpdateCheck } from "./updateCheck";
import { installPermissionHint, updateErrorText } from "./updateErrors";

export function UpdateSection() {
  const queryClient = useContext(QueryClientContext);
  const phase = useUpdateCheck((s) => s.phase);
  const activeDialog = useUpdateCheck((s) => s.activeDialog);
  const available = useUpdateCheck((s) => s.available);
  const error = useUpdateCheck((s) => s.error);
  const installKind = useUpdateCheck((s) => s.installKind);
  const autoCheck = useUpdateCheck((s) => s.autoCheck);
  const autoInstall = useUpdateCheck((s) => s.autoInstall);
  const setAutoCheck = useUpdateCheck((s) => s.setAutoCheck);
  const setAutoInstall = useUpdateCheck((s) => s.setAutoInstall);
  const checkForUpdate = useUpdateCheck((s) => s.check);
  const startInstall = useUpdateCheck((s) => s.startInstall);
  const retry = useUpdateCheck((s) => s.retry);

  const appInfoQuery = useQuery({ queryKey: queryKeys.appInfo, queryFn: ipc.appInfo });
  // A portable copy never installs updates itself (ADR-006, UPD-11 fail closed).
  const portableQuery = useQuery({
    queryKey: queryKeys.isPortable,
    queryFn: () => platform.updater.isPortable(),
    staleTime: Infinity,
  });
  const portable = portableQuery.data !== false;

  const manifestUrl = updateManifestUrl();
  const checking = phase === "checking";
  const busy =
    phase === "checking" ||
    phase === "downloading" ||
    phase === "installing" ||
    phase === "restarting";
  const autoInstallDisabled = !autoCheck || portable;
  const autoInstallHint = portable
    ? t("settings.updates.autoInstallDisabledPortable")
    : !autoCheck
      ? t("settings.updates.autoInstallDisabledOff")
      : t("settings.updates.autoInstallHint");
  const permissionHint = !portable ? installPermissionHint(installKind) : null;

  async function openReleasePage(url: string) {
    try {
      await platform.updater.openReleasePage(url);
    } catch (e) {
      useUpdateCheck.setState({
        phase: "error",
        error: { kind: "unknown", raw: errorMessage(e) },
      });
    }
  }

  return (
    <SettingsCard className="space-y-3">
      <div>
        <SettingsSectionHeader title={t("settings.updates.cardTitle")} />
        <p className="text-xs text-muted-foreground mt-1">
          {t("settings.updates.current")}{" "}
          <bdi dir="ltr" className="font-mono">
            {appInfoQuery.data?.version ?? __APP_VERSION__}
          </bdi>
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {t("settings.updates.buildLabel")} <bdi dir="ltr">{__BUILD_SHA__}</bdi> ·{" "}
          <bdi>
            {formatDate(new Date(__BUILD_DATE__), {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </bdi>
        </p>
      </div>
      {manifestUrl ? (
        <>
          <SettingsToggleRow
            label={t("settings.updates.autoCheck")}
            checked={autoCheck}
            onToggle={setAutoCheck}
          />
          <SettingsToggleRow
            divider
            label={t("settings.updates.autoInstall")}
            hint={autoInstallHint}
            checked={!autoInstallDisabled && autoInstall}
            disabled={autoInstallDisabled}
            onToggle={setAutoInstall}
          />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void checkForUpdate()}>
            {checking && <Spinner />}
            {checking ? t("settings.updates.checking") : t("settings.updates.check")}
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("settings.updates.noSiteBefore")}{" "}
          <bdi dir="ltr" className="font-mono">
            {"github.com/crrrowz/bibalak/releases"}
          </bdi>
        </p>
      )}
      {phase === "upToDate" && (
        <p className="text-sm text-green-600 dark:text-green-400" aria-live="polite">
          {t("settings.updates.upToDate")}
        </p>
      )}
      {available &&
        (phase === "available" ||
          phase === "downloading" ||
          phase === "installing" ||
          phase === "restarting") && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2 text-sm">
            <p className="font-medium">
              {portable
                ? t("settings.updates.portableAvailableBefore")
                : t("settings.updates.availableBefore")}{" "}
              <span className="font-mono">{available.version}</span>{" "}
              {portable
                ? t("settings.updates.portableAvailableAfter")
                : t("settings.updates.availableAfter")}
            </p>
            {available.notes?.trim() ? <ReleaseNotes notes={available.notes} /> : null}
            {permissionHint ? (
              <p className="text-xs text-muted-foreground">{permissionHint}</p>
            ) : null}
            <div className="flex items-center gap-3">
              {portable ? (
                <Button
                  size="sm"
                  onClick={() => void openReleasePage(releasePageUrl(available.version))}
                >
                  {t("settings.updates.openReleasePage")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void startInstall("settings", queryClient)}
                >
                  {t("settings.updates.install")}
                </Button>
              )}
            </div>
            {portable && (
              <p className="text-xs text-muted-foreground">{t("settings.updates.portableHint")}</p>
            )}
          </div>
        )}
      {phase === "error" && error && activeDialog !== "progress" && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {updateErrorText(error.kind)}
          </p>
          {error.raw ? (
            <details className="text-xs">
              <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
                {t("settings.updates.details")}
              </summary>
              <pre
                dir="ltr"
                className="mt-1.5 max-h-28 overflow-auto font-mono text-xs text-muted-foreground whitespace-pre-wrap break-words select-text"
              >
                {error.raw}
              </pre>
            </details>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void retry(queryClient)}>
              {t("settings.updates.tryAgain")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                void openReleasePage(
                  available?.version ? releasePageUrl(available.version) : latestReleasePageUrl(),
                )
              }
            >
              {t("settings.updates.openReleasePage")}
            </Button>
          </div>
        </div>
      )}
      <UpdateProgressDialog owner="settings" />
    </SettingsCard>
  );
}
