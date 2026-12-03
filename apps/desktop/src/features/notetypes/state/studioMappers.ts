import type {
  FieldSummary,
  NotetypeDetail,
  NotetypeOrigin,
  NotetypeSummary,
  TemplateSummary,
} from "@bibalak/ipc-types";
import type { NotetypeDraftContent } from "@/features/notetypes/state/notetypeDraft";
import type {
  StudioFieldDraft,
  StudioGroup,
  StudioNotetypeItem,
} from "@/features/notetypes/studio/studioTypes";
import { resolveFieldKind } from "@/lib/noteFieldGroups";

function mapFieldsToStudioDraft(
  fields: FieldSummary[],
  sortFieldOrd: number,
  templates: TemplateSummary[],
  sortFieldKey?: string,
  fieldEntries?: NotetypeDraftContent["fieldEntries"],
): StudioFieldDraft[] {
  return fields.map((f, idx) => {
    const entry = fieldEntries?.[idx];
    const opts = entry?.options ?? f.options;
    const name = entry?.name ?? f.name;
    const editorFont =
      opts?.font === "mono" || opts?.font === "monospace"
        ? "mono"
        : opts?.font === "serif"
          ? "serif"
          : "sans";
    const isSort =
      entry && sortFieldKey ? entry.key === sortFieldKey : Number(f.ord) === sortFieldOrd;
    return {
      key: entry?.key,
      name,
      kind: resolveFieldKind(name, opts, templates),
      direction: opts?.direction ?? "auto",
      addHint: opts?.description ?? "",
      editorFont,
      size: opts?.size ?? 0,
      isSort,
    };
  });
}

export function originToStudioGroup(origin: NotetypeOrigin): StudioGroup {
  switch (origin) {
    case "builtin":
      return "builtin";
    case "imported":
      return "imported";
    case "user":
      return "mine";
  }
}

/**
 * Map backend `NotetypeSummary` rows and the active `NotetypeDetail` + draft into
 * the item shape consumed by `StudioShell`, `StudioHeader`, and `StudioListPane`.
 * Contains zero mock or fake-compiler dependencies.
 */
export function buildStudioShellItems(
  summaries: NotetypeSummary[],
  activeDetail: NotetypeDetail | null,
  draft: NotetypeDraftContent | null,
): StudioNotetypeItem[] {
  return summaries.map((summary) => {
    const isSelected = activeDetail !== null && summary.id === activeDetail.id;
    const templates: TemplateSummary[] = isSelected
      ? (draft?.templates ?? activeDetail.templates)
      : [];
    const name = isSelected && draft ? draft.name : summary.name;
    const fields =
      isSelected && draft
        ? mapFieldsToStudioDraft(
            draft.fields,
            Number(activeDetail?.sort_field ?? 0),
            templates,
            draft.sortFieldKey,
            draft.fieldEntries,
          )
        : isSelected && activeDetail
          ? mapFieldsToStudioDraft(
              activeDetail.fields,
              Number(activeDetail.sort_field ?? 0),
              templates,
            )
          : [];

    return {
      id: String(summary.id),
      name,
      group: originToStudioGroup(summary.origin),
      kind: Number(summary.kind) === 1 ? 1 : 0,
      isImageOcclusion: Boolean(summary.is_image_occlusion),
      editorMode:
        isSelected && draft ? (draft.editorMode === "simple" ? "design" : "code") : "design",
      noteCount: summary.note_count,
      usedInDecks: summary.deck_count,
      preset: isSelected && draft ? draft.preset : null,
      templates,
      css: isSelected && draft ? draft.css : "",
      fields,
      sampleNotes: [],
      problems: [],
    };
  });
}

export function buildFallbackStudioItem(
  detail: NotetypeDetail,
  summary: NotetypeSummary | undefined,
  draft: NotetypeDraftContent | null,
): StudioNotetypeItem {
  const templates = draft?.templates ?? detail.templates;
  return {
    id: String(detail.id),
    name: draft?.name ?? detail.name,
    group: originToStudioGroup(summary?.origin ?? "user"),
    kind: Number(detail.kind) === 1 ? 1 : 0,
    isImageOcclusion: Boolean(detail.is_image_occlusion),
    editorMode: draft?.editorMode === "simple" ? "design" : "code",
    noteCount: summary?.note_count ?? 0,
    usedInDecks: summary?.deck_count ?? 0,
    preset: draft?.preset ?? detail.preset ?? null,
    templates,
    css: draft?.css ?? detail.css,
    fields: draft
      ? mapFieldsToStudioDraft(
          draft.fields,
          Number(detail.sort_field ?? 0),
          templates,
          draft.sortFieldKey,
          draft.fieldEntries,
        )
      : mapFieldsToStudioDraft(detail.fields, Number(detail.sort_field ?? 0), templates),
    sampleNotes: [],
    problems: [],
  };
}
