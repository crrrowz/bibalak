import { useEffect, useId, useRef, useState } from "react";
import type { FieldKind } from "@bibalak/ipc-types";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldNameProblem } from "@/lib/fieldName";
import { t } from "@/lib/i18n";
import { InspectorSheetFrame } from "./InspectorSheetFrame";
import { StudioCheckbox } from "./StudioCheckbox";
import type { FieldDirection, FieldEditorFont, StudioFieldDraft } from "./studioTypes";

export interface FieldDetailSheetProps {
  open: boolean;
  docked: boolean;
  field: StudioFieldDraft | null;
  otherFieldNames?: string[];
  canDelete: boolean;
  onClose: () => void;
  onUpdateField: (patch: Partial<StudioFieldDraft>) => void;
  onDeleteField: () => void;
  onRequestDelete?: () => void;
}

/**
 * Field details editor (NTR0-FIELDS / NTR4-SHEET): docks inside the Inspector
 * column at >= 1024px so the stage remains visible, or renders as a centred
 * dialog below 1024px.
 */
export function FieldDetailSheet({
  open,
  docked,
  field,
  otherFieldNames = [],
  canDelete,
  onClose,
  onUpdateField,
  onDeleteField,
  onRequestDelete,
}: FieldDetailSheetProps) {
  const [nameDraft, setNameDraft] = useState(field?.name ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const nameErrorId = useId();
  const sortFieldId = useId();
  const fieldIdentity = field ? `${field.key ?? field.name}:${field.name}` : "";

  useEffect(() => {
    setNameDraft(field?.name ?? "");
    setNameError(null);
    // Sync only when switching field identity or opening/closing sheet
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, field?.key, fieldIdentity]);

  const isTextField = (field?.kind ?? "text") === "text";

  const handleNameChange = (nextRaw: string) => {
    setNameDraft(nextRaw);
    if (!field) return;
    const problem = fieldNameProblem(nextRaw, otherFieldNames);
    if (problem) {
      setNameError(t(`notetypes.fieldName.${problem}` as const));
      return;
    }
    setNameError(null);
    const trimmed = nextRaw.trim();
    if (trimmed !== field.name) {
      onUpdateField({ name: trimmed });
    }
  };

  const handleDone = () => {
    if (field) {
      const problem = fieldNameProblem(nameDraft, otherFieldNames);
      if (problem) {
        setNameError(t(`notetypes.fieldName.${problem}` as const));
        nameInputRef.current?.focus();
        return;
      }
    }
    onClose();
  };

  return (
    <InspectorSheetFrame
      open={open && field !== null}
      docked={docked}
      testId="studio-field-detail-sheet"
      title={t("notetypes.studio.fieldDetailTitle")}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canDelete}
            onClick={() => {
              if (onRequestDelete) {
                onRequestDelete();
              } else {
                onDeleteField();
                onClose();
              }
            }}
            className="min-h-11 gap-1.5 border-destructive/40 text-xs text-destructive hover:bg-destructive/10 lg:min-h-9"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span>{t("notetypes.studio.fieldDeleteBtn")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleDone}
            className="min-h-11 min-w-11 px-4 lg:min-h-9 lg:min-w-0"
          >
            {t("notetypes.studio.saveName")}
          </Button>
        </div>
      }
    >
      {field && (
        <div className="space-y-4">
          <div className="space-y-1 text-xs">
            <label className="block space-y-1">
              <span className="block font-medium text-foreground">
                {t("notetypes.studio.fieldNameLabel")}
              </span>
              <input
                ref={nameInputRef}
                type="text"
                value={nameDraft}
                onChange={(e) => handleNameChange(e.target.value)}
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? nameErrorId : undefined}
                className="min-h-11 w-full rounded-[10px] border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10"
              />
            </label>
            {nameError && (
              <p id={nameErrorId} role="alert" className="text-xs text-destructive">
                {nameError}
              </p>
            )}
          </div>

          <label className="block space-y-1 text-xs">
            <span className="block font-medium text-foreground">{t("notetypes.field.kind")}</span>
            <select
              value={field.kind}
              onChange={(e) => onUpdateField({ kind: e.target.value as FieldKind })}
              className="min-h-11 w-full rounded-[10px] border border-border bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10"
            >
              <option value="text">{t("notetypes.field.kind.text")}</option>
              <option value="image">{t("notetypes.field.kind.image")}</option>
              <option value="audio">{t("notetypes.field.kind.audio")}</option>
              <option value="video">{t("notetypes.field.kind.video")}</option>
            </select>
          </label>

          {isTextField && (
            <>
              <label className="block space-y-1 text-xs">
                <span className="block font-medium text-foreground">
                  {t("notetypes.studio.fieldDirectionLabel")}
                </span>
                <select
                  value={field.direction}
                  onChange={(e) => onUpdateField({ direction: e.target.value as FieldDirection })}
                  className="min-h-11 w-full rounded-[10px] border border-border bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10"
                >
                  <option value="auto">{t("notetypes.studio.fieldDir.auto")}</option>
                  <option value="ltr">{t("notetypes.studio.fieldDir.ltr")}</option>
                  <option value="rtl">{t("notetypes.studio.fieldDir.rtl")}</option>
                </select>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="block font-medium text-foreground">
                    {t("notetypes.studio.fieldEditorFontLabel")}
                  </span>
                  <select
                    value={field.editorFont}
                    onChange={(e) =>
                      onUpdateField({ editorFont: e.target.value as FieldEditorFont })
                    }
                    className="min-h-11 w-full rounded-[10px] border border-border bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10"
                  >
                    <option value="sans">{t("notetypes.studio.fieldFont.sans")}</option>
                    <option value="mono">{t("notetypes.studio.fieldFont.mono")}</option>
                    <option value="serif">{t("notetypes.studio.fieldFont.serif")}</option>
                  </select>
                </label>

                <label className="block space-y-1 text-xs">
                  <span className="block font-medium text-foreground">
                    {t("notetypes.field.size")}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={field.size ? String(field.size) : ""}
                    placeholder={t("notetypes.field.sizePlaceholder")}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const parsed = raw
                        ? Math.max(0, Math.min(200, Math.round(Number(raw)) || 0))
                        : 0;
                      onUpdateField({ size: parsed });
                    }}
                    className="min-h-11 w-full rounded-[10px] border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10"
                  />
                </label>
              </div>
            </>
          )}

          <label className="block space-y-1 text-xs">
            <span className="block font-medium text-foreground">
              {t("notetypes.studio.fieldAddHintLabel")}
            </span>
            <input
              type="text"
              value={field.addHint}
              onChange={(e) => onUpdateField({ addHint: e.target.value })}
              className="min-h-11 w-full rounded-[10px] border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10"
            />
          </label>

          <div className="space-y-1.5">
            <label
              htmlFor={sortFieldId}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-border bg-background/60 px-3 py-1.5 text-xs lg:py-2"
            >
              <span className="font-medium text-foreground">
                {t("notetypes.studio.fieldSortLabel")}
              </span>
              <StudioCheckbox
                id={sortFieldId}
                checked={field.isSort}
                onChange={(next) => {
                  if (next || !field.isSort) {
                    onUpdateField({ isSort: true });
                  }
                }}
              />
            </label>
            <p className="text-[11px] leading-snug text-muted-foreground">
              {t("notetypes.field.sortDuplicateNote")}
            </p>
          </div>
        </div>
      )}
    </InspectorSheetFrame>
  );
}
