import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type {
  FieldKind,
  LayoutCatalogEntry,
  NotetypePreset,
  StyleAccent,
  StyleDivider,
  StyleFont,
  StylePresetId,
  StyleSize,
  StyleSurface,
} from "@bibalak/ipc-types";
import { Button } from "@/components/ui/button";
import {
  FALLBACK_LAYOUT_CATALOG,
  findSlotConflict,
  getSlotLabel,
} from "@/features/notetypes/simplePresetHelpers";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { StudioCheckbox } from "./StudioCheckbox";
import { StudioMiniCardPreview } from "./StudioMiniCardPreview";
import { StudioSectionTitle } from "./StudioSectionTitle";
import type { StudioMiniPreviewData, StudioNotetypeItem } from "./studioTypes";

export interface StudioDesignTabProps {
  item: StudioNotetypeItem;
  previewNight: boolean;
  layoutCatalog?: LayoutCatalogEntry[];
  stylePreviews?: Partial<Record<StylePresetId, StudioMiniPreviewData>>;
  onOpenChangeLayout: () => void;
  onOpenCodeTab?: () => void;
  onUpdatePreset: (updater: (preset: NotetypePreset) => NotetypePreset) => void;
  onCreateAndMapField: (slotId: string, name: string, kind: FieldKind) => void;
}

const STYLE_PRESETS: Array<{ id: StylePresetId; key: Parameters<typeof t>[0] }> = [
  { id: "paper-editorial", key: "notetypes.style.preset.paper-editorial.name" },
  { id: "clean-sans", key: "notetypes.style.preset.clean-sans.name" },
  { id: "library-scholar", key: "notetypes.style.preset.library-scholar.name" },
  { id: "compact-study", key: "notetypes.style.preset.compact-study.name" },
];

const SIZES: Array<{ id: StyleSize; key: Parameters<typeof t>[0] }> = [
  { id: "sm", key: "notetypes.style.size.sm" },
  { id: "md", key: "notetypes.style.size.md" },
  { id: "lg", key: "notetypes.style.size.lg" },
  { id: "xl", key: "notetypes.style.size.xl" },
];

const LAYOUT_NAME_KEYS: Record<string, Parameters<typeof t>[0]> = {
  basic: "notetypes.layout.basic.name",
  "basic-reversed": "notetypes.layout.basic-reversed.name",
  cloze: "notetypes.layout.cloze.name",
  "type-in": "notetypes.layout.type-in.name",
  "audio-text": "notetypes.layout.audio-text.name",
  "image-text": "notetypes.layout.image-text.name",
  "language-card": "notetypes.layout.language-card.name",
};

function CollapsibleSection({
  title,
  summary,
  open,
  onToggle,
  testId,
  children,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <section
      data-testid={testId}
      className="rounded-[14px] border border-border bg-card overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-start transition-colors hover:bg-accent/50"
      >
        <div className="min-w-0">
          <StudioSectionTitle as="h2">{title}</StudioSectionTitle>
          {!open && <p className="truncate text-xs text-muted-foreground">{summary}</p>}
        </div>
        {open ? (
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
            aria-hidden="true"
          />
        )}
      </button>
      {open && <div className="border-t border-border px-3 py-3 space-y-3">{children}</div>}
    </section>
  );
}

/**
 * Design Inspector panel (NTR0-DESIGN): collapsible Layout, Slot mapping, and
 * Style sections, with real CardFace style thumbnails rendered over the active
 * sample note. All edits flow upward immediately via callbacks.
 */
export function StudioDesignTab({
  item,
  previewNight,
  layoutCatalog = FALLBACK_LAYOUT_CATALOG,
  stylePreviews,
  onOpenChangeLayout,
  onOpenCodeTab,
  onUpdatePreset,
  onCreateAndMapField,
}: StudioDesignTabProps) {
  const [layoutOpen, setLayoutOpen] = useState(false);
  const reverseOptId = useId();
  const transcriptOptId = useId();
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [showAllSlots, setShowAllSlots] = useState(false);
  const [styleOpen, setStyleOpen] = useState(true);
  const [moreStyleOpen, setMoreStyleOpen] = useState(false);
  const [slotConflict, setSlotConflict] = useState<string | null>(null);

  if (item.isImageOcclusion) {
    return (
      <div
        data-testid="studio-design-code-notice"
        className="space-y-3 rounded-[14px] border border-border bg-card p-3.5"
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("notetypes.studio.imageOcclusionNotice")}
        </p>
        {onOpenCodeTab && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenCodeTab}
            className="min-h-10 w-full rounded-[10px] text-xs"
          >
            {t("notetypes.studio.openCodeTab")}
          </Button>
        )}
      </div>
    );
  }

  if (item.editorMode === "code" || !item.preset) {
    return (
      <div
        data-testid="studio-design-code-notice"
        className="space-y-3 rounded-[14px] border border-border bg-card p-3.5"
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("notetypes.studio.codeModeDesignNotice")}
        </p>
        {onOpenCodeTab ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenCodeTab}
            className="min-h-11 w-full rounded-[10px] text-xs lg:min-h-10"
          >
            {t("notetypes.studio.openCodeTab")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenChangeLayout}
            className="min-h-11 w-full rounded-[10px] text-xs lg:min-h-10"
          >
            {t("notetypes.studio.resetToDesign")}
          </Button>
        )}
      </div>
    );
  }

  const preset = item.preset;
  const catalogEntry = layoutCatalog.find((c) => c.layout === preset.layout);
  const layoutLabel = t(LAYOUT_NAME_KEYS[preset.layout] ?? "notetypes.layout.basic.name");
  const layoutSummary =
    preset.options.includeReverse && preset.layout === "language-card"
      ? `${layoutLabel} · ${t("notetypes.studio.reverseOn")}`
      : layoutLabel;

  const allSlots = catalogEntry?.slots ?? [];
  const requiredSlots = allSlots.filter((s) => s.required);
  const optionalSlots = allSlots.filter((s) => !s.required);
  const visibleSlots = showAllSlots ? allSlots : requiredSlots;

  const activeStyleName = t(
    STYLE_PRESETS.find((s) => s.id === preset.style.preset)?.key ??
      "notetypes.style.preset.paper-editorial.name",
  );
  const styleSummary = `${activeStyleName} · ${t(`notetypes.style.size.${preset.style.size}` as Parameters<typeof t>[0])}`;

  return (
    <div data-testid="studio-design-inspector" className="space-y-2.5">
      <CollapsibleSection
        title={t("notetypes.studio.layoutTitle")}
        summary={layoutSummary}
        open={layoutOpen}
        onToggle={() => setLayoutOpen((o) => !o)}
      >
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">{layoutSummary}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenChangeLayout}
              className="min-h-11 rounded-[10px] px-2.5 text-xs lg:min-h-9"
            >
              {t("notetypes.studio.changeLayout")}
            </Button>
          </div>

          {preset.layout === "language-card" && (
            <label
              htmlFor={reverseOptId}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-border bg-background/60 px-2.5 py-1.5 text-xs lg:min-h-0 lg:py-2"
            >
              <span>{t("notetypes.studio.includeReverse")}</span>
              <StudioCheckbox
                id={reverseOptId}
                checked={preset.options.includeReverse}
                onChange={(next) =>
                  onUpdatePreset((prev) => ({
                    ...prev,
                    options: { ...prev.options, includeReverse: next },
                  }))
                }
              />
            </label>
          )}

          {preset.layout === "audio-text" && (
            <label
              htmlFor={transcriptOptId}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-border bg-background/60 px-2.5 py-1.5 text-xs lg:min-h-0 lg:py-2"
            >
              <span>{t("notetypes.studio.showTranscriptFront")}</span>
              <StudioCheckbox
                id={transcriptOptId}
                checked={preset.options.showTranscriptOnFront}
                onChange={(next) =>
                  onUpdatePreset((prev) => ({
                    ...prev,
                    options: { ...prev.options, showTranscriptOnFront: next },
                  }))
                }
              />
            </label>
          )}
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title={t("notetypes.studio.slotMappingTitle")}
        summary={requiredSlots
          .map((s) => `${getSlotLabel(s.id)} → ${preset.slots[s.id] || "—"}`)
          .join(" · ")}
        open={slotsOpen}
        onToggle={() => setSlotsOpen((o) => !o)}
      >
        <div className="space-y-2">
          {visibleSlots.map((slot) => {
            const mapped = preset.slots[slot.id] ?? "";
            const hasDefaultField = item.fields.some((f) => f.name === slot.defaultField);
            return (
              <div key={slot.id} className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`studio-slot-${slot.id}`}
                  className="min-w-0 truncate text-xs text-foreground"
                >
                  {getSlotLabel(slot.id)}
                  {slot.required && <span className="ms-0.5 text-primary">*</span>}
                </label>
                <div className="flex items-center gap-1">
                  <select
                    id={`studio-slot-${slot.id}`}
                    value={mapped}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__create__") {
                        setSlotConflict(null);
                        onCreateAndMapField(slot.id, slot.defaultField, slot.kind);
                        return;
                      }
                      if (!val) {
                        setSlotConflict(null);
                        onUpdatePreset((prev) => {
                          const nextSlots = { ...prev.slots };
                          delete nextSlots[slot.id];
                          return { ...prev, slots: nextSlots };
                        });
                        return;
                      }
                      if (findSlotConflict(preset.slots, slot.id, val)) {
                        setSlotConflict(t("notetypes.slot.conflict", { field: val }));
                        return;
                      }
                      setSlotConflict(null);
                      onUpdatePreset((prev) => ({
                        ...prev,
                        slots: { ...prev.slots, [slot.id]: val },
                      }));
                    }}
                    className="min-h-11 max-w-[9.5rem] rounded-[8px] border border-border bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-8 lg:min-h-0"
                  >
                    {!slot.required && <option value="">{t("notetypes.studio.noneSlot")}</option>}
                    {item.fields.map((f) => (
                      <option key={f.name} value={f.name}>
                        {f.name}
                      </option>
                    ))}
                    {!hasDefaultField && (
                      <option value="__create__">
                        {t("notetypes.studio.createSlotField", { name: slot.defaultField })}
                      </option>
                    )}
                  </select>
                </div>
              </div>
            );
          })}

          {optionalSlots.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAllSlots((s) => !s)}
              className="inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline lg:min-h-0"
            >
              {showAllSlots
                ? t("notetypes.studio.lessSlots")
                : t("notetypes.studio.moreSlots", { count: optionalSlots.length })}
            </button>
          )}

          {slotConflict && (
            <p role="status" className="text-xs text-destructive">
              {slotConflict}
            </p>
          )}
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        testId="studio-style-section"
        title={t("notetypes.studio.styleTitle")}
        summary={styleSummary}
        open={styleOpen}
        onToggle={() => setStyleOpen((o) => !o)}
      >
        {/* 4 real top-cropped CardFace preset tiles (1 col at 1280 px, 2 cols >= 1440 px) */}
        <div className="grid grid-cols-1 gap-2.5 min-[1440px]:grid-cols-2">
          {STYLE_PRESETS.map((sp) => {
            const active = preset.style.preset === sp.id;
            const face = stylePreviews?.[sp.id];
            return (
              <button
                key={sp.id}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onUpdatePreset((prev) => ({
                    ...prev,
                    style: { ...prev.style, preset: sp.id },
                  }))
                }
                className={cn(
                  "flex flex-col overflow-hidden rounded-[12px] border text-start transition-colors",
                  active
                    ? "border-primary bg-primary/8 ring-1 ring-primary/40"
                    : "border-border bg-background hover:bg-accent/50",
                )}
              >
                <StudioMiniCardPreview
                  html={face?.html ?? ""}
                  css={face?.css ?? ""}
                  night={previewNight}
                  className="border-b border-border/60"
                />
                <span className="truncate px-2 py-1.5 text-xs font-medium text-foreground">
                  {t(sp.key)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Size S / M / L / XL segmented buttons */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-muted-foreground">
            {t("notetypes.style.size")}
          </span>
          <div className="grid grid-cols-4 gap-1 rounded-[10px] border border-border bg-background p-1">
            {SIZES.map((sz) => {
              const selected = preset.style.size === sz.id;
              return (
                <button
                  key={sz.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    onUpdatePreset((prev) => ({
                      ...prev,
                      style: { ...prev.style, size: sz.id },
                    }))
                  }
                  className={cn(
                    "min-h-11 rounded-[7px] text-xs font-semibold transition-colors lg:min-h-8",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(sz.key)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible secondary style controls */}
        <div className="pt-0.5">
          <button
            type="button"
            aria-expanded={moreStyleOpen}
            onClick={() => setMoreStyleOpen((m) => !m)}
            className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground lg:min-h-0"
          >
            {moreStyleOpen ? (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
            )}
            <span>{t("notetypes.studio.moreStyleOptions")}</span>
          </button>

          {moreStyleOpen && (
            <div className="mt-2.5 space-y-2 border-t border-border/70 pt-2.5 text-xs">
              <label className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("notetypes.style.font")}</span>
                <select
                  value={preset.style.font}
                  onChange={(e) =>
                    onUpdatePreset((prev) => ({
                      ...prev,
                      style: { ...prev.style, font: e.target.value as StyleFont },
                    }))
                  }
                  className="min-h-11 rounded-[8px] border border-border bg-background px-2 text-xs lg:h-8 lg:min-h-0"
                >
                  {(["default", "clean-sans", "classic-serif", "monospace"] as const).map((f) => (
                    <option key={f} value={f}>
                      {t(`notetypes.style.font.${f}`)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("notetypes.style.align")}</span>
                <select
                  value={preset.style.align}
                  onChange={(e) =>
                    onUpdatePreset((prev) => ({
                      ...prev,
                      style: { ...prev.style, align: e.target.value as "auto" | "center" },
                    }))
                  }
                  className="min-h-11 rounded-[8px] border border-border bg-background px-2 text-xs lg:h-8 lg:min-h-0"
                >
                  <option value="auto">{t("notetypes.style.align.auto")}</option>
                  <option value="center">{t("notetypes.style.align.center")}</option>
                </select>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("notetypes.style.accent")}</span>
                <select
                  value={preset.style.accent}
                  onChange={(e) =>
                    onUpdatePreset((prev) => ({
                      ...prev,
                      style: { ...prev.style, accent: e.target.value as StyleAccent },
                    }))
                  }
                  className="min-h-11 rounded-[8px] border border-border bg-background px-2 text-xs lg:h-8 lg:min-h-0"
                >
                  {(["theme", "terracotta", "forest", "navy", "high-contrast"] as const).map(
                    (a) => (
                      <option key={a} value={a}>
                        {t(`notetypes.style.accent.${a}`)}
                      </option>
                    ),
                  )}
                </select>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("notetypes.style.surface")}</span>
                <select
                  value={preset.style.surface}
                  onChange={(e) =>
                    onUpdatePreset((prev) => ({
                      ...prev,
                      style: { ...prev.style, surface: e.target.value as StyleSurface },
                    }))
                  }
                  className="min-h-11 rounded-[8px] border border-border bg-background px-2 text-xs lg:h-8 lg:min-h-0"
                >
                  {(["theme", "soft-paper", "bordered"] as const).map((sf) => (
                    <option key={sf} value={sf}>
                      {t(`notetypes.style.surface.${sf}`)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("notetypes.style.divider")}</span>
                <select
                  value={preset.style.divider}
                  onChange={(e) =>
                    onUpdatePreset((prev) => ({
                      ...prev,
                      style: { ...prev.style, divider: e.target.value as StyleDivider },
                    }))
                  }
                  className="min-h-11 rounded-[8px] border border-border bg-background px-2 text-xs lg:h-8 lg:min-h-0"
                >
                  {(["hairline", "accent-bar", "none"] as const).map((dv) => (
                    <option key={dv} value={dv}>
                      {t(`notetypes.style.divider.${dv}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      </CollapsibleSection>
    </div>
  );
}
