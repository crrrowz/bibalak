import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RemoteImagesPolicy } from "@bibalak/ipc-types";
import { Button } from "@/components/ui/button";
import { SettingsCard, SettingsSectionHeader } from "@/components/ui/settings-kit";
import { t } from "@/lib/i18n";
import { errorMessage, ipc, isTauri } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { handleRadioGroupKeyDown } from "@/lib/radioGroupKeys";
import type { LocaleKey } from "@/locales/en";

const POLICIES: { value: RemoteImagesPolicy; labelKey: LocaleKey }[] = [
  { value: "ask", labelKey: "settings.privacy.remoteImages.ask" },
  { value: "always_block", labelKey: "settings.privacy.remoteImages.alwaysBlock" },
];
const POLICY_VALUES = POLICIES.map((p) => p.value);

export function PrivacySection() {
  const tauri = isTauri();
  const queryClient = useQueryClient();
  const [statusMsg, setStatusMsg] = useState("");

  const prefsQuery = useQuery({
    queryKey: queryKeys.collectionPrefs,
    queryFn: ipc.getCollectionPrefs,
    enabled: tauri,
  });

  const policy: RemoteImagesPolicy = prefsQuery.data?.remote_images_policy ?? "ask";

  const saveMut = useMutation({
    mutationFn: (remote_images_policy: RemoteImagesPolicy) =>
      ipc.setCollectionPrefs({
        rollover_hour: prefsQuery.data?.rollover_hour ?? 4,
        remote_images_policy,
      }),
    onSuccess: async () => {
      setStatusMsg(t("settings.saved"));
      await queryClient.invalidateQueries({ queryKey: queryKeys.collectionPrefs });
    },
    onError: (e) => setStatusMsg(errorMessage(e)),
  });

  const selectPolicy = (next: RemoteImagesPolicy) => {
    if (!tauri || saveMut.isPending) return;
    saveMut.mutate(next);
  };

  return (
    <SettingsCard>
      <SettingsSectionHeader
        title={t("settings.privacy.remoteImagesTitle")}
        description={t("settings.privacy.remoteImagesDesc")}
      />
      <div className="space-y-2.5">
        <div
          className="flex flex-wrap gap-2"
          role="radiogroup"
          aria-label={t("settings.privacy.remoteImagesTitle")}
        >
          {POLICIES.map((option, idx) => (
            <Button
              key={option.value}
              type="button"
              variant={policy === option.value ? "default" : "outline"}
              size="sm"
              role="radio"
              aria-checked={policy === option.value}
              tabIndex={policy === option.value ? 0 : -1}
              disabled={!tauri || saveMut.isPending}
              onClick={() => selectPolicy(option.value)}
              onKeyDown={(e) => handleRadioGroupKeyDown(e, POLICY_VALUES, idx, selectPolicy)}
            >
              {t(option.labelKey)}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t("settings.privacy.remoteImagesHint")}</p>
        {statusMsg && (
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {statusMsg}
          </p>
        )}
      </div>
    </SettingsCard>
  );
}
