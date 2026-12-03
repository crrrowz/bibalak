import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import { ipc } from "@/lib/ipc";
import { platform } from "@/lib/platform";
import { queryKeys } from "@/lib/queryKeys";
import { releasePageUrl } from "@/lib/releases";
import { ReleaseNotes } from "./ReleaseNotes";
import { useUpdateCheck } from "./updateCheck";
import { installPermissionHint } from "./updateErrors";

function QueryCurrentVersion({ open }: { open: boolean }) {
  const appInfoQuery = useQuery({
    queryKey: queryKeys.appInfo,
    queryFn: ipc.appInfo,
    enabled: open,
  });
  const current = appInfoQuery.data?.version ?? __APP_VERSION__;
  const [before = "", after = ""] = t("settings.updates.dialogCurrent", {
    current: "\0",
  }).split("\0");
  return (
    <p className="text-xs text-muted-foreground">
      {before}
      <bdi dir="ltr" className="font-mono">
        {current}
      </bdi>
      {after}
    </p>
  );
}

/**
 * Startup prompt asking whether to install a newly available update now or later
 * (or linking to the release page for portable copies).
 */
export function UpdateDialog({ onStartInstall }: { onStartInstall: () => void }) {
  const titleId = useId();
  const primaryRef = useRef<HTMLButtonElement>(null);
  const queryClient = useContext(QueryClientContext);

  const activeDialog = useUpdateCheck((s) => s.activeDialog);
  const available = useUpdateCheck((s) => s.available);
  const portable = useUpdateCheck((s) => s.portable);
  const installKind = useUpdateCheck((s) => s.installKind);
  const dismissPrompt = useUpdateCheck((s) => s.dismissPrompt);

  const open = activeDialog === "prompt" && available !== null;
  const isPortableCopy = portable !== false;
  const permissionHint = !isPortableCopy ? installPermissionHint(installKind) : null;

  useEffect(() => {
    if (!open) return;
    primaryRef.current?.focus();
  }, [open]);

  if (!open || !available) return null;

  return (
    <Dialog
      open={open}
      onClose={dismissPrompt}
      ariaLabelledBy={titleId}
      closeOnEscape
      closeOnBackdrop
      className="max-w-md p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id={titleId} className="text-base font-semibold text-foreground">
            {t("settings.updates.dialogTitle", { version: available.version })}
          </h2>
          {queryClient ? (
            <QueryCurrentVersion open={open} />
          ) : (
            (() => {
              const [before = "", after = ""] = t("settings.updates.dialogCurrent", {
                current: "\0",
              }).split("\0");
              return (
                <p className="text-xs text-muted-foreground">
                  {before}
                  <bdi dir="ltr" className="font-mono">
                    {__APP_VERSION__}
                  </bdi>
                  {after}
                </p>
              );
            })()
          )}
        </div>
        <button
          type="button"
          onClick={dismissPrompt}
          aria-label={t("common.close")}
          className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {available.notes?.trim() ? (
        <div className="mt-4">
          <ReleaseNotes notes={available.notes} />
        </div>
      ) : null}

      {isPortableCopy ? (
        <p className="mt-4 text-xs text-muted-foreground leading-relaxed">
          {t("settings.updates.portableHint")}
        </p>
      ) : permissionHint ? (
        <p className="mt-4 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground leading-relaxed">
          {permissionHint}
        </p>
      ) : null}

      <div className="mt-5 flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={dismissPrompt}>
          {t("settings.updates.later")}
        </Button>
        {isPortableCopy ? (
          <Button
            ref={primaryRef}
            size="sm"
            onClick={() => {
              void platform.updater.openReleasePage(releasePageUrl(available.version));
              dismissPrompt();
            }}
          >
            {t("settings.updates.openReleasePage")}
          </Button>
        ) : (
          <Button ref={primaryRef} size="sm" onClick={onStartInstall}>
            {t("settings.updates.updateNow")}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
