import type {
  EditorMode,
  FieldKind,
  FieldOptions,
  FieldSummary,
  LayoutCatalogEntry,
  NotetypeDetail,
  NotetypePreset,
  TemplateSummary,
} from "@bibalak/ipc-types";
import {
  arePresetsEqual,
  clonePreset,
  createPresetForLayout,
  resolveInitialEditorMode,
} from "@/features/notetypes/simplePresetHelpers";
import { buildFieldReorder } from "@/lib/noteFieldGroups";
import {
  planFieldSaveOps,
  reconcilePartialFieldSave,
  removeFieldFromPreset,
  renameFieldInDraft,
  type DraftFieldRecord,
  type FieldSaveOp,
} from "./fieldOps";

export interface NotetypeDraftContent {
  name: string;
  editorMode: EditorMode;
  preset: NotetypePreset;
  templates: TemplateSummary[];
  css: string;
  fields: FieldSummary[];
  fieldEntries: DraftFieldRecord[];
  sortFieldKey: string;
  nextNewFieldSeq: number;
}

export interface NotetypeDraftState {
  selectedId: number | null;
  selectedTemplateOrd: number;
  saved: NotetypeDetail | null;
  savedMode: EditorMode;
  draft: NotetypeDraftContent | null;
}

export type NotetypeDraftAction =
  | {
      type: "selectNotetype";
      id: number | null;
      detail?: NotetypeDetail | null;
      layoutCatalog?: LayoutCatalogEntry[];
    }
  | {
      type: "hydrateDetail";
      detail: NotetypeDetail;
      layoutCatalog: LayoutCatalogEntry[];
    }
  | { type: "selectTemplate"; ord: number }
  | {
      type: "editPreset";
      updater: NotetypePreset | ((prev: NotetypePreset) => NotetypePreset);
    }
  | {
      type: "editTemplate";
      ord: number;
      name?: string;
      qfmt?: string;
      afmt?: string;
    }
  | { type: "editCss"; css: string }
  | { type: "editName"; name: string }
  | {
      type: "editFields";
      fields: FieldSummary[] | ((prev: FieldSummary[]) => FieldSummary[]);
    }
  | { type: "addFieldDraft"; name: string; kind?: FieldKind }
  | { type: "renameFieldDraft"; key: string; newName: string }
  | { type: "removeFieldDraft"; key: string }
  | { type: "reorderFieldsDraft"; fromIndex: number; toIndex: number }
  | { type: "updateFieldOptionsDraft"; key: string; patch: Partial<FieldOptions> }
  | { type: "setSortFieldDraft"; key: string }
  | {
      type: "reconcilePartialFieldSave";
      refreshedDetail: NotetypeDetail;
      plannedOps: FieldSaveOp[];
      completedCount: number;
      layoutCatalog: LayoutCatalogEntry[];
    }
  | {
      type: "setMode";
      mode: EditorMode;
      preset?: NotetypePreset;
      seed?: {
        templates?: TemplateSummary[];
        css?: string;
      };
    }
  | {
      type: "markSaved";
      detail?: NotetypeDetail;
      layoutCatalog: LayoutCatalogEntry[];
    }
  | { type: "markNameSaved"; name: string }
  | { type: "markAdvancedSaved" }
  | { type: "discard"; layoutCatalog: LayoutCatalogEntry[] };

function cloneTemplate(t: TemplateSummary): TemplateSummary {
  return { ...t };
}

function cloneField(f: FieldSummary): FieldSummary {
  return { ...f, options: { ...f.options } };
}

function cloneDetail(detail: NotetypeDetail): NotetypeDetail {
  return {
    ...detail,
    fields: (detail.fields ?? []).map(cloneField),
    templates: (detail.templates ?? []).map(cloneTemplate),
    preset: detail.preset ? clonePreset(detail.preset) : null,
  };
}

function defaultPresetForDetail(
  detail: NotetypeDetail,
  layoutCatalog: LayoutCatalogEntry[],
  mode: EditorMode,
): NotetypePreset {
  if (detail.preset) {
    return clonePreset({ ...detail.preset, mode });
  }
  const created = createPresetForLayout(
    Number(detail.kind) === 1 ? "cloze" : "basic",
    layoutCatalog,
    detail.fields,
  );
  return { ...created, mode };
}

function cloneEntry(entry: DraftFieldRecord): DraftFieldRecord {
  return { ...entry, options: { ...entry.options } };
}

function syncFieldsFromEntries(entries: DraftFieldRecord[]): FieldSummary[] {
  return entries.map((entry, idx) => ({
    ord: BigInt(idx),
    name: entry.name,
    options: { ...entry.options },
  }));
}

function buildEntriesFromDetail(detail: NotetypeDetail): {
  fieldEntries: DraftFieldRecord[];
  sortFieldKey: string;
} {
  const fieldEntries: DraftFieldRecord[] = detail.fields.map((f, idx) => ({
    key: `saved:${idx}`,
    savedOrd: idx,
    name: f.name,
    options: { ...f.options },
  }));
  const sortOrd = Number(detail.sort_field);
  const sortFieldKey = fieldEntries[sortOrd]?.key ?? fieldEntries[0]?.key ?? "saved:0";
  return { fieldEntries, sortFieldKey };
}

function buildDraftFromDetail(
  detail: NotetypeDetail,
  layoutCatalog: LayoutCatalogEntry[],
): NotetypeDraftContent {
  const mode = resolveInitialEditorMode(detail);
  const { fieldEntries, sortFieldKey } = buildEntriesFromDetail(detail);
  return {
    name: detail.name,
    editorMode: mode,
    preset: defaultPresetForDetail(detail, layoutCatalog, mode),
    templates: detail.templates.map(cloneTemplate),
    css: detail.css,
    fields: syncFieldsFromEntries(fieldEntries),
    fieldEntries,
    sortFieldKey,
    nextNewFieldSeq: 1,
  };
}

export function createInitialNotetypeDraftState(): NotetypeDraftState {
  return {
    selectedId: null,
    selectedTemplateOrd: 0,
    saved: null,
    savedMode: "advanced",
    draft: null,
  };
}

export function selectIsPresetDirty(state: NotetypeDraftState): boolean {
  if (!state.saved || !state.draft) return false;
  if (state.draft.editorMode !== state.savedMode) {
    return true;
  }
  if (state.draft.editorMode !== "simple") return false;
  return !arePresetsEqual(state.draft.preset, state.saved.preset);
}

export function selectIsTemplateDirty(state: NotetypeDraftState, ord?: number): boolean {
  if (!state.saved || !state.draft) return false;
  if (ord !== undefined) {
    const d = state.draft.templates.find((t) => Number(t.ord) === ord);
    const s = state.saved.templates.find((t) => Number(t.ord) === ord);
    if (!d || !s) return Boolean(d !== s);
    return d.name !== s.name || d.qfmt !== s.qfmt || d.afmt !== s.afmt;
  }
  if (state.draft.templates.length !== state.saved.templates.length) return true;
  return state.draft.templates.some((d) => {
    const s = state.saved!.templates.find((t) => Number(t.ord) === Number(d.ord));
    if (!s) return true;
    return d.name !== s.name || d.qfmt !== s.qfmt || d.afmt !== s.afmt;
  });
}

export function selectIsCssDirty(state: NotetypeDraftState): boolean {
  if (!state.saved || !state.draft) return false;
  return state.draft.css !== state.saved.css;
}

export function selectIsFieldsDirty(state: NotetypeDraftState): boolean {
  if (!state.saved || !state.draft) return false;
  return (
    planFieldSaveOps({
      savedFields: state.saved.fields,
      savedSortOrd: Number(state.saved.sort_field),
      draftFields: state.draft.fieldEntries,
      draftSortKey: state.draft.sortFieldKey,
    }).length > 0
  );
}

export function selectIsNameDirty(state: NotetypeDraftState): boolean {
  if (!state.saved || !state.draft) return false;
  return state.draft.name !== state.saved.name;
}

export function selectIsDirty(state: NotetypeDraftState): boolean {
  return (
    selectIsPresetDirty(state) ||
    selectIsTemplateDirty(state) ||
    selectIsCssDirty(state) ||
    selectIsFieldsDirty(state) ||
    selectIsNameDirty(state)
  );
}

/**
 * Pure reducer managing the active note type snapshot (`saved`) and editable
 * `draft`. `dirty` is always derived by comparing `draft` against `saved`.
 */
export function notetypeDraftReducer(
  state: NotetypeDraftState,
  action: NotetypeDraftAction,
): NotetypeDraftState {
  switch (action.type) {
    case "selectNotetype": {
      if (action.id === null) {
        return createInitialNotetypeDraftState();
      }
      if (
        action.detail &&
        action.detail.id === action.id &&
        Array.isArray(action.detail.fields) &&
        Array.isArray(action.detail.templates)
      ) {
        const saved = cloneDetail(action.detail);
        return {
          selectedId: action.id,
          selectedTemplateOrd: 0,
          saved,
          savedMode: resolveInitialEditorMode(saved),
          draft: buildDraftFromDetail(saved, action.layoutCatalog ?? []),
        };
      }
      if (action.id === state.selectedId) {
        return state;
      }
      return {
        ...state,
        selectedId: action.id,
        selectedTemplateOrd: 0,
        saved: null,
        savedMode: "advanced",
        draft: null,
      };
    }

    case "hydrateDetail": {
      const nextSaved = cloneDetail(action.detail);
      const nextSavedMode = resolveInitialEditorMode(nextSaved);

      if (!state.saved || !state.draft || state.saved.id !== nextSaved.id) {
        return {
          selectedId: nextSaved.id,
          selectedTemplateOrd: 0,
          saved: nextSaved,
          savedMode: nextSavedMode,
          draft: buildDraftFromDetail(nextSaved, action.layoutCatalog),
        };
      }

      const keepPreset = selectIsPresetDirty(state);
      const keepCss = selectIsCssDirty(state);
      const keepFields = selectIsFieldsDirty(state);
      const keepName = selectIsNameDirty(state);
      const nextMode = keepPreset ? state.draft.editorMode : nextSavedMode;

      const mergedTemplates = nextSaved.templates.map((savedTmpl) => {
        const ord = Number(savedTmpl.ord);
        if (selectIsTemplateDirty(state, ord)) {
          const existingDraft = state.draft!.templates.find((t) => Number(t.ord) === ord);
          if (existingDraft) return cloneTemplate(existingDraft);
        }
        return cloneTemplate(savedTmpl);
      });

      const ordStillExists = mergedTemplates.some(
        (t) => Number(t.ord) === state.selectedTemplateOrd,
      );

      const freshFieldMeta = buildEntriesFromDetail(nextSaved);
      const nextEntries = keepFields
        ? state.draft.fieldEntries.map(cloneEntry)
        : freshFieldMeta.fieldEntries;

      return {
        selectedId: nextSaved.id,
        selectedTemplateOrd: ordStillExists ? state.selectedTemplateOrd : 0,
        saved: nextSaved,
        savedMode: nextSavedMode,
        draft: {
          name: keepName ? state.draft.name : nextSaved.name,
          editorMode: nextMode,
          preset: keepPreset
            ? clonePreset(state.draft.preset)
            : defaultPresetForDetail(nextSaved, action.layoutCatalog, nextMode),
          templates: mergedTemplates,
          css: keepCss ? state.draft.css : nextSaved.css,
          fields: syncFieldsFromEntries(nextEntries),
          fieldEntries: nextEntries,
          sortFieldKey: keepFields ? state.draft.sortFieldKey : freshFieldMeta.sortFieldKey,
          nextNewFieldSeq: keepFields ? state.draft.nextNewFieldSeq : 1,
        },
      };
    }

    case "selectTemplate":
      return { ...state, selectedTemplateOrd: action.ord };

    case "editPreset": {
      if (!state.draft) return state;
      const nextPreset =
        typeof action.updater === "function" ? action.updater(state.draft.preset) : action.updater;
      return {
        ...state,
        draft: {
          ...state.draft,
          preset: clonePreset(nextPreset),
        },
      };
    }

    case "editTemplate": {
      if (!state.draft) return state;
      const templates = state.draft.templates.map((t) =>
        Number(t.ord) === action.ord
          ? {
              ...t,
              name: action.name ?? t.name,
              qfmt: action.qfmt ?? t.qfmt,
              afmt: action.afmt ?? t.afmt,
            }
          : t,
      );
      return {
        ...state,
        draft: {
          ...state.draft,
          templates,
        },
      };
    }

    case "editCss": {
      if (!state.draft) return state;
      return {
        ...state,
        draft: {
          ...state.draft,
          css: action.css,
        },
      };
    }

    case "editName": {
      if (!state.draft) return state;
      return {
        ...state,
        draft: {
          ...state.draft,
          name: action.name,
        },
      };
    }

    case "editFields": {
      if (!state.draft) return state;
      const nextFields =
        typeof action.fields === "function" ? action.fields(state.draft.fields) : action.fields;
      let seq = state.draft.nextNewFieldSeq;
      const prevByOrd = new Map(
        state.draft.fieldEntries.filter((e) => e.savedOrd !== null).map((e) => [e.savedOrd!, e]),
      );
      const nextEntries: DraftFieldRecord[] = nextFields.map((f) => {
        const existing = prevByOrd.get(Number(f.ord));
        if (existing) {
          return { ...existing, name: f.name, options: { ...f.options } };
        }
        return {
          key: `new-${seq++}`,
          savedOrd: null,
          name: f.name,
          options: { ...f.options },
        };
      });
      const sortStillPresent = nextEntries.some((e) => e.key === state.draft!.sortFieldKey);
      return {
        ...state,
        draft: {
          ...state.draft,
          fields: syncFieldsFromEntries(nextEntries),
          fieldEntries: nextEntries,
          sortFieldKey: sortStillPresent
            ? state.draft.sortFieldKey
            : (nextEntries[0]?.key ?? state.draft.sortFieldKey),
          nextNewFieldSeq: seq,
        },
      };
    }

    case "addFieldDraft": {
      if (!state.draft) return state;
      const cleanName = action.name.trim();
      const newEntry: DraftFieldRecord = {
        key: `new-${state.draft.nextNewFieldSeq}`,
        savedOrd: null,
        name: cleanName,
        options: {
          direction: "auto",
          font: "",
          size: 0,
          description: "",
          kind: action.kind ?? "text",
        },
      };
      const nextEntries = [...state.draft.fieldEntries, newEntry];
      return {
        ...state,
        draft: {
          ...state.draft,
          fields: syncFieldsFromEntries(nextEntries),
          fieldEntries: nextEntries,
          nextNewFieldSeq: state.draft.nextNewFieldSeq + 1,
        },
      };
    }

    case "renameFieldDraft": {
      if (!state.draft) return state;
      const targetEntry = state.draft.fieldEntries.find((e) => e.key === action.key);
      if (!targetEntry) return state;
      const oldName = targetEntry.name;
      const cleanNewName = action.newName.trim();
      if (!cleanNewName || oldName === cleanNewName) return state;

      const nextEntries = state.draft.fieldEntries.map((e) =>
        e.key === action.key ? { ...cloneEntry(e), name: cleanNewName } : e,
      );
      const rewritten = renameFieldInDraft({
        templates: state.draft.templates,
        preset: state.draft.preset,
        css: state.draft.css,
        oldName,
        newName: cleanNewName,
      });

      return {
        ...state,
        draft: {
          ...state.draft,
          fields: syncFieldsFromEntries(nextEntries),
          fieldEntries: nextEntries,
          templates: rewritten.templates.map(cloneTemplate),
          preset: clonePreset(rewritten.preset),
        },
      };
    }

    case "removeFieldDraft": {
      if (!state.draft || state.draft.fieldEntries.length <= 1) return state;
      const removed = state.draft.fieldEntries.find((e) => e.key === action.key);
      if (!removed) return state;
      const nextEntries = state.draft.fieldEntries.filter((e) => e.key !== action.key);
      const nextSortKey =
        state.draft.sortFieldKey === action.key
          ? (nextEntries[0]?.key ?? state.draft.sortFieldKey)
          : state.draft.sortFieldKey;
      const nextPreset = removeFieldFromPreset(state.draft.preset, removed.name);
      return {
        ...state,
        draft: {
          ...state.draft,
          fields: syncFieldsFromEntries(nextEntries),
          fieldEntries: nextEntries,
          sortFieldKey: nextSortKey,
          preset: clonePreset(nextPreset),
        },
      };
    }

    case "reorderFieldsDraft": {
      if (!state.draft) return state;
      const { fromIndex, toIndex } = action;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.draft.fieldEntries.length ||
        toIndex >= state.draft.fieldEntries.length
      ) {
        return state;
      }
      const order = buildFieldReorder(state.draft.fieldEntries.length, fromIndex, toIndex);
      const nextEntries = order.map((idx) => state.draft!.fieldEntries[idx]!);
      return {
        ...state,
        draft: {
          ...state.draft,
          fields: syncFieldsFromEntries(nextEntries),
          fieldEntries: nextEntries,
        },
      };
    }

    case "updateFieldOptionsDraft": {
      if (!state.draft) return state;
      const nextEntries = state.draft.fieldEntries.map((e) =>
        e.key === action.key ? { ...e, options: { ...e.options, ...action.patch } } : e,
      );
      return {
        ...state,
        draft: {
          ...state.draft,
          fields: syncFieldsFromEntries(nextEntries),
          fieldEntries: nextEntries,
        },
      };
    }

    case "setSortFieldDraft": {
      if (!state.draft) return state;
      if (!state.draft.fieldEntries.some((e) => e.key === action.key)) return state;
      return {
        ...state,
        draft: {
          ...state.draft,
          sortFieldKey: action.key,
        },
      };
    }

    case "reconcilePartialFieldSave": {
      if (!state.saved || !state.draft) return state;
      const nextSaved = cloneDetail(action.refreshedDetail);
      const nextSavedMode = resolveInitialEditorMode(nextSaved);
      const reconciled = reconcilePartialFieldSave({
        plannedOps: action.plannedOps,
        completedCount: action.completedCount,
        savedFieldsBefore: state.saved.fields,
        refreshedFields: nextSaved.fields,
        draftFields: state.draft.fieldEntries,
        draftSortKey: state.draft.sortFieldKey,
      });

      const keepPreset =
        state.draft.editorMode !== state.savedMode ||
        (state.draft.editorMode === "simple" &&
          !arePresetsEqual(state.draft.preset, nextSaved.preset));
      const keepCss = state.draft.css !== nextSaved.css;
      const keepName = state.draft.name !== nextSaved.name;
      const nextMode = keepPreset ? state.draft.editorMode : nextSavedMode;

      const mergedTemplates = nextSaved.templates.map((savedTmpl) => {
        const ord = Number(savedTmpl.ord);
        const existingDraft = state.draft!.templates.find((t) => Number(t.ord) === ord);
        if (
          existingDraft &&
          (existingDraft.name !== savedTmpl.name ||
            existingDraft.qfmt !== savedTmpl.qfmt ||
            existingDraft.afmt !== savedTmpl.afmt)
        ) {
          return cloneTemplate(existingDraft);
        }
        return cloneTemplate(savedTmpl);
      });

      return {
        selectedId: nextSaved.id,
        selectedTemplateOrd: mergedTemplates.some(
          (t) => Number(t.ord) === state.selectedTemplateOrd,
        )
          ? state.selectedTemplateOrd
          : 0,
        saved: nextSaved,
        savedMode: nextSavedMode,
        draft: {
          ...state.draft,
          name: keepName ? state.draft.name : nextSaved.name,
          editorMode: nextMode,
          preset: keepPreset
            ? clonePreset(state.draft.preset)
            : defaultPresetForDetail(nextSaved, action.layoutCatalog, nextMode),
          templates: mergedTemplates,
          css: keepCss ? state.draft.css : nextSaved.css,
          fields: syncFieldsFromEntries(reconciled.draftFields),
          fieldEntries: reconciled.draftFields,
          sortFieldKey: reconciled.draftSortKey,
        },
      };
    }

    case "setMode": {
      if (!state.draft) return state;
      const nextPreset = action.preset
        ? clonePreset({ ...action.preset, mode: action.mode })
        : clonePreset({ ...state.draft.preset, mode: action.mode });
      const nextTemplates = action.seed?.templates
        ? action.seed.templates.map(cloneTemplate)
        : state.draft.templates;
      const nextOrd = nextTemplates.some((t) => Number(t.ord) === state.selectedTemplateOrd)
        ? state.selectedTemplateOrd
        : Number(nextTemplates[0]?.ord ?? 0);
      return {
        ...state,
        selectedTemplateOrd: nextOrd,
        draft: {
          ...state.draft,
          editorMode: action.mode,
          preset: nextPreset,
          templates: nextTemplates,
          css: action.seed?.css ?? state.draft.css,
        },
      };
    }

    case "markSaved": {
      const base = action.detail ? cloneDetail(action.detail) : state.saved;
      if (!base) return state;
      return {
        selectedId: base.id,
        selectedTemplateOrd: state.selectedTemplateOrd,
        saved: base,
        savedMode: resolveInitialEditorMode(base),
        draft: buildDraftFromDetail(base, action.layoutCatalog),
      };
    }

    case "markNameSaved": {
      if (!state.saved || !state.draft) return state;
      return {
        ...state,
        saved: { ...cloneDetail(state.saved), name: action.name },
        draft: { ...state.draft, name: action.name },
      };
    }

    case "markAdvancedSaved": {
      if (!state.saved || !state.draft) return state;
      const updatedSaved: NotetypeDetail = {
        ...cloneDetail(state.saved),
        templates: state.draft.templates.map(cloneTemplate),
        css: state.draft.css,
      };
      return {
        ...state,
        saved: updatedSaved,
      };
    }

    case "discard": {
      if (!state.saved) return state;
      return {
        selectedId: state.saved.id,
        selectedTemplateOrd: 0,
        saved: state.saved,
        savedMode: state.savedMode,
        draft: buildDraftFromDetail(state.saved, action.layoutCatalog),
      };
    }
  }
}
