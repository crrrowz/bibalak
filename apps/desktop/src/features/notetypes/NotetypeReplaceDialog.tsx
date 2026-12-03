import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";

export interface NotetypeReplaceDialogProps {
  open: boolean;
  hasNoteType: boolean;
  onClose: () => void;
  onDuplicateFirst: () => void;
  onChooseLayout: () => void;
}

/**
 * Confirmation dialog shown when switching from customized Advanced templates/CSS
 * back to Simple mode ("Duplicate first" tip or proceed to layout picker).
 */
export function NotetypeReplaceDialog({
  open,
  hasNoteType,
  onClose,
  onDuplicateFirst,
  onChooseLayout,
}: NotetypeReplaceDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      role="alertdialog"
      ariaLabel={t("notetypes.resetToSimple.title")}
      className="max-w-md p-6"
    >
      <div className="mb-4 flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15">
          <AlertTriangle className="size-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        </span>
        <h2 className="text-base font-semibold">{t("notetypes.resetToSimple.title")}</h2>
      </div>

      <p className="mb-6 text-sm text-muted-foreground">
        {t("notetypes.resetToSimple.description")}
      </p>

      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={onClose}
          className="max-[599px]:min-h-[44px]"
        >
          {t("common.cancel")}
        </Button>
        {hasNoteType && (
          <Button
            type="button"
            variant="outline"
            onClick={onDuplicateFirst}
            className="max-[599px]:min-h-[44px]"
          >
            {t("notetypes.resetToSimple.duplicateFirst")}
          </Button>
        )}
        <Button type="button" onClick={onChooseLayout} className="max-[599px]:min-h-[44px]">
          {t("notetypes.resetToSimple.chooseLayout")}
        </Button>
      </div>
    </Dialog>
  );
}
