import { useEffect, useRef, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type {
  EditorMode,
  LayoutCatalogEntry,
  LayoutId,
  NoteRow,
  NotetypeDetail,
  NotetypePreset,
  NotetypeSummary,
  RenderedPreview,
  StylePresetId,
  TemplateLintHint,
  TemplateSummary,
} from "@bibalak/ipc-types";
import type { StudioMiniPreviewData } from "@/features/notetypes/studio/studioTypes";
import {
  computeLayoutImpact,
  createPresetForLayout,
  FALLBACK_LAYOUT_CATALOG,
  getPresetTemplateCount,
  mapSlotsForLayout,
} from "@/features/notetypes/simplePresetHelpers";
import type { DraftFieldRecord } from "./fieldOps";
import { ipc } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";

export interface UseNotetypeQueriesParams {
  tauri: boolean;
  selectedId: number | null;
  editorMode: EditorMode;
  draftPreset: NotetypePreset | null;
  draftFieldEntries?: DraftFieldRecord[];
  selectedTemplateOrd: number;
  tmplQfmt: string;
  tmplAfmt: string;
  cssDraft: string;
  previewNoteIndex: number;
  previewTemplateOrd: number;
  changeLayoutOpen?: boolean;
  previewCandidateLayout?: LayoutId | null;
}

const STYLE_PRESET_IDS: StylePresetId[] = [
  "paper-editorial",
  "clean-sans",
  "library-scholar",
  "compact-study",
];

const LAYOUT_IDS: LayoutId[] = [
  "basic",
  "basic-reversed",
  "cloze",
  "type-in",
  "audio-text",
  "image-text",
  "language-card",
];

export interface UseNotetypeQueriesResult {
  notetypesList: NotetypeSummary[];
  isLoadingList: boolean;
  layoutCatalog: LayoutCatalogEntry[];
  detail: NotetypeDetail | null;
  template: TemplateSummary | undefined;
  selectedNoteCount: number;
  sampleNoteList: NoteRow[];
  sampleNoteId: number | null;
  hasSampleNote: boolean;
  activeSampleNoteLabel: string | undefined;
  clampedNoteIdx: number;
  clampedSimpleOrd: number;
  simpleTemplateCount: number;
  previewQuestion: string;
  previewAnswer: string;
  simplePreviewQuestion: string;
  simplePreviewAnswer: string;
  simplePreviewCss: string;
  styleMiniPreviews: Partial<Record<StylePresetId, StudioMiniPreviewData>>;
  layoutMiniPreviews: Partial<Record<LayoutId, StudioMiniPreviewData>>;
  lintHints: TemplateLintHint[];
}

/**
 * Centralises every `useQuery` and preview/lint debounce needed by Note Types
 * (`/notetypes` now, and Card Studio NTR2+ later). Preserves identical query keys
 * and `enabled`/`staleTime` semantics.
 */
export function useNotetypeQueries({
  tauri,
  selectedId,
  editorMode,
  draftPreset,
  draftFieldEntries,
  selectedTemplateOrd,
  tmplQfmt,
  tmplAfmt,
  cssDraft,
  previewNoteIndex,
  previewTemplateOrd,
  changeLayoutOpen = false,
  previewCandidateLayout = null,
}: UseNotetypeQueriesParams): UseNotetypeQueriesResult {
  const notetypes = useQuery({
    queryKey: queryKeys.notetypes,
    queryFn: () => ipc.listNotetypes(),
    enabled: tauri,
  });

  const hasLayoutCatalog = typeof ipc.listNotetypeLayouts === "function";
  const layoutCatalogQuery = useQuery({
    queryKey: queryKeys.notetypesLayouts,
    queryFn: () => ipc.listNotetypeLayouts(),
    enabled: tauri && hasLayoutCatalog,
    staleTime: Infinity,
  });
  const layoutCatalog = layoutCatalogQuery.data ?? FALLBACK_LAYOUT_CATALOG;

  const detailQuery = useQuery({
    queryKey: queryKeys.notetype(selectedId!),
    queryFn: () => ipc.getNotetype(selectedId!),
    enabled: tauri && selectedId !== null,
    staleTime: 30_000,
  });

  const nt: NotetypeDetail | null = detailQuery.data ?? null;
  const notetypesList = notetypes.data ?? [];
  const selectedSummary = notetypesList.find((s) => s.id === nt?.id);
  const selectedNoteCount = selectedSummary?.note_count ?? 0;

  const template: TemplateSummary | undefined = nt?.templates.find(
    (tmpl) => Number(tmpl.ord) === selectedTemplateOrd,
  );

  const PAGE_SIZE = 20;
  const clampedGlobalIdx =
    selectedNoteCount > 0
      ? ((previewNoteIndex % selectedNoteCount) + selectedNoteCount) % selectedNoteCount
      : 0;
  const pageOffset = Math.floor(clampedGlobalIdx / PAGE_SIZE) * PAGE_SIZE;

  const hasNoteLookup = typeof ipc.searchNoteRows === "function";
  const sampleNoteRows = useQuery({
    queryKey: queryKeys.notetypesSampleNotes(selectedId, pageOffset),
    queryFn: () => {
      const escaped = nt!.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      return ipc.searchNoteRows(`note:"${escaped}"`, pageOffset, "sort_field", true, PAGE_SIZE);
    },
    enabled: tauri && selectedId !== null && !!nt && hasNoteLookup && selectedNoteCount > 0,
    staleTime: 30_000,
  });

  const sampleNoteList = sampleNoteRows.data ?? [];
  const idxInPage = clampedGlobalIdx - pageOffset;
  const activeSampleRow =
    sampleNoteList[idxInPage] ??
    (sampleNoteList.length > 0
      ? sampleNoteList[clampedGlobalIdx % sampleNoteList.length]
      : undefined);
  const clampedNoteIdx = sampleNoteList.length > 0 ? clampedGlobalIdx : 0;
  const sampleNoteId = selectedNoteCount > 0 ? (activeSampleRow?.note_id ?? null) : null;
  const activeSampleNoteLabel = activeSampleRow?.sort_field;
  const hasGetNote = typeof ipc.getNote === "function";
  const sampleNote = useQuery({
    queryKey: queryKeys.notesDetail(sampleNoteId ?? -1),
    queryFn: () => ipc.getNote(sampleNoteId!),
    enabled: tauri && sampleNoteId !== null && hasGetNote,
    staleTime: 30_000,
  });

  const hasSampleNote =
    sampleNoteId !== null && Boolean(sampleNote.data?.fields && sampleNote.data.fields.length > 0);
  const sampleFields = hasSampleNote
    ? sampleNote.data!.fields.map((f) => f.value)
    : (nt?.fields.map((f, idx) =>
        Number(nt.kind) === 1 && idx === 0 ? `Sample {{c1::${f.name}}} text` : `(${f.name})`,
      ) ?? []);

  const lastRenderedRef = useRef<{
    id: number | null;
    simple?: RenderedPreview;
    advanced?: RenderedPreview;
  }>({ id: null });
  if (lastRenderedRef.current.id !== selectedId) {
    lastRenderedRef.current = { id: selectedId };
  }

  const preview = useQuery({
    queryKey: queryKeys.notetypesPreview(
      selectedId,
      selectedTemplateOrd,
      tmplQfmt,
      tmplAfmt,
      cssDraft,
      sampleFields.join("\u001f"),
    ),
    queryFn: () =>
      ipc.previewTemplate(selectedId!, selectedTemplateOrd, sampleFields, tmplQfmt, tmplAfmt),
    enabled: tauri && selectedId !== null && !!template && editorMode === "advanced",
    staleTime: 0,
    placeholderData: () => lastRenderedRef.current.advanced,
  });
  if (preview.data && lastRenderedRef.current.id === selectedId) {
    lastRenderedRef.current.advanced = preview.data;
  }

  const [debouncedPreset, setDebouncedPreset] = useState<NotetypePreset | null>(null);
  const lastDebouncedNtRef = useRef<number | null>(null);
  useEffect(() => {
    if (!draftPreset || !nt) {
      setDebouncedPreset(null);
      return;
    }
    if (lastDebouncedNtRef.current !== nt.id) {
      lastDebouncedNtRef.current = nt.id;
      setDebouncedPreset(draftPreset);
      return;
    }
    const timer = window.setTimeout(() => setDebouncedPreset(draftPreset), 120);
    return () => window.clearTimeout(timer);
  }, [draftPreset, nt]);

  const candidateEntry =
    changeLayoutOpen && previewCandidateLayout
      ? layoutCatalog.find((c) => c.layout === previewCandidateLayout)
      : undefined;
  const candidateImpact =
    draftPreset && previewCandidateLayout
      ? computeLayoutImpact(
          draftPreset.layout,
          previewCandidateLayout,
          selectedNoteCount,
          draftPreset.options.includeReverse,
        )
      : null;
  const stagePresetOverride: NotetypePreset | null =
    nt && draftPreset && candidateEntry && candidateImpact?.blockedReason === null
      ? {
          ...draftPreset,
          layout: candidateEntry.layout,
          slots: mapSlotsForLayout(candidateEntry, draftPreset.slots, nt.fields),
        }
      : null;

  const effectivePresetRaw =
    stagePresetOverride ??
    (nt && lastDebouncedNtRef.current === nt.id && debouncedPreset ? debouncedPreset : draftPreset);

  // Map renamed draft field names back to their saved field names when requesting
  // Simple-mode SQLite preview before field ops are persisted via Save.
  const effectivePreset = (() => {
    if (!effectivePresetRaw || !nt || !draftFieldEntries) return effectivePresetRaw;
    let changed = false;
    const savedNameByDraftName = new Map<string, string>();
    for (const entry of draftFieldEntries) {
      if (entry.savedOrd !== null) {
        const savedField = nt.fields[entry.savedOrd];
        if (savedField && savedField.name !== entry.name) {
          savedNameByDraftName.set(entry.name, savedField.name);
        }
      }
    }
    if (savedNameByDraftName.size === 0) return effectivePresetRaw;
    const remappedSlots: Record<string, string> = {};
    for (const [slot, fieldName] of Object.entries(effectivePresetRaw.slots)) {
      const savedName = savedNameByDraftName.get(fieldName);
      if (savedName) {
        remappedSlots[slot] = savedName;
        changed = true;
      } else {
        remappedSlots[slot] = fieldName;
      }
    }
    return changed ? { ...effectivePresetRaw, slots: remappedSlots } : effectivePresetRaw;
  })();
  const simpleTemplateCount = effectivePreset ? getPresetTemplateCount(effectivePreset) : 1;
  const clampedSimpleOrd = Math.min(previewTemplateOrd, Math.max(0, simpleTemplateCount - 1));
  const hasSimplePreview = typeof ipc.previewNotetypePreset === "function";
  const simplePreview = useQuery({
    queryKey: queryKeys.notetypesPresetPreview(
      selectedId,
      clampedSimpleOrd,
      effectivePreset ? JSON.stringify(effectivePreset) : "",
      sampleNoteId,
    ),
    queryFn: () =>
      ipc.previewNotetypePreset(selectedId!, effectivePreset!, clampedSimpleOrd, sampleNoteId),
    enabled:
      tauri &&
      selectedId !== null &&
      editorMode === "simple" &&
      Boolean(effectivePreset) &&
      hasSimplePreview,
    staleTime: 0,
    placeholderData: () => lastRenderedRef.current.simple,
  });
  if (simplePreview.data && lastRenderedRef.current.id === selectedId) {
    lastRenderedRef.current.simple = simplePreview.data;
  }

  const debouncedDesignPreset =
    nt && lastDebouncedNtRef.current === nt.id && debouncedPreset ? debouncedPreset : draftPreset;
  const styleMiniEnabled =
    tauri &&
    selectedId !== null &&
    editorMode === "simple" &&
    Boolean(debouncedDesignPreset) &&
    !nt?.is_image_occlusion &&
    hasSimplePreview;
  const styleMiniQueries = useQueries({
    queries: STYLE_PRESET_IDS.map((sp) => {
      const miniPreset: NotetypePreset | null = debouncedDesignPreset
        ? {
            ...debouncedDesignPreset,
            style: { ...debouncedDesignPreset.style, preset: sp, size: "sm" },
          }
        : null;
      return {
        queryKey: queryKeys.notetypesPresetPreview(
          selectedId,
          0,
          miniPreset ? `style:${sp}:${JSON.stringify(miniPreset)}` : `style:${sp}:empty`,
          sampleNoteId,
        ),
        queryFn: () => ipc.previewNotetypePreset(selectedId!, miniPreset!, 0, sampleNoteId),
        enabled: styleMiniEnabled && Boolean(miniPreset),
        staleTime: 30_000,
      };
    }),
  });
  const styleMiniPreviews: Partial<Record<StylePresetId, StudioMiniPreviewData>> = {};
  STYLE_PRESET_IDS.forEach((sp, idx) => {
    const data = styleMiniQueries[idx]?.data;
    if (data) {
      styleMiniPreviews[sp] = { html: data.question, css: data.css ?? "" };
    }
  });

  const layoutBasePreset: NotetypePreset | null =
    debouncedDesignPreset ??
    (changeLayoutOpen && nt
      ? createPresetForLayout(Number(nt.kind) === 1 ? "cloze" : "basic", layoutCatalog, nt.fields)
      : null);
  const layoutMiniEnabled =
    tauri &&
    selectedId !== null &&
    !nt?.is_image_occlusion &&
    hasSimplePreview &&
    changeLayoutOpen &&
    Boolean(nt) &&
    Boolean(layoutBasePreset);
  const layoutMiniQueries = useQueries({
    queries: LAYOUT_IDS.map((layoutId) => {
      const entry = layoutCatalog.find((c) => c.layout === layoutId);
      const miniPreset: NotetypePreset | null =
        layoutBasePreset && entry && nt
          ? {
              ...layoutBasePreset,
              layout: layoutId,
              slots: mapSlotsForLayout(entry, layoutBasePreset.slots, nt.fields),
              style: { ...layoutBasePreset.style, size: "sm" },
            }
          : null;
      return {
        queryKey: queryKeys.notetypesPresetPreview(
          selectedId,
          0,
          layoutMiniEnabled && miniPreset
            ? `layout:${layoutId}:${JSON.stringify(miniPreset)}`
            : `layout:${layoutId}:idle`,
          sampleNoteId,
        ),
        queryFn: () => ipc.previewNotetypePreset(selectedId!, miniPreset!, 0, sampleNoteId),
        enabled: layoutMiniEnabled && Boolean(miniPreset),
        staleTime: 30_000,
      };
    }),
  });
  const layoutMiniPreviews: Partial<Record<LayoutId, StudioMiniPreviewData>> = {};
  LAYOUT_IDS.forEach((layoutId, idx) => {
    const data = layoutMiniQueries[idx]?.data;
    if (data) {
      layoutMiniPreviews[layoutId] = { html: data.question, css: data.css ?? "" };
    }
  });

  const [debouncedLintDraft, setDebouncedLintDraft] = useState<{
    ntId: number | null;
    ord: number;
    qfmt: string;
    afmt: string;
    css: string;
  }>({ ntId: null, ord: 0, qfmt: "", afmt: "", css: "" });

  useEffect(() => {
    if (!nt || editorMode !== "advanced") {
      setDebouncedLintDraft((prev) =>
        prev.ntId === null ? prev : { ntId: null, ord: 0, qfmt: "", afmt: "", css: "" },
      );
      return;
    }
    if (debouncedLintDraft.ntId !== nt.id || debouncedLintDraft.ord !== selectedTemplateOrd) {
      setDebouncedLintDraft({
        ntId: nt.id,
        ord: selectedTemplateOrd,
        qfmt: tmplQfmt,
        afmt: tmplAfmt,
        css: cssDraft,
      });
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedLintDraft({
        ntId: nt.id,
        ord: selectedTemplateOrd,
        qfmt: tmplQfmt,
        afmt: tmplAfmt,
        css: cssDraft,
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    nt,
    editorMode,
    selectedTemplateOrd,
    tmplQfmt,
    tmplAfmt,
    cssDraft,
    debouncedLintDraft.ntId,
    debouncedLintDraft.ord,
  ]);

  const lastLintRef = useRef<{ id: number | null; hints?: TemplateLintHint[] }>({ id: null });
  if (lastLintRef.current.id !== selectedId) {
    lastLintRef.current = { id: selectedId };
  }

  const hasLint = typeof ipc.lintNotetype === "function";
  const fieldNamesKey = nt?.fields.map((f) => f.name).join("\u001f") ?? "";
  const lintDigestKey =
    editorMode === "advanced"
      ? `adv:${debouncedLintDraft.ord}:${debouncedLintDraft.qfmt}:${debouncedLintDraft.afmt}:${debouncedLintDraft.css}:${fieldNamesKey}`
      : `simple:${nt?.preset?.compiledDigest ?? nt?.css ?? ""}:${fieldNamesKey}`;
  const lintQuery = useQuery({
    queryKey: queryKeys.notetypesLint(selectedId, lintDigestKey),
    queryFn: () =>
      editorMode === "advanced"
        ? ipc.lintNotetype(
            selectedId!,
            debouncedLintDraft.qfmt,
            debouncedLintDraft.afmt,
            debouncedLintDraft.css,
          )
        : ipc.lintNotetype(selectedId!),
    enabled:
      tauri &&
      selectedId !== null &&
      !!nt &&
      hasLint &&
      (editorMode === "simple" || debouncedLintDraft.ntId === nt.id),
    staleTime: editorMode === "advanced" ? 0 : 30_000,
    placeholderData: () => lastLintRef.current.hints,
  });
  if (lintQuery.data && lastLintRef.current.id === selectedId) {
    lastLintRef.current.hints = lintQuery.data;
  }

  return {
    notetypesList,
    isLoadingList: notetypes.isLoading,
    layoutCatalog,
    detail: nt,
    template,
    selectedNoteCount,
    sampleNoteList,
    sampleNoteId,
    hasSampleNote,
    activeSampleNoteLabel,
    clampedNoteIdx,
    clampedSimpleOrd,
    simpleTemplateCount,
    previewQuestion: preview.data?.question ?? "",
    previewAnswer: preview.data?.answer ?? "",
    simplePreviewQuestion: simplePreview.data?.question ?? "",
    simplePreviewAnswer: simplePreview.data?.answer ?? "",
    simplePreviewCss: simplePreview.data?.css ?? nt?.css ?? "",
    styleMiniPreviews,
    layoutMiniPreviews,
    lintHints: lintQuery.data ?? [],
  };
}
