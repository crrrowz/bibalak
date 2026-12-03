import { useId, useRef, useState } from "react";
import type { FieldKind } from "@bibalak/ipc-types";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  GripVertical,
  MoreHorizontal,
  Plus,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldNameProblem } from "@/lib/fieldName";
import { t, tn } from "@/lib/i18n";
import {
  getFieldTemplateRole,
  resolveFieldKind,
  type FieldTemplateRole,
} from "@/lib/noteFieldGroups";
import { cn } from "@/lib/utils";
import { StudioSectionTitle } from "./StudioSectionTitle";
import type { StudioFieldDraft, StudioNotetypeItem } from "./studioTypes";

export interface StudioFieldsSectionProps {
  item: StudioNotetypeItem;
  defaultExpanded?: boolean;
  onReorderField: (fromIndex: number, toIndex: number) => void;
  onAddField: (name: string, kind?: FieldKind) => void;
  onOpenFieldDetail: (index: number) => void;
}

const ROLE_KEY: Record<FieldTemplateRole, Parameters<typeof t>[0]> = {
  front: "notetypes.studio.fieldRole.front",
  back: "notetypes.studio.fieldRole.back",
  both: "notetypes.studio.fieldRole.both",
  unused: "notetypes.studio.fieldRole.unused",
};

const KIND_KEY: Partial<Record<ReturnType<typeof resolveFieldKind>, Parameters<typeof t>[0]>> = {
  image: "notetypes.field.kind.image",
  audio: "notetypes.field.kind.audio",
  video: "notetypes.field.kind.video",
};

function fieldUsesCloze(fieldName: string, templates: StudioNotetypeItem["templates"]): boolean {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const clozeRe = new RegExp(`\\{\\{[^}]*\\bcloze:${escaped}\\}\\}`, "i");
  return templates.some((tpl) => clozeRe.test(tpl.qfmt) || clozeRe.test(tpl.afmt));
}

/**
 * Inspector Fields section (NTR0-FIELDS / NTR4-FIELDS): compact field rows next to the live
 * card with Pointer Events + keyboard reorder, computed role/sort/kind pills, validated inline
 * add-field input, and ⋯ trigger opening `FieldDetailSheet`.
 */
export function StudioFieldsSection({
  item,
  defaultExpanded = true,
  onReorderField,
  onAddField,
  onOpenFieldDetail,
}: StudioFieldsSectionProps) {
  const [open, setOpen] = useState(defaultExpanded);
  const [newName, setNewName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragTargetRef = useRef<number | null>(null);
  const errorId = useId();

  const sortField = item.fields.find((f: StudioFieldDraft) => f.isSort);
  const summary = sortField
    ? `${tn("notetypes.studio.fieldsCount", item.fields.length)} · ${sortField.name}`
    : tn("notetypes.studio.fieldsCount", item.fields.length);

  const commitReorder = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= item.fields.length) return;
    const moved = item.fields[fromIdx];
    onReorderField(fromIdx, toIdx);
    if (moved) {
      setAnnouncement(
        t("notetypes.studio.fieldMovedAnnouncement", {
          name: moved.name,
          position: toIdx + 1,
        }),
      );
    }
  };

  const startPointerDrag = (e: React.PointerEvent<HTMLButtonElement>, fromIdx: number) => {
    if (e.button !== 0 || item.fields.length < 2) return;
    e.preventDefault();
    setDraggingIdx(fromIdx);
    setDropTargetIdx(fromIdx);
    dragTargetRef.current = fromIdx;

    const findTargetIdx = (clientY: number): number => {
      const container = listRef.current;
      if (!container) return fromIdx;
      const rows = Array.from(container.querySelectorAll<HTMLElement>("[data-field-row-ord]"));
      let best = fromIdx;
      for (const row of rows) {
        const ord = Number(row.dataset.fieldRowOrd);
        if (Number.isNaN(ord)) continue;
        const rect = row.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (clientY >= rect.top && clientY <= rect.bottom) {
          return ord;
        }
        if (clientY > midY) {
          best = ord;
        }
      }
      return best;
    };

    const onMove = (moveEvent: PointerEvent) => {
      const next = findTargetIdx(moveEvent.clientY);
      dragTargetRef.current = next;
      setDropTargetIdx(next);
    };

    const cleanup = (commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      const target = dragTargetRef.current;
      setDraggingIdx(null);
      setDropTargetIdx(null);
      dragTargetRef.current = null;
      if (commit && target !== null && target !== fromIdx) {
        commitReorder(fromIdx, target);
      }
    };

    const onUp = () => cleanup(true);
    const onCancel = () => cleanup(false);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const submitNewField = () => {
    const trimmed = newName.trim();
    const problem = fieldNameProblem(
      trimmed,
      item.fields.map((f) => f.name),
    );
    if (problem) {
      setNameError(t(`notetypes.fieldName.${problem}` as const));
      inputRef.current?.focus();
      return;
    }
    setNameError(null);
    onAddField(trimmed, "text");
    setNewName("");
  };

  return (
    <section
      data-testid="studio-fields-section"
      className="rounded-[14px] border border-border bg-card overflow-hidden"
    >
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-start transition-colors hover:bg-accent/50"
      >
        <div className="min-w-0">
          <StudioSectionTitle as="h2">{t("notetypes.studio.tab.fields")}</StudioSectionTitle>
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

      {open && (
        <div className="space-y-2 border-t border-border px-3 py-3">
          <ul ref={listRef} className="space-y-1.5">
            {item.fields.map((field, index) => {
              const role = getFieldTemplateRole(field.name, item.templates);
              const effectiveKind = resolveFieldKind(
                field.name,
                { kind: field.kind },
                item.templates,
              );
              const kindKey = effectiveKind !== "text" ? KIND_KEY[effectiveKind] : undefined;
              const isClozeField = fieldUsesCloze(field.name, item.templates);
              const isDragging = draggingIdx === index;
              const isDropTarget =
                dropTargetIdx === index && draggingIdx !== null && draggingIdx !== index;

              return (
                <li
                  key={field.key ?? `${field.name}-${index}`}
                  data-field-row-ord={index}
                  className={cn(
                    "flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-[10px] border bg-background/70 px-2 py-1.5 transition-colors",
                    isDropTarget ? "border-primary ring-2 ring-primary/40" : "border-border",
                    isDragging && "opacity-60",
                  )}
                >
                  <div className="flex min-w-0 basis-full items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={t("notetypes.studio.fieldReorderHandle", { name: field.name })}
                      disabled={item.fields.length < 2}
                      onPointerDown={(e) => startPointerDrag(e, index)}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowUp") {
                          e.preventDefault();
                          commitReorder(index, index - 1);
                        } else if (e.key === "ArrowDown") {
                          e.preventDefault();
                          commitReorder(index, index + 1);
                        }
                      }}
                      className="flex min-h-11 min-w-11 shrink-0 touch-none cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-accent active:cursor-grabbing disabled:cursor-default disabled:opacity-35 lg:min-h-7 lg:min-w-7"
                    >
                      <GripVertical className="size-3.5" aria-hidden="true" />
                    </button>

                    <span
                      data-field-name="true"
                      className="min-w-0 flex-1 break-words text-xs font-medium text-foreground"
                    >
                      {field.name}
                    </span>
                  </div>

                  <div className="flex min-w-0 basis-full flex-wrap items-center justify-between gap-1 ps-1">
                    <div data-field-badges className="flex min-w-0 flex-wrap items-center gap-1">
                      {field.isSort && (
                        <span
                          title={t("notetypes.field.currentSortField")}
                          className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                        >
                          <Star className="size-2.5 fill-current" aria-hidden="true" />
                          <span>{t("notetypes.field.badge.sort")}</span>
                        </span>
                      )}

                      {isClozeField && (
                        <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                          {t("notetypes.kind.cloze")}
                        </span>
                      )}

                      {kindKey && (
                        <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                          {t(kindKey)}
                        </span>
                      )}

                      <span
                        className={cn(
                          "rounded-md px-1.5 py-0.5 text-[10px] font-medium",
                          role === "unused"
                            ? "bg-secondary text-muted-foreground"
                            : "bg-primary/12 text-primary",
                        )}
                      >
                        {t(ROLE_KEY[role])}
                      </span>
                    </div>

                    <div className="ms-auto flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => commitReorder(index, index - 1)}
                        aria-label={t("notetypes.studio.fieldMoveUp", { name: field.name })}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-35 lg:min-h-7 lg:min-w-7"
                      >
                        <ArrowUp className="size-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={index === item.fields.length - 1}
                        onClick={() => commitReorder(index, index + 1)}
                        aria-label={t("notetypes.studio.fieldMoveDown", { name: field.name })}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-35 lg:min-h-7 lg:min-w-7"
                      >
                        <ArrowDown className="size-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFieldDetail(index)}
                        aria-label={t("notetypes.studio.fieldDetailsFor", { name: field.name })}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground lg:min-h-8 lg:min-w-8"
                      >
                        <MoreHorizontal className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="space-y-1 pt-1">
            <div className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitNewField();
                  }
                }}
                placeholder={t("notetypes.newFieldPlaceholder")}
                aria-label={t("notetypes.newFieldName")}
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? errorId : undefined}
                className="min-h-11 min-w-0 flex-1 rounded-[10px] border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={submitNewField}
                className="min-h-11 shrink-0 gap-1 rounded-[10px] px-2.5 text-xs lg:min-h-9"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t("notetypes.addField")}</span>
              </Button>
            </div>
            {nameError && (
              <p id={errorId} role="alert" className="text-xs text-destructive">
                {nameError}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
