import { useCallback, useMemo, useReducer } from "react";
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
import type { FieldSaveOp } from "./fieldOps";
import {
  createInitialNotetypeDraftState,
  type NotetypeDraftState,
  notetypeDraftReducer,
  selectIsCssDirty,
  selectIsDirty,
  selectIsFieldsDirty,
  selectIsNameDirty,
  selectIsPresetDirty,
  selectIsTemplateDirty,
} from "./notetypeDraft";

/**
 * React hook wrapping `notetypeDraftReducer` with stable action helpers and
 * derived dirty flags for NoteTypes / Card Studio.
 */
export function useNotetypeDraft(initialState?: NotetypeDraftState) {
  const [state, dispatch] = useReducer(
    notetypeDraftReducer,
    initialState,
    (arg) => arg ?? createInitialNotetypeDraftState(),
  );

  const selectNotetype = useCallback(
    (id: number | null, detail?: NotetypeDetail | null, layoutCatalog?: LayoutCatalogEntry[]) => {
      dispatch({ type: "selectNotetype", id, detail, layoutCatalog });
    },
    [],
  );

  const hydrateDetail = useCallback(
    (detail: NotetypeDetail, layoutCatalog: LayoutCatalogEntry[]) => {
      dispatch({ type: "hydrateDetail", detail, layoutCatalog });
    },
    [],
  );

  const selectTemplate = useCallback((ord: number) => {
    dispatch({ type: "selectTemplate", ord });
  }, []);

  const editPreset = useCallback(
    (updater: NotetypePreset | ((prev: NotetypePreset) => NotetypePreset)) => {
      dispatch({ type: "editPreset", updater });
    },
    [],
  );

  const editTemplate = useCallback(
    (ord: number, patch: { name?: string; qfmt?: string; afmt?: string }) => {
      dispatch({ type: "editTemplate", ord, ...patch });
    },
    [],
  );

  const editCss = useCallback((css: string) => {
    dispatch({ type: "editCss", css });
  }, []);

  const editName = useCallback((name: string) => {
    dispatch({ type: "editName", name });
  }, []);

  const editFields = useCallback(
    (fields: FieldSummary[] | ((prev: FieldSummary[]) => FieldSummary[])) => {
      dispatch({ type: "editFields", fields });
    },
    [],
  );

  const addFieldDraft = useCallback((name: string, kind?: FieldKind) => {
    dispatch({ type: "addFieldDraft", name, kind });
  }, []);

  const renameFieldDraft = useCallback((key: string, newName: string) => {
    dispatch({ type: "renameFieldDraft", key, newName });
  }, []);

  const removeFieldDraft = useCallback((key: string) => {
    dispatch({ type: "removeFieldDraft", key });
  }, []);

  const reorderFieldsDraft = useCallback((fromIndex: number, toIndex: number) => {
    dispatch({ type: "reorderFieldsDraft", fromIndex, toIndex });
  }, []);

  const updateFieldOptionsDraft = useCallback((key: string, patch: Partial<FieldOptions>) => {
    dispatch({ type: "updateFieldOptionsDraft", key, patch });
  }, []);

  const setSortFieldDraft = useCallback((key: string) => {
    dispatch({ type: "setSortFieldDraft", key });
  }, []);

  const reconcilePartialFieldSave = useCallback(
    (
      refreshedDetail: NotetypeDetail,
      plannedOps: FieldSaveOp[],
      completedCount: number,
      layoutCatalog: LayoutCatalogEntry[],
    ) => {
      dispatch({
        type: "reconcilePartialFieldSave",
        refreshedDetail,
        plannedOps,
        completedCount,
        layoutCatalog,
      });
    },
    [],
  );

  const setMode = useCallback(
    (
      mode: EditorMode,
      preset?: NotetypePreset,
      seed?: { templates?: TemplateSummary[]; css?: string },
    ) => {
      dispatch({ type: "setMode", mode, preset, seed });
    },
    [],
  );

  const markSaved = useCallback(
    (detail: NotetypeDetail | undefined, layoutCatalog: LayoutCatalogEntry[]) => {
      dispatch({ type: "markSaved", detail, layoutCatalog });
    },
    [],
  );

  const markNameSaved = useCallback((name: string) => {
    dispatch({ type: "markNameSaved", name });
  }, []);

  const markAdvancedSaved = useCallback(() => {
    dispatch({ type: "markAdvancedSaved" });
  }, []);

  const discard = useCallback((layoutCatalog: LayoutCatalogEntry[]) => {
    dispatch({ type: "discard", layoutCatalog });
  }, []);

  const activeTemplateDraft: TemplateSummary | undefined = useMemo(
    () => state.draft?.templates.find((t) => Number(t.ord) === state.selectedTemplateOrd),
    [state.draft, state.selectedTemplateOrd],
  );

  return {
    state,
    selectedId: state.selectedId,
    selectedTemplateOrd: state.selectedTemplateOrd,
    draft: state.draft,
    activeTemplateDraft,
    editorMode: state.draft?.editorMode ?? "advanced",
    draftPreset: state.draft?.preset ?? null,
    cssDraft: state.draft?.css ?? "",
    isPresetDirty: selectIsPresetDirty(state),
    isTemplateDirty: selectIsTemplateDirty(state, state.selectedTemplateOrd),
    isCssDirty: selectIsCssDirty(state),
    isFieldsDirty: selectIsFieldsDirty(state),
    isNameDirty: selectIsNameDirty(state),
    isDirty: selectIsDirty(state),
    selectNotetype,
    hydrateDetail,
    selectTemplate,
    editPreset,
    editTemplate,
    editCss,
    editName,
    editFields,
    addFieldDraft,
    renameFieldDraft,
    removeFieldDraft,
    reorderFieldsDraft,
    updateFieldOptionsDraft,
    setSortFieldDraft,
    reconcilePartialFieldSave,
    setMode,
    markSaved,
    markNameSaved,
    markAdvancedSaved,
    discard,
  };
}
