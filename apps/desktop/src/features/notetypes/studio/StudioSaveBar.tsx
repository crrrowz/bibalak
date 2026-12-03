import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

export interface StudioSaveBarProps {
  visible: boolean;
  isSaving?: boolean;
  saveDisabled?: boolean;
  warningMessage?: string | null;
  onDiscard: () => void;
  onSave: () => void;
}

/**
 * Sticky unsaved-changes bar shared by Design, Fields, and Code tabs. Renders
 * strictly when the draft differs from the committed state.
 */
export function StudioSaveBar({
  visible,
  isSaving = false,
  saveDisabled = false,
  warningMessage,
  onDiscard,
  onSave,
}: StudioSaveBarProps) {
  if (!visible) return null;

  return (
    <div
      data-testid="studio-save-bar"
      role="status"
      aria-live="polite"
      className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:py-2.5"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
        <span className="text-xs font-medium text-foreground">
          {t("notetypes.studio.unsavedChanges")}
        </span>
        {warningMessage && <span className="text-xs text-destructive">{warningMessage}</span>}
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSaving}
          onClick={onDiscard}
          className="min-h-11 min-w-11 rounded-[10px] px-3.5 text-xs lg:min-h-9 lg:min-w-0"
        >
          {t("notetypes.studio.discard")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isSaving || saveDisabled}
          onClick={onSave}
          className="min-h-11 min-w-11 rounded-[10px] px-4 text-xs lg:min-h-9 lg:min-w-0"
        >
          {isSaving ? t("common.saving") : t("notetypes.studio.save")}
        </Button>
      </div>
    </div>
  );
}
