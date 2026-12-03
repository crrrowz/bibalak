import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Code2, Copy, Image as ImageIcon, Plus, Search, Trash2, X } from "lucide-react";
import type {
  FieldKind,
  LayoutCatalogEntry,
  NotetypeDetail,
  NotetypeSummary,
} from "@bibalak/ipc-types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ipc } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { handleRadioGroupKeyDown } from "@/lib/radioGroupKeys";
import { t, tn, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  compilePresetClient,
  createPresetForLayout,
  defaultFieldsForNewLayout,
  FALLBACK_LAYOUT_CATALOG,
  getPresetTemplateCount,
} from "../simplePresetHelpers";
import {
  buildNewNotetypePlan,
  suggestUniqueNotetypeName,
  validateNotetypeName,
  type NewNotetypeFieldDraft,
  type NewNotetypePlan,
  type NewNotetypeSource,
} from "../state/newNotetypePlan";
import { validateFieldName } from "../state/fieldOps";
import { StudioMiniCardPreview } from "./StudioMiniCardPreview";
import { StudioSectionTitle } from "./StudioSectionTitle";

export interface StudioNewNotetypeDialogProps {
  open: boolean;
  layouts: LayoutCatalogEntry[];
  notetypesList: NotetypeSummary[];
  activeNotetypeId: number | null;
  activeNotetypeDetail: NotetypeDetail | null;
  night?: boolean;
  isSubmitting?: boolean;
  submitError?: string | null;
  onClearError?: () => void;
  onClose: () => void;
  onCreate: (plan: NewNotetypePlan) => void;
}

type StepNumber = 1 | 2 | 3;

const IO_FIXED_FIELDS: ReadonlyArray<{ key: string; name: string; kind: FieldKind }> = [
  { key: "io-0", name: "Occlusion", kind: "text" },
  { key: "io-1", name: "Image", kind: "image" },
  { key: "io-2", name: "Header", kind: "text" },
  { key: "io-3", name: "Back Extra", kind: "text" },
  { key: "io-4", name: "Comments", kind: "text" },
];

type SourceChoiceKey = LayoutCatalogEntry["layout"] | "copy" | "io" | "blank";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMustacheSample(
  rawQfmt: string,
  values: Map<string, string>,
  labels: {
    sampleWord: string;
    sampleFrontText: string;
    sampleClozeText: string;
    sampleTypeLabel: string;
    sampleHintLabel: string;
  },
): string {
  return rawQfmt
    .replace(/\{\{\^([^}]+)\}\}[\s\S]*?\{\{\/\1\}\}/g, "")
    .replace(/\{\{#([^}]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, "$2")
    .replace(
      /\{\{cloze:([^}]+)\}\}/g,
      () =>
        `${escapeHtml(labels.sampleWord)} <span class="cloze">[${escapeHtml(labels.sampleClozeText)}]</span>`,
    )
    .replace(
      /\{\{type:([^}]+)\}\}/g,
      () =>
        `<div style="margin-top:0.35rem;border:1px solid currentColor;border-radius:6px;padding:0.2rem 0.5rem;opacity:0.65;font-size:0.85em">${escapeHtml(labels.sampleTypeLabel)}</div>`,
    )
    .replace(/\{\{hint:([^}]+)\}\}/g, () => escapeHtml(labels.sampleHintLabel))
    .replace(
      /\{\{furigana:([^}]+)\}\}/g,
      (_m, f: string) => values.get(f) ?? escapeHtml(labels.sampleFrontText),
    )
    .replace(
      /\{\{tts [^:]+:([^}]+)\}\}/g,
      (_m, f: string) => values.get(f) ?? escapeHtml(labels.sampleFrontText),
    )
    .replace(
      /\{\{([^}]+)\}\}/g,
      (_m, f: string) => values.get(f.trim()) ?? escapeHtml(labels.sampleFrontText),
    );
}

function buildSampleHtmlForLayout(entry: LayoutCatalogEntry): {
  html: string;
  secondaryHtml?: string;
  css: string;
} {
  const fields = defaultFieldsForNewLayout(entry);
  const summaries = fields.map((f, idx) => ({
    ord: BigInt(idx),
    name: f.name,
    options: { direction: "auto" as const, font: "", size: 0, description: "", kind: f.kind },
  }));
  const preset = createPresetForLayout(entry.layout, [entry]);
  const compiled = compilePresetClient(preset, summaries);
  const rawQfmt = compiled.templates[0]?.qfmt ?? "";
  const secondQfmt = compiled.templates.length > 1 ? compiled.templates[1]?.qfmt : undefined;

  const values = new Map<string, string>();
  const sampleWord = t("notetypes.studio.sampleWordLabel");
  const sampleFrontText = t("notetypes.studio.sampleFrontText");
  const sampleBackText = t("notetypes.studio.sampleBackText");
  const sampleWordText = t("notetypes.studio.sampleWordText");
  const sampleMeaningText = t("notetypes.studio.sampleMeaningText");
  const sampleTranscriptText = t("notetypes.studio.sampleTranscriptText");
  const sampleClozeText = t("notetypes.studio.sampleClozeText");
  const sampleHintLabel = t("notetypes.studio.sampleHintLabel");
  const sampleImageLabel = t("notetypes.studio.sampleImageLabel");
  const sampleAudioLabel = t("notetypes.studio.sampleAudioLabel");
  const sampleTypeLabel = t("notetypes.studio.sampleTypePrompt");
  const pickSampleText = (fieldName: string): string => {
    const key = fieldName.trim().toLowerCase();
    if (key === "word") return sampleWordText;
    if (key === "meaning") return sampleMeaningText;
    if (key === "back" || key === "answer") return sampleBackText;
    if (key === "transcript") return sampleTranscriptText;
    return sampleFrontText;
  };
  for (const f of fields) {
    if (f.kind === "image") {
      values.set(
        f.name,
        `<span style="display:inline-flex;align-items:center;padding:0.25rem 0.6rem;border:1px dashed currentColor;border-radius:6px;opacity:0.75">${escapeHtml(sampleImageLabel)}</span>`,
      );
    } else if (f.kind === "audio") {
      values.set(
        f.name,
        `<span style="display:inline-flex;align-items:center;padding:0.2rem 0.55rem;border:1px solid currentColor;border-radius:999px;opacity:0.85">${escapeHtml(sampleAudioLabel)}</span>`,
      );
    } else {
      values.set(f.name, escapeHtml(pickSampleText(f.name)));
    }
  }

  const labels = {
    sampleWord,
    sampleFrontText,
    sampleClozeText,
    sampleTypeLabel,
    sampleHintLabel,
  };
  const html = renderMustacheSample(rawQfmt, values, labels);
  const secondaryHtml = secondQfmt ? renderMustacheSample(secondQfmt, values, labels) : undefined;

  return { html, secondaryHtml, css: compiled.css };
}

function buildInitialDraftForSource(
  sourceKey: SourceChoiceKey,
  layouts: LayoutCatalogEntry[],
  notetypesList: NotetypeSummary[],
  copySourceId: number | null,
  activeNotetypeDetail: NotetypeDetail | null,
  existingNames: string[],
): { name: string; fields: NewNotetypeFieldDraft[] } {
  if (sourceKey === "io") {
    return {
      name: suggestUniqueNotetypeName(t("notetypes.studio.newImageOcclusion"), existingNames),
      fields: IO_FIXED_FIELDS.map((f) => ({ key: f.key, name: f.name, kind: f.kind })),
    };
  }

  if (sourceKey === "blank") {
    return {
      name: suggestUniqueNotetypeName(t("notetypes.defaultName"), existingNames),
      fields: [
        { key: "blank-0", originOrd: 0, originalName: "Front", name: "Front", kind: "text" },
        { key: "blank-1", originOrd: 1, originalName: "Back", name: "Back", kind: "text" },
      ],
    };
  }

  if (sourceKey === "copy") {
    const srcSummary = notetypesList.find((n) => n.id === copySourceId) ?? notetypesList[0] ?? null;
    const baseName = srcSummary
      ? t("notetypes.copyName", { name: srcSummary.name })
      : t("notetypes.defaultName");
    const detailFields =
      activeNotetypeDetail && srcSummary && activeNotetypeDetail.id === srcSummary.id
        ? activeNotetypeDetail.fields.map((f, idx) => ({
            key: `copy-${idx}`,
            originOrd: idx,
            originalName: f.name,
            name: f.name,
            kind: (f.options.kind ?? "text") as FieldKind,
          }))
        : (srcSummary?.field_names ?? ["Front", "Back"]).map((fn, idx) => ({
            key: `copy-${idx}`,
            originOrd: idx,
            originalName: fn,
            name: fn,
            kind: "text" as FieldKind,
          }));
    return {
      name: suggestUniqueNotetypeName(baseName, existingNames),
      fields: detailFields,
    };
  }

  const entry = layouts.find((l) => l.layout === sourceKey) ?? layouts[0];
  if (!entry) {
    return {
      name: suggestUniqueNotetypeName(t("notetypes.defaultName"), existingNames),
      fields: [
        { key: "def-0", originOrd: 0, originalName: "Front", name: "Front", kind: "text" },
        { key: "def-1", originOrd: 1, originalName: "Back", name: "Back", kind: "text" },
      ],
    };
  }
  const starterCount = Number(entry.kind) === 1 ? 1 : 2;
  const layoutName = t(`notetypes.layout.${entry.layout}.name` as const);
  const defs = defaultFieldsForNewLayout(entry);
  return {
    name: suggestUniqueNotetypeName(layoutName, existingNames),
    fields: defs.map((f, idx) => ({
      key: `${entry.layout}-${idx}`,
      originOrd: idx < starterCount ? idx : null,
      originalName: f.name,
      name: f.name,
      kind: f.kind,
    })),
  };
}

function ReadonlyFieldPills({
  items,
  testId,
  className,
}: {
  items: Array<{ key: string; name: string; kind: FieldKind }>;
  testId?: string;
  className?: string;
}) {
  return (
    <ul data-testid={testId} className={cn("flex flex-wrap gap-1.5", className)}>
      {items.map((f) => (
        <li
          key={f.key}
          dir="auto"
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground [unicode-bidi:isolate]"
        >
          <span>{f.name}</span>
          {f.kind !== "text" && (
            <span className="rounded bg-muted px-1 py-0.5 text-[10px] font-normal text-muted-foreground">
              {t(`notetypes.field.kind.${f.kind}` as const)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Real Card Studio 3-step wizard for creating a note type from a layout,
 * copying an existing note type, adding stock Image Occlusion, or starting
 * from clean templates in the Code tab.
 */
export function StudioNewNotetypeDialog({
  open,
  layouts: layoutsProp,
  notetypesList,
  activeNotetypeId,
  activeNotetypeDetail,
  night = false,
  isSubmitting = false,
  submitError = null,
  onClearError,
  onClose,
  onCreate,
}: StudioNewNotetypeDialogProps) {
  const locale = useLocale((s) => s.locale);
  const layouts = layoutsProp.length > 0 ? layoutsProp : FALLBACK_LAYOUT_CATALOG;
  const titleId = useId();
  const nameInputId = useId();
  const nameErrId = useId();
  const addFieldInputId = useId();
  const addFieldErrId = useId();
  const copyFilterId = useId();
  const copySelectId = useId();
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const copyPickerRef = useRef<HTMLDivElement | null>(null);
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const fieldCounterRef = useRef(0);

  const existingNames = useMemo(() => notetypesList.map((n) => n.name), [notetypesList]);

  const initialSourceKey: SourceChoiceKey = layouts[0]?.layout ?? "basic";
  const defaultCopyId = activeNotetypeId ?? notetypesList[0]?.id ?? null;

  const [step, setStep] = useState<StepNumber>(1);
  const [sourceKey, setSourceKey] = useState<SourceChoiceKey>(initialSourceKey);
  const [copySourceId, setCopySourceId] = useState<number | null>(defaultCopyId);
  const [copySearch, setCopySearch] = useState("");
  const [name, setName] = useState("");
  const [fields, setFields] = useState<NewNotetypeFieldDraft[]>([]);
  const [newFieldText, setNewFieldText] = useState("");
  const [addFieldError, setAddFieldError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  const hasGetNotetype = typeof ipc.getNotetype === "function";
  const copySourceQuery = useQuery({
    queryKey: queryKeys.notetype(copySourceId ?? -1),
    queryFn: () => ipc.getNotetype(copySourceId!),
    enabled: open && sourceKey === "copy" && copySourceId !== null && hasGetNotetype,
    staleTime: 30_000,
  });
  const effectiveCopyDetail =
    copySourceQuery.data ??
    (activeNotetypeDetail && activeNotetypeDetail.id === copySourceId
      ? activeNotetypeDetail
      : null);

  useEffect(() => {
    if (
      !open ||
      sourceKey !== "copy" ||
      !effectiveCopyDetail ||
      effectiveCopyDetail.id !== copySourceId
    ) {
      return;
    }
    setFields(
      effectiveCopyDetail.fields.map((f, idx) => ({
        key: `copy-${effectiveCopyDetail.id}-${idx}`,
        originOrd: idx,
        originalName: f.name,
        name: f.name,
        kind: (f.options.kind ?? "text") as FieldKind,
      })),
    );
  }, [open, sourceKey, copySourceId, effectiveCopyDetail]);

  // Reset form cleanly each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    const startKey: SourceChoiceKey = layouts[0]?.layout ?? "basic";
    const startCopyId = activeNotetypeId ?? notetypesList[0]?.id ?? null;
    const seeded = buildInitialDraftForSource(
      startKey,
      layouts,
      notetypesList,
      startCopyId,
      activeNotetypeDetail,
      existingNames,
    );
    setStep(1);
    setSourceKey(startKey);
    setCopySourceId(startCopyId);
    setCopySearch("");
    setName(seeded.name);
    setFields(seeded.fields);
    setNewFieldText("");
    setAddFieldError(null);
    setDirty(false);
    setDiscardConfirmOpen(false);
    onClearError?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when dialog opens
  }, [open]);

  // Move focus to each step heading when the dialog opens or step changes.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) stepHeadingRef.current?.focus();
    });
    return () => {
      cancelled = true;
    };
  }, [open, step]);

  // Keep the Copy picker panel scrolled cleanly into view when chosen on shorter viewports.
  useEffect(() => {
    if (!open || step !== 1 || sourceKey !== "copy") return;
    const raf = requestAnimationFrame(() => {
      copyPickerRef.current?.scrollIntoView?.({ block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, step, sourceKey]);

  const layoutPreviews = useMemo(() => {
    void locale;
    return layouts.map((entry) => ({ entry, preview: buildSampleHtmlForLayout(entry) }));
  }, [layouts, locale]);

  const sourceOrder = useMemo<SourceChoiceKey[]>(
    () => [...layouts.map((l) => l.layout), "copy", "io", "blank"],
    [layouts],
  );

  const filteredCopyList = useMemo(() => {
    const q = copySearch.trim().toLowerCase();
    if (!q) return notetypesList;
    return notetypesList.filter((n) => n.name.toLowerCase().includes(q));
  }, [notetypesList, copySearch]);

  const selectedCopySummary = useMemo(
    () => notetypesList.find((n) => n.id === copySourceId) ?? filteredCopyList[0] ?? null,
    [notetypesList, filteredCopyList, copySourceId],
  );

  const copyPreviewFields = useMemo<Array<{ key: string; name: string; kind: FieldKind }>>(() => {
    if (effectiveCopyDetail && effectiveCopyDetail.id === (selectedCopySummary?.id ?? -1)) {
      return effectiveCopyDetail.fields.map((f, idx) => ({
        key: `copy-prev-${effectiveCopyDetail.id}-${idx}`,
        name: f.name,
        kind: (f.options.kind ?? "text") as FieldKind,
      }));
    }
    return (selectedCopySummary?.field_names ?? []).map((fn, idx) => ({
      key: `copy-prev-sum-${idx}`,
      name: fn,
      kind: "text" as FieldKind,
    }));
  }, [effectiveCopyDetail, selectedCopySummary]);

  const selectSource = (nextKey: SourceChoiceKey, nextCopyId = copySourceId) => {
    setSourceKey(nextKey);
    setNewFieldText("");
    setAddFieldError(null);
    onClearError?.();
    if (!dirty) {
      const seeded = buildInitialDraftForSource(
        nextKey,
        layouts,
        notetypesList,
        nextCopyId,
        activeNotetypeDetail,
        existingNames,
      );
      setName(seeded.name);
      setFields(seeded.fields);
    } else if (nextKey === "io") {
      setFields(IO_FIXED_FIELDS.map((f) => ({ key: f.key, name: f.name, kind: f.kind })));
    } else if (nextKey === "copy" || nextKey !== sourceKey) {
      const seeded = buildInitialDraftForSource(
        nextKey,
        layouts,
        notetypesList,
        nextCopyId,
        activeNotetypeDetail,
        existingNames,
      );
      setFields(seeded.fields);
    }
  };

  const nameErrorCode = validateNotetypeName(name, existingNames);
  const nameErrorMessage =
    nameErrorCode === "empty"
      ? t("notetypes.studio.newNameEmptyError")
      : nameErrorCode === "duplicate"
        ? t("notetypes.studio.newNameDuplicateError", { name: name.trim() })
        : null;

  const fieldRowErrors = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of fields) {
      const key = f.name.trim().toLowerCase();
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return fields.map((f) => {
      const v = validateFieldName(f.name, []);
      if (v === "empty") return t("notetypes.studio.newFieldEmptyError");
      if (v === "syntax") return t("notetypes.studio.newFieldInvalidError");
      if ((counts.get(f.name.trim().toLowerCase()) ?? 0) > 1) {
        return t("notetypes.studio.newFieldDuplicateError");
      }
      return null;
    });
  }, [fields]);

  const hasValidFields =
    fields.length > 0 &&
    (sourceKey === "io" || sourceKey === "copy" || fieldRowErrors.every((e) => e === null));

  const canProceedFromStep1 =
    sourceKey !== "copy" || (copySourceId !== null && notetypesList.length > 0);
  const canProceedFromStep2 = nameErrorMessage === null && hasValidFields;

  const resolvedSource = useMemo<NewNotetypeSource>(() => {
    if (sourceKey === "io") return { kind: "io" };
    if (sourceKey === "blank") return { kind: "blank", cardKind: 0 };
    if (sourceKey === "copy") {
      return { kind: "copy", sourceId: copySourceId ?? notetypesList[0]?.id ?? 1 };
    }
    const entry = layouts.find((l) => l.layout === sourceKey) ?? layouts[0]!;
    return { kind: "layout", entry };
  }, [sourceKey, copySourceId, notetypesList, layouts]);

  const plan = useMemo(
    () =>
      buildNewNotetypePlan({
        source: resolvedSource,
        name,
        fields,
        layoutCatalog: layouts,
      }),
    [resolvedSource, name, fields, layouts],
  );

  const summarySourceLabel = useMemo(() => {
    if (sourceKey === "io") return t("notetypes.studio.newImageOcclusion");
    if (sourceKey === "blank") return t("notetypes.studio.newBlankOption");
    if (sourceKey === "copy") {
      const src = notetypesList.find((n) => n.id === copySourceId);
      return src
        ? `${t("notetypes.studio.newCopyExisting")}: ${src.name}`
        : t("notetypes.studio.newCopyExisting");
    }
    const entry = layouts.find((l) => l.layout === sourceKey);
    return entry ? t(`notetypes.layout.${entry.layout}.name` as const) : "";
  }, [sourceKey, copySourceId, notetypesList, layouts]);

  const summaryCardCount = useMemo(() => {
    if (sourceKey === "io" || sourceKey === "blank") return 1;
    if (sourceKey === "copy") {
      return effectiveCopyDetail ? Math.max(1, effectiveCopyDetail.templates.length) : 1;
    }
    return plan.preset ? getPresetTemplateCount(plan.preset) : 1;
  }, [sourceKey, effectiveCopyDetail, plan.preset]);

  const summaryTargetTab = useMemo<"design" | "code">(() => {
    if (sourceKey === "copy" && effectiveCopyDetail) {
      return effectiveCopyDetail.preset?.mode === "simple" &&
        !effectiveCopyDetail.is_image_occlusion
        ? "design"
        : "code";
    }
    return plan.initialTab;
  }, [sourceKey, effectiveCopyDetail, plan.initialTab]);

  const requestClose = () => {
    if (isSubmitting) return;
    if (dirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    onClose();
  };

  const handleStep1RadioKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === "Enter" && canProceedFromStep1) {
      e.preventDefault();
      setStep(2);
      return;
    }
    const availableOrder =
      notetypesList.length === 0 ? sourceOrder.filter((k) => k !== "copy") : sourceOrder;
    const currentKey = sourceOrder[idx];
    const availIdx = currentKey ? availableOrder.indexOf(currentKey) : -1;
    if (availIdx === -1) return;
    handleRadioGroupKeyDown(e, availableOrder, availIdx, (nextKey) => {
      selectSource(nextKey);
      const nextDomIdx = sourceOrder.indexOf(nextKey);
      if (nextDomIdx !== -1) {
        radioRefs.current[nextDomIdx]?.focus();
      }
    });
  };

  const handleRenameField = (idx: number, nextName: string) => {
    setDirty(true);
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, name: nextName } : f)));
  };

  const handleFieldKindChange = (idx: number, nextKind: FieldKind) => {
    setDirty(true);
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, kind: nextKind } : f)));
  };

  const handleRemoveField = (idx: number) => {
    if (fields.length <= 1) return;
    setDirty(true);
    setFields((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddField = () => {
    const trimmed = newFieldText.trim();
    const err = validateFieldName(
      trimmed,
      fields.map((f) => f.name),
    );
    if (err === "empty") {
      setAddFieldError(t("notetypes.studio.newFieldEmptyError"));
      return;
    }
    if (err === "duplicate") {
      setAddFieldError(t("notetypes.studio.newFieldDuplicateError"));
      return;
    }
    if (err === "syntax") {
      setAddFieldError(t("notetypes.studio.newFieldInvalidError"));
      return;
    }
    fieldCounterRef.current += 1;
    setDirty(true);
    setFields((prev) => [
      ...prev,
      { key: `added-${fieldCounterRef.current}`, originOrd: null, name: trimmed, kind: "text" },
    ]);
    setNewFieldText("");
    setAddFieldError(null);
  };

  const stepHeading =
    step === 1
      ? t("notetypes.studio.newStepHeadingStart")
      : step === 2
        ? t("notetypes.studio.newStepHeadingFields")
        : t("notetypes.studio.newStepHeadingCreate");

  return (
    <>
      <Dialog
        open={open}
        onClose={requestClose}
        closeOnEscape={!discardConfirmOpen && !isSubmitting}
        closeOnBackdrop={!discardConfirmOpen && !isSubmitting}
        ariaLabel={t("notetypes.studio.newDialogTitle")}
        className="flex max-h-[calc(100dvh-2rem)] w-[min(94vw,760px)] max-w-[760px] flex-col overflow-hidden p-0 sm:h-[624px] max-[599px]:fixed max-[599px]:inset-0 max-[599px]:h-dvh max-[599px]:max-h-dvh max-[599px]:w-screen max-[599px]:max-w-none max-[599px]:rounded-none max-[599px]:border-0"
      >
        <div
          data-testid="studio-new-notetype-dialog"
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {/* Dialog header + step strip */}
          <header className="shrink-0 border-b border-border bg-card px-4 py-2.5 sm:px-5 sm:py-3.5">
            <div className="flex items-center justify-between gap-2">
              <StudioSectionTitle as="h2" id={titleId} className="text-base">
                {t("notetypes.studio.newDialogTitle")}
              </StudioSectionTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={requestClose}
                aria-label={t("notetypes.studio.syntaxClose")}
                className="size-8 rounded-lg max-lg:min-h-[44px] max-lg:min-w-[44px]"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
            <nav
              aria-label={t("notetypes.studio.newStepAnnouncement", {
                step,
                label: stepHeading,
              })}
              className="mt-2 flex flex-wrap items-center gap-1.5 text-xs sm:mt-2.5"
            >
              {(
                [
                  { num: 1 as StepNumber, label: t("notetypes.studio.newStepStart") },
                  { num: 2 as StepNumber, label: t("notetypes.studio.newStepFields") },
                  { num: 3 as StepNumber, label: t("notetypes.studio.newStepCreate") },
                ] as const
              ).map((s) => {
                const active = step === s.num;
                const done = step > s.num;
                const reachable = s.num < step || (s.num === 2 && canProceedFromStep1);
                return (
                  <button
                    key={s.num}
                    type="button"
                    disabled={!reachable && !active}
                    onClick={() => {
                      if (reachable && !active) setStep(s.num);
                    }}
                    aria-current={active ? "step" : undefined}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition-colors max-lg:min-h-[44px] max-[599px]:px-2 max-[599px]:text-[11px]",
                      active
                        ? "bg-primary/14 text-primary ring-1 ring-primary/40"
                        : done
                          ? "bg-muted text-foreground hover:bg-accent"
                          : "text-muted-foreground disabled:opacity-60",
                    )}
                  >
                    {done && <Check className="size-3" aria-hidden="true" />}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </nav>
          </header>

          {/* Scrollable dialog body (dialog height locked on desktop; gutter reserved to stop grid reflow) */}
          <div
            data-testid="new-notetype-dialog-body"
            style={{ scrollbarGutter: "stable" }}
            className="min-h-0 flex-1 overflow-y-auto px-4 py-2.5 sm:px-5 sm:py-3"
          >
            <p className="sr-only" aria-live="polite">
              {t("notetypes.studio.newStepAnnouncement", {
                step,
                label: stepHeading,
              })}
            </p>
            <StudioSectionTitle
              as="h3"
              ref={stepHeadingRef}
              tabIndex={-1}
              className="mb-2 text-sm focus:outline-none"
            >
              {stepHeading}
            </StudioSectionTitle>

            {step === 1 && (
              <div className="space-y-2.5">
                <div
                  role="radiogroup"
                  aria-label={t("notetypes.studio.newStepStart")}
                  className="space-y-2.5"
                >
                  {/* 7 Built-in layout cards with CardFace gallery thumbnails (2 cols on phone) */}
                  <div
                    data-testid="new-layout-gallery"
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  >
                    {layoutPreviews.map(({ entry, preview }, idx) => {
                      const selected = sourceKey === entry.layout;
                      const count = entry.layout === "basic-reversed" ? 2 : 1;
                      return (
                        <button
                          key={entry.layout}
                          ref={(el) => {
                            radioRefs.current[idx] = el;
                          }}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          tabIndex={selected ? 0 : -1}
                          onClick={() => selectSource(entry.layout)}
                          onKeyDown={(e) => handleStep1RadioKeyDown(e, idx)}
                          className={cn(
                            "group flex flex-col overflow-hidden rounded-lg border text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-[44px]",
                            selected
                              ? "border-primary bg-primary/5 ring-1 ring-primary"
                              : "border-border bg-card hover:bg-muted/40",
                          )}
                        >
                          {preview.secondaryHtml ? (
                            <div className="grid w-full grid-cols-2 border-b border-border/60">
                              <StudioMiniCardPreview
                                html={preview.html}
                                css={preview.css}
                                night={night}
                                frameWidth={100}
                                className="h-[48px] border-e border-border/60 sm:h-[64px]"
                              />
                              <StudioMiniCardPreview
                                html={preview.secondaryHtml}
                                css={preview.css}
                                night={night}
                                frameWidth={100}
                                className="h-[48px] sm:h-[64px]"
                              />
                            </div>
                          ) : (
                            <StudioMiniCardPreview
                              html={preview.html}
                              css={preview.css}
                              night={night}
                              className="h-[48px] border-b border-border/60 sm:h-[64px]"
                            />
                          )}
                          <div className="px-2 py-1.5 sm:px-2.5">
                            <div className="text-xs font-medium text-foreground">
                              {t(`notetypes.layout.${entry.layout}.name` as const)}
                            </div>
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {tn("notetypes.studio.cardsPerNote", count)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Copy existing, Image Occlusion, Blank custom code */}
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 sm:gap-2">
                    {(
                      [
                        {
                          key: "copy" as const,
                          idx: layouts.length,
                          icon: (
                            <Copy className="size-4 text-muted-foreground" aria-hidden="true" />
                          ),
                          title: t("notetypes.studio.newCopyExisting"),
                          desc: t("notetypes.studio.newCopyDesc"),
                          disabled: notetypesList.length === 0,
                        },
                        {
                          key: "io" as const,
                          idx: layouts.length + 1,
                          icon: (
                            <ImageIcon
                              className="size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                          ),
                          title: t("notetypes.studio.newImageOcclusion"),
                          desc: t("notetypes.studio.newImageOcclusionDesc"),
                          disabled: false,
                        },
                        {
                          key: "blank" as const,
                          idx: layouts.length + 2,
                          icon: (
                            <Code2 className="size-4 text-muted-foreground" aria-hidden="true" />
                          ),
                          title: t("notetypes.studio.newBlankOption"),
                          desc: t("notetypes.studio.newBlankDesc"),
                          disabled: false,
                        },
                      ] as const
                    ).map((item) => {
                      const selected = sourceKey === item.key;
                      return (
                        <button
                          key={item.key}
                          ref={(el) => {
                            radioRefs.current[item.idx] = el;
                          }}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={item.disabled}
                          tabIndex={selected ? 0 : -1}
                          onClick={() => selectSource(item.key)}
                          onKeyDown={(e) => handleStep1RadioKeyDown(e, item.idx)}
                          className={cn(
                            "flex flex-col items-start gap-1 rounded-lg border p-2 sm:p-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 max-lg:min-h-[44px]",
                            selected
                              ? "border-primary bg-primary/5 ring-1 ring-primary"
                              : "border-border bg-card hover:bg-muted/40",
                          )}
                        >
                          <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                            {item.icon}
                            <span>{item.title}</span>
                          </div>
                          <p className="text-[11px] leading-snug text-muted-foreground">
                            {item.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Copy source selector (outside radiogroup so nested input/select stay valid HTML) */}
                {sourceKey === "copy" && notetypesList.length > 0 && (
                  <div
                    ref={copyPickerRef}
                    data-testid="copy-source-panel"
                    className="space-y-2 rounded-lg border border-border bg-muted/30 p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor={copySelectId} className="text-xs font-medium text-foreground">
                        {t("notetypes.studio.newCopySourceLabel")}
                      </label>
                      {notetypesList.length > 8 && (
                        <div className="relative w-full sm:w-56">
                          <Search
                            className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <input
                            id={copyFilterId}
                            type="search"
                            value={copySearch}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCopySearch(val);
                              const q = val.trim().toLowerCase();
                              const firstMatch = notetypesList.find((n) =>
                                n.name.toLowerCase().includes(q),
                              );
                              if (firstMatch) {
                                setCopySourceId(firstMatch.id);
                                selectSource("copy", firstMatch.id);
                              }
                            }}
                            placeholder={t("notetypes.studio.newCopySearchPlaceholder")}
                            aria-label={t("notetypes.studio.newCopySearchPlaceholder")}
                            className="h-8 w-full rounded-md border border-input bg-background pe-2.5 ps-8 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-[44px]"
                          />
                        </div>
                      )}
                    </div>
                    {filteredCopyList.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t("notetypes.studio.newCopyNoMatches")}
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <select
                          id={copySelectId}
                          dir="auto"
                          value={copySourceId ?? filteredCopyList[0]!.id}
                          onChange={(e) => {
                            const nextId = Number(e.target.value);
                            setCopySourceId(nextId);
                            selectSource("copy", nextId);
                          }}
                          className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56 sm:shrink-0 max-lg:min-h-[44px]"
                        >
                          {filteredCopyList.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.name}
                            </option>
                          ))}
                        </select>
                        <ReadonlyFieldPills
                          items={copyPreviewFields}
                          testId="copy-source-fields"
                          className="min-w-0 flex-1"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                {/* Note type name */}
                <div className="space-y-1.5">
                  <label
                    htmlFor={nameInputId}
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("notetypes.studio.newNameLabel")}
                  </label>
                  <input
                    id={nameInputId}
                    dir="auto"
                    value={name}
                    onChange={(e) => {
                      setDirty(true);
                      setName(e.target.value);
                    }}
                    aria-invalid={nameErrorMessage !== null}
                    aria-describedby={nameErrorMessage ? nameErrId : undefined}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-[44px]"
                  />
                  {nameErrorMessage && (
                    <p id={nameErrId} role="alert" className="text-xs text-destructive">
                      {nameErrorMessage}
                    </p>
                  )}
                </div>

                {/* Fields */}
                <div className="space-y-2">
                  <div className="text-xs font-medium text-foreground">
                    {t("notetypes.studio.newFieldsLabel")}
                  </div>

                  {sourceKey === "io" || sourceKey === "copy" ? (
                    <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                      <p className="text-xs text-muted-foreground">
                        {sourceKey === "io"
                          ? t("notetypes.studio.newFieldsReadonlyNote")
                          : t("notetypes.studio.newFieldsCopyReadonlyNote")}
                      </p>
                      <ReadonlyFieldPills items={fields} />
                    </div>
                  ) : (
                    <>
                      <ul className="space-y-1.5">
                        {fields.map((f, idx) => {
                          const rowErr = fieldRowErrors[idx];
                          const rowErrId = `${nameInputId}-ferr-${idx}`;
                          const lockedReasonId = `${nameInputId}-flocked-${idx}`;
                          const requiredFields =
                            resolvedSource.kind === "layout"
                              ? resolvedSource.entry.slots
                                  .filter((s) => s.required)
                                  .map((s) => s.defaultField.trim().toLowerCase())
                              : [];
                          const originKey = (f.originalName ?? "").trim().toLowerCase();
                          const lockedByLayout =
                            originKey.length > 0 && requiredFields.includes(originKey);
                          return (
                            <li key={f.key} className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="w-5 shrink-0 text-center text-xs text-muted-foreground tnum">
                                  {idx + 1}
                                </span>
                                <input
                                  dir="auto"
                                  value={f.name}
                                  aria-label={t("notetypes.studio.newFieldRenameLabel", {
                                    index: idx + 1,
                                  })}
                                  aria-invalid={rowErr !== null}
                                  aria-describedby={rowErr ? rowErrId : undefined}
                                  onChange={(e) => handleRenameField(idx, e.target.value)}
                                  className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-[44px] max-[599px]:text-sm"
                                />
                                <select
                                  aria-label={`${t("notetypes.field.kind")} ${idx + 1}`}
                                  value={f.kind}
                                  onChange={(e) =>
                                    handleFieldKindChange(idx, e.target.value as FieldKind)
                                  }
                                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-[44px]"
                                >
                                  <option value="text">{t("notetypes.field.kind.text")}</option>
                                  <option value="image">{t("notetypes.field.kind.image")}</option>
                                  <option value="audio">{t("notetypes.field.kind.audio")}</option>
                                  <option value="video">{t("notetypes.field.kind.video")}</option>
                                </select>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={fields.length <= 1 || lockedByLayout}
                                  title={
                                    lockedByLayout
                                      ? t("notetypes.studio.newFieldRequiredByLayout")
                                      : undefined
                                  }
                                  aria-label={t("notetypes.studio.newRemoveField", {
                                    name: f.name,
                                  })}
                                  aria-describedby={
                                    lockedByLayout ? lockedReasonId : rowErr ? rowErrId : undefined
                                  }
                                  onClick={() => handleRemoveField(idx)}
                                  className="size-8 shrink-0 text-muted-foreground hover:text-destructive max-lg:min-h-[44px] max-lg:min-w-[44px]"
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                </Button>
                              </div>
                              {lockedByLayout && (
                                <p
                                  id={lockedReasonId}
                                  className="ps-7 text-[11px] text-muted-foreground"
                                >
                                  {t("notetypes.studio.newFieldRequiredByLayout")}
                                </p>
                              )}
                              {rowErr && (
                                <p id={rowErrId} className="ps-7 text-xs text-destructive">
                                  {rowErr}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>

                      {/* Add field row */}
                      <div className="pt-1">
                        <div className="flex items-center gap-2">
                          <input
                            id={addFieldInputId}
                            dir="auto"
                            value={newFieldText}
                            onChange={(e) => {
                              setNewFieldText(e.target.value);
                              setAddFieldError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddField();
                              }
                            }}
                            placeholder={t("notetypes.studio.newAddFieldPlaceholder")}
                            aria-label={t("notetypes.studio.newAddFieldPlaceholder")}
                            aria-invalid={addFieldError !== null}
                            aria-describedby={addFieldError ? addFieldErrId : undefined}
                            className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-[44px] max-[599px]:text-sm"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleAddField}
                            className="h-8 gap-1 px-2.5 text-xs max-lg:min-h-[44px]"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                            <span>{t("notetypes.studio.newAddFieldButton")}</span>
                          </Button>
                        </div>
                        {addFieldError && (
                          <p id={addFieldErrId} className="mt-1 text-xs text-destructive">
                            {addFieldError}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
                  <p className="text-sm text-foreground">
                    {tn("notetypes.studio.newSummaryReady", fields.length, {
                      name: name.trim(),
                    })}
                  </p>
                  <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">
                        {t("notetypes.studio.newNameLabel")}
                      </dt>
                      <dd
                        dir="auto"
                        className="mt-0.5 font-medium text-foreground [unicode-bidi:isolate]"
                      >
                        {name.trim()}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("notetypes.studio.newSummarySourceLabel")}
                      </dt>
                      <dd
                        dir="auto"
                        className="mt-0.5 font-medium text-foreground [unicode-bidi:isolate]"
                      >
                        {summarySourceLabel}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("notetypes.studio.newSummaryTargetLabel")}
                      </dt>
                      <dd className="mt-0.5 font-medium text-foreground">
                        {summaryTargetTab === "design"
                          ? t("notetypes.studio.newSummaryTargetDesign")
                          : t("notetypes.studio.newSummaryTargetCode")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("notetypes.cards")}</dt>
                      <dd className="mt-0.5 font-medium text-foreground">
                        {tn("notetypes.studio.cardsPerNote", summaryCardCount)}
                      </dd>
                    </div>
                  </dl>
                  <div>
                    <div className="text-xs text-muted-foreground">
                      {t("notetypes.studio.newFieldsLabel")}
                    </div>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {fields.map((f) => (
                        <li
                          key={f.key}
                          dir="auto"
                          className="rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground [unicode-bidi:isolate]"
                        >
                          {f.name.trim()}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    {submitError}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sticky footer */}
          <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-card px-4 py-2 sm:px-5 sm:py-3">
            <div>
              {step > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  className="max-lg:min-h-[44px]"
                >
                  {t("notetypes.studio.wizardBack")}
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={isSubmitting}
                onClick={requestClose}
                className="max-lg:min-h-[44px]"
              >
                {t("common.cancel")}
              </Button>
              {step === 1 && (
                <Button
                  type="button"
                  disabled={!canProceedFromStep1}
                  onClick={() => setStep(2)}
                  className="max-lg:min-h-[44px]"
                >
                  {t("notetypes.studio.wizardNext")}
                </Button>
              )}
              {step === 2 && (
                <Button
                  type="button"
                  disabled={!canProceedFromStep2}
                  onClick={() => setStep(3)}
                  className="max-lg:min-h-[44px]"
                >
                  {t("notetypes.studio.wizardNext")}
                </Button>
              )}
              {step === 3 && (
                <Button
                  type="button"
                  disabled={isSubmitting || !canProceedFromStep2}
                  onClick={() => onCreate(plan)}
                  className="max-lg:min-h-[44px]"
                >
                  {isSubmitting
                    ? t("notetypes.studio.newCreating")
                    : t("notetypes.studio.wizardCreate")}
                </Button>
              )}
            </div>
          </footer>
        </div>
      </Dialog>

      <ConfirmDialog
        open={discardConfirmOpen}
        title={t("notetypes.studio.newDiscardTitle")}
        description={t("notetypes.studio.newDiscardDesc")}
        confirmLabel={t("notetypes.studio.newDiscardConfirm")}
        cancelLabel={t("notetypes.studio.newKeepEditing")}
        variant="destructive"
        onCancel={() => setDiscardConfirmOpen(false)}
        onConfirm={() => {
          setDiscardConfirmOpen(false);
          onClose();
        }}
      />
    </>
  );
}
