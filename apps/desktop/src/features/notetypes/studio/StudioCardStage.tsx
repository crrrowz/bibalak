import { useEffect, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Moon,
  MoreHorizontal,
  RotateCw,
  Smartphone,
  Sun,
} from "lucide-react";
import { motion } from "framer-motion";
import { CardFace } from "@/components/CardFace";
import { ActionMenu, ActionMenuItem } from "@/components/ui/action-menu";
import { t } from "@/lib/i18n";
import { ease, useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { StudioCardSide, StudioPreviewDevice } from "./studioTypes";

export interface StudioCardStageProps {
  noteTypeId: string | number;
  questionHtml: string;
  answerHtml: string;
  css: string;
  answerCss?: string;
  tauri?: boolean;
  templateCount: number;
  cardIndex: number;
  side: StudioCardSide;
  sampleNoteIndex: number;
  totalNotes: number;
  hasSampleNote?: boolean;
  noteLabel?: string;
  previewNight: boolean;
  previewDevice: StudioPreviewDevice;
  compact?: boolean;
  onCardIndexChange: (index: number) => void;
  onSideChange: (side: StudioCardSide) => void;
  onFlip: () => void;
  onStepSampleNote: (delta: -1 | 1) => void;
  onToggleNight: () => void;
  onDeviceChange: (device: StudioPreviewDevice) => void;
}

/**
 * Hero Card Studio preview stage: renders the live card centred in the Study
 * screen's `.keepsake-card` frame using sandboxed `CardFace` iframes (`ADR-004`),
 * controlled from a single toolbar above the card.
 */
export function StudioCardStage({
  noteTypeId,
  questionHtml,
  answerHtml,
  css,
  answerCss,
  tauri = false,
  templateCount,
  cardIndex,
  side,
  sampleNoteIndex,
  totalNotes,
  hasSampleNote = true,
  noteLabel,
  previewNight,
  previewDevice,
  compact = false,
  onCardIndexChange,
  onSideChange,
  onFlip,
  onStepSampleNote,
  onToggleNight,
  onDeviceChange,
}: StudioCardStageProps) {
  const prefersReduced = useReducedMotion() ?? false;
  const [isPhoneViewport, setIsPhoneViewport] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 600,
  );

  useEffect(() => {
    const onResize = () => setIsPhoneViewport(window.innerWidth < 600);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const displayTotalNotes = Math.max(0, totalNotes);
  const displayNoteNum =
    displayTotalNotes > 0
      ? (((sampleNoteIndex % displayTotalNotes) + displayTotalNotes) % displayTotalNotes) + 1
      : 0;
  const resolvedAnswerCss = answerCss ?? css;
  const revealed = side === "back";

  return (
    <section
      data-testid="studio-card-stage"
      className={cn(
        "flex flex-col items-center",
        compact ? "shrink-0 gap-2" : "min-h-0 flex-1",
        !compact && (isPhoneViewport ? "gap-2" : "gap-2.5 sm:gap-4"),
      )}
    >
      {/* Unified single stage toolbar above the card */}
      <div
        data-testid="studio-stage-toolbar"
        className={cn(
          "flex w-full max-w-2xl items-center justify-between",
          isPhoneViewport ? "flex-nowrap gap-1.5" : "flex-wrap gap-2",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-1.5",
            isPhoneViewport ? "shrink-0 flex-nowrap" : "flex-wrap",
          )}
        >
          {!isPhoneViewport &&
            templateCount > 1 &&
            Array.from({ length: templateCount }, (_, idx) => (
              <button
                key={idx}
                type="button"
                aria-pressed={cardIndex === idx}
                onClick={() => onCardIndexChange(idx)}
                className={cn(
                  "min-h-11 rounded-[10px] border px-3 text-xs font-medium transition-colors lg:min-h-9",
                  cardIndex === idx
                    ? "border-primary bg-primary/12 text-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {t("notetypes.previewCardN", { n: idx + 1 })}
              </button>
            ))}

          <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5">
            {(["front", "back"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={side === s}
                onClick={() => onSideChange(s)}
                className={cn(
                  "min-h-11 rounded-[8px] px-2.5 text-xs font-medium transition-colors lg:min-h-8 lg:px-3",
                  side === s
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(s === "front" ? "notetypes.studio.front" : "notetypes.studio.back")}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onFlip}
            aria-label={isPhoneViewport ? t("notetypes.studio.flip") : undefined}
            title={isPhoneViewport ? t("notetypes.studio.flip") : undefined}
            className={cn(
              "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-border bg-card text-xs font-medium text-foreground transition-colors hover:bg-accent lg:min-h-9",
              isPhoneViewport ? "min-w-11 px-2" : "gap-1.5 px-3",
            )}
          >
            <RotateCw className="size-3.5" aria-hidden="true" />
            {!isPhoneViewport && <span>{t("notetypes.studio.flip")}</span>}
          </button>
        </div>

        <div
          className={cn(
            "flex items-center gap-1.5",
            isPhoneViewport ? "shrink-0 flex-nowrap" : "flex-wrap",
          )}
        >
          {hasSampleNote && displayTotalNotes > 0 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onStepSampleNote(-1)}
                aria-label={t("notetypes.previewPrevNote")}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-[10px] border border-border bg-card text-foreground transition-colors hover:bg-accent lg:min-h-9 lg:min-w-9"
              >
                <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              </button>
              <span
                title={noteLabel}
                aria-label={t("notetypes.previewNoteOf", {
                  n: displayNoteNum,
                  total: displayTotalNotes,
                })}
                className="px-1 text-xs font-medium text-foreground tnum sm:px-1.5"
              >
                {isPhoneViewport
                  ? `${displayNoteNum}/${displayTotalNotes}`
                  : t("notetypes.previewNoteOf", {
                      n: displayNoteNum,
                      total: displayTotalNotes,
                    })}
              </span>
              <button
                type="button"
                onClick={() => onStepSampleNote(1)}
                aria-label={t("notetypes.previewNextNote")}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-[10px] border border-border bg-card text-foreground transition-colors hover:bg-accent lg:min-h-9 lg:min-w-9"
              >
                <ChevronRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <span className="px-1.5 text-xs text-muted-foreground">
              {t("notetypes.previewPlaceholders")}
            </span>
          )}

          {isPhoneViewport ? (
            <ActionMenu
              menuLabel={t("notetypes.field.more")}
              triggerAriaLabel={t("notetypes.field.more")}
              triggerClassName="flex min-h-11 min-w-11 items-center justify-center rounded-[10px] border border-border bg-card text-foreground transition-colors hover:bg-accent"
              triggerContent={<MoreHorizontal className="size-4" aria-hidden="true" />}
            >
              <ActionMenuItem
                icon={
                  previewNight ? (
                    <Sun className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Moon className="size-3.5" aria-hidden="true" />
                  )
                }
                label={
                  previewNight
                    ? t("notetypes.studio.previewThemeLight")
                    : t("notetypes.studio.previewThemeDark")
                }
                onSelect={onToggleNight}
              />
              {templateCount > 1 &&
                Array.from({ length: templateCount }, (_, idx) => (
                  <ActionMenuItem
                    key={idx}
                    icon={
                      cardIndex === idx ? (
                        <Check className="size-3.5" aria-hidden="true" />
                      ) : undefined
                    }
                    label={t("notetypes.previewCardN", { n: idx + 1 })}
                    onSelect={() => onCardIndexChange(idx)}
                  />
                ))}
            </ActionMenu>
          ) : (
            <>
              <button
                type="button"
                data-testid="studio-stage-theme-toggle"
                aria-pressed={previewNight}
                aria-label={
                  previewNight
                    ? t("notetypes.studio.previewThemeLight")
                    : t("notetypes.studio.previewThemeDark")
                }
                onClick={onToggleNight}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-medium transition-colors lg:min-h-9",
                  previewNight
                    ? "border-primary bg-primary/12 text-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {previewNight ? (
                  <Sun className="size-3.5" aria-hidden="true" />
                ) : (
                  <Moon className="size-3.5" aria-hidden="true" />
                )}
                <span>{t(previewNight ? "notetypes.previewDark" : "notetypes.previewLight")}</span>
              </button>

              <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5">
                <button
                  type="button"
                  aria-pressed={previewDevice === "desktop"}
                  aria-label={t("notetypes.studio.desktopPreview")}
                  onClick={() => onDeviceChange("desktop")}
                  className={cn(
                    "flex min-h-11 min-w-11 items-center justify-center rounded-[8px] transition-colors lg:min-h-8 lg:min-w-8",
                    previewDevice === "desktop"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Monitor className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={previewDevice === "phone"}
                  aria-label={t("notetypes.studio.phonePreview")}
                  onClick={() => onDeviceChange("phone")}
                  className={cn(
                    "flex min-h-11 min-w-11 items-center justify-center rounded-[8px] transition-colors lg:min-h-8 lg:min-w-8",
                    previewDevice === "phone"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Smartphone className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Centred Study Card Frame */}
      <div
        data-testid="studio-stage-frame"
        className={cn(
          "mx-auto flex w-full flex-col transition-[max-width] duration-200 motion-reduce:transition-none",
          compact ? "min-h-[14rem] shrink-0" : "min-h-[20rem] flex-1 sm:min-h-[24rem]",
          previewDevice === "phone" ? "max-w-[375px]" : "max-w-2xl",
          previewNight ? "dark" : "light",
        )}
      >
        {prefersReduced ? (
          <CardFace
            key={`${noteTypeId}-${cardIndex}-${displayNoteNum}-${side}`}
            html={revealed ? answerHtml : questionHtml}
            css={revealed ? resolvedAnswerCss : css}
            tauri={tauri}
            night={previewNight}
            className={cn(
              "keepsake-card flex items-center justify-center overflow-auto rounded-xl border border-border bg-card p-4",
              compact ? "min-h-[14rem] w-full" : "min-h-[20rem] flex-1 sm:min-h-[24rem] sm:p-8",
            )}
          />
        ) : (
          <div
            className={cn(
              "keepsake-flip relative",
              compact ? "min-h-[14rem] w-full" : "min-h-[20rem] flex-1 sm:min-h-[24rem]",
            )}
          >
            <motion.div
              className="absolute inset-0"
              style={{ transformStyle: "preserve-3d" }}
              animate={{ rotateY: revealed ? 180 : 0 }}
              transition={{ duration: 0.28, ease }}
            >
              <CardFace
                html={questionHtml}
                css={css}
                tauri={tauri}
                night={previewNight}
                className={cn(
                  "keepsake-card absolute inset-0 flex items-center justify-center overflow-auto rounded-xl border border-border bg-card p-4",
                  !compact && "sm:p-8",
                )}
                style={{ backfaceVisibility: "hidden" }}
              />
              <CardFace
                html={answerHtml}
                css={resolvedAnswerCss}
                tauri={tauri}
                night={previewNight}
                className={cn(
                  "keepsake-card absolute inset-0 flex items-center justify-center overflow-auto rounded-xl border border-border bg-card p-4",
                  !compact && "sm:p-8",
                )}
                style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
              />
            </motion.div>
          </div>
        )}
      </div>
    </section>
  );
}
