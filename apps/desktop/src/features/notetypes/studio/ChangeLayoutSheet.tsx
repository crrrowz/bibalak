import { useEffect, useState } from "react";
import type { LayoutCatalogEntry, LayoutId } from "@bibalak/ipc-types";
import { Button } from "@/components/ui/button";
import {
  computeLayoutImpact,
  FALLBACK_LAYOUT_CATALOG,
} from "@/features/notetypes/simplePresetHelpers";
import { t, tn } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { InspectorSheetFrame } from "./InspectorSheetFrame";
import { StudioMiniCardPreview } from "./StudioMiniCardPreview";
import type { StudioMiniPreviewData, StudioNotetypeItem } from "./studioTypes";

export interface ChangeLayoutSheetProps {
  open: boolean;
  docked: boolean;
  item: StudioNotetypeItem;
  mode?: "change" | "replace";
  lockedKind?: number | null;
  titleOverride?: string;
  subtitleOverride?: string;
  layoutCatalog?: LayoutCatalogEntry[];
  currentPreview?: StudioMiniPreviewData;
  layoutPreviews?: Partial<Record<LayoutId, StudioMiniPreviewData>>;
  previewNight: boolean;
  onClose: () => void;
  onPreviewCandidate?: (layout: LayoutId | null) => void;
  onApplyLayout: (layout: LayoutId) => void;
}

const LAYOUT_NAME_KEYS: Record<LayoutId, Parameters<typeof t>[0]> = {
  basic: "notetypes.layout.basic.name",
  "basic-reversed": "notetypes.layout.basic-reversed.name",
  cloze: "notetypes.layout.cloze.name",
  "type-in": "notetypes.layout.type-in.name",
  "audio-text": "notetypes.layout.audio-text.name",
  "image-text": "notetypes.layout.image-text.name",
  "language-card": "notetypes.layout.language-card.name",
};

/**
 * Layout chooser comparing Current vs New side-by-side via scaled mini previews
 * of the active note and displaying all 7 layout choices as mini renders.
 * Docks inside the Inspector at >= 1024px and renders as a centred dialog below.
 */
export function ChangeLayoutSheet({
  open,
  docked,
  item,
  mode = "change",
  lockedKind = null,
  titleOverride,
  subtitleOverride,
  layoutCatalog = FALLBACK_LAYOUT_CATALOG,
  currentPreview,
  layoutPreviews,
  previewNight,
  onClose,
  onPreviewCandidate,
  onApplyLayout,
}: ChangeLayoutSheetProps) {
  const initialLayout: LayoutId =
    item.preset?.layout ??
    (lockedKind !== null
      ? (layoutCatalog.find((e) => Number(e.kind) === lockedKind)?.layout ?? "basic")
      : "basic");
  const [candidate, setCandidate] = useState<LayoutId>(initialLayout);

  useEffect(() => {
    if (open) {
      setCandidate(initialLayout);
      onPreviewCandidate?.(null);
    } else {
      onPreviewCandidate?.(null);
    }
  }, [open, initialLayout, onPreviewCandidate]);

  const currentFace = currentPreview ?? { html: "", css: "" };
  const nextFace = layoutPreviews?.[candidate] ?? currentFace;

  const computeCandidateImpact = (nextLayout: LayoutId) => {
    const base = computeLayoutImpact(
      item.preset?.layout ?? null,
      nextLayout,
      item.noteCount,
      item.preset?.options.includeReverse ?? false,
    );
    const targetEntry = layoutCatalog.find((c) => c.layout === nextLayout);
    const kindMismatch =
      lockedKind !== null && targetEntry !== undefined && Number(targetEntry.kind) !== lockedKind;
    const blockedReason = kindMismatch ? ("basic-cloze" as const) : base.blockedReason;
    const deltaCardsPerNote =
      item.preset === null ? base.nextCardsPerNote - item.templates.length : base.deltaCardsPerNote;
    return {
      blockedReason,
      deltaCardsPerNote,
      nextCardsPerNote: base.nextCardsPerNote,
    };
  };

  const impact = computeCandidateImpact(candidate);

  const notesLabel = tn("notetypes.studio.noteCount", item.noteCount);
  const impactLine =
    item.noteCount > 0 && impact.deltaCardsPerNote > 0
      ? tn("notetypes.studio.impactAdds", impact.deltaCardsPerNote, { notesLabel })
      : item.noteCount > 0 && impact.deltaCardsPerNote < 0
        ? tn("notetypes.studio.impactRemoves", Math.abs(impact.deltaCardsPerNote), { notesLabel })
        : t("notetypes.studio.impactNone");

  const selectCandidate = (layout: LayoutId) => {
    setCandidate(layout);
    const nextImpact = computeCandidateImpact(layout);
    onPreviewCandidate?.(nextImpact.blockedReason === null ? layout : null);
  };

  const sheetTitle =
    titleOverride ??
    (mode === "replace"
      ? t("notetypes.resetToSimple.pickerTitle")
      : t("notetypes.studio.changeLayoutTitle"));
  const replaceSubtitle = subtitleOverride ?? t("notetypes.resetToSimple.pickerSubtitle");

  return (
    <InspectorSheetFrame
      open={open}
      docked={docked}
      testId="studio-change-layout-sheet"
      title={sheetTitle}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="min-h-11 min-w-11 px-3.5 lg:min-h-9 lg:min-w-0"
          >
            {t("notetypes.studio.cancelName")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={impact.blockedReason !== null}
            onClick={() => {
              onApplyLayout(candidate);
              onPreviewCandidate?.(null);
              onClose();
            }}
            className="min-h-11 min-w-11 px-3.5 lg:min-h-9 lg:min-w-0"
          >
            {t("notetypes.studio.applyLayout")}
          </Button>
        </div>
      }
    >
      {mode === "replace" && (
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>{replaceSubtitle}</p>
          {lockedKind !== null && <p>{t("notetypes.layout.kindLockedHint")}</p>}
        </div>
      )}
      <div
        className={cn(
          "grid gap-2.5",
          docked ? "grid-cols-1 min-[1440px]:grid-cols-2" : "grid-cols-2",
        )}
      >
        {layoutCatalog.map((entry) => {
          const active = candidate === entry.layout;
          const choiceFace = layoutPreviews?.[entry.layout] ?? { html: "", css: "" };
          return (
            <button
              key={entry.layout}
              type="button"
              aria-pressed={active}
              onClick={() => selectCandidate(entry.layout)}
              className={cn(
                "flex flex-col overflow-hidden rounded-[12px] border text-start transition-colors",
                active
                  ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                  : "border-border bg-card hover:bg-accent/60",
              )}
            >
              <StudioMiniCardPreview
                html={choiceFace.html}
                css={choiceFace.css}
                night={previewNight}
                className="border-b border-border/60"
              />
              <span className="truncate px-2 py-1.5 text-xs font-medium text-foreground">
                {t(LAYOUT_NAME_KEYS[entry.layout])}
              </span>
            </button>
          );
        })}
      </div>

      {/* Real side-by-side CardFace previews */}
      <div
        className={cn(
          "grid gap-2.5",
          docked ? "grid-cols-1 min-[1440px]:grid-cols-2" : "grid-cols-2",
        )}
      >
        <div className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">
            {t("notetypes.studio.currentPreview")}
          </span>
          <StudioMiniCardPreview
            html={currentFace.html}
            css={currentFace.css}
            night={previewNight}
            className="rounded-[12px] border border-border bg-background"
          />
        </div>
        <div className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">
            {t("notetypes.studio.newPreview")}
          </span>
          <StudioMiniCardPreview
            html={nextFace.html}
            css={nextFace.css}
            night={previewNight}
            className="rounded-[12px] border border-primary/40 bg-background"
          />
        </div>
      </div>

      {/* Impact / Basic <-> Cloze block */}
      {impact.blockedReason === "basic-cloze" ? (
        <div
          data-testid="studio-layout-blocked-reason"
          role="alert"
          className="rounded-[12px] border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          {t("notetypes.studio.blockedBasicCloze", { count: item.noteCount })}
        </div>
      ) : (
        <p className="rounded-[12px] border border-border bg-secondary/50 p-3 text-xs text-foreground tnum">
          {impactLine}
        </p>
      )}
    </InspectorSheetFrame>
  );
}
