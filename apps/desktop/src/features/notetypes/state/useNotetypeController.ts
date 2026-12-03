import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import type {
  EditorMode,
  FieldKind,
  FieldOptions,
  LayoutId,
  NotetypeDetail,
  NotetypePreset,
} from "@bibalak/ipc-types";
import type { StudioFieldDraft } from "@/features/notetypes/studio/studioTypes";
import {
  arePresetsEqual,
  canReturnToSimple,
  clonePreset,
  compilePresetClient,
  createPresetForLayout,
  detectStockPresetClient,
  getPresetTemplateCount,
  mapSlotsForLayout,
} from "@/features/notetypes/simplePresetHelpers";
import {
  buildFallbackStudioItem,
  buildStudioShellItems,
} from "@/features/notetypes/state/studioMappers";
import {
  createInitialStudioUiState,
  resolvePreviewNight,
  studioUiReducer,
  type StudioTab,
  type StudioUiState,
} from "@/features/notetypes/state/studioUi";
import { type NotetypeDraftState, selectIsDirty } from "@/features/notetypes/state/notetypeDraft";
import { useNotetypeDraft } from "@/features/notetypes/state/useNotetypeDraft";
import { useNotetypeMutations } from "@/features/notetypes/state/useNotetypeMutations";
import { useNotetypeQueries } from "@/features/notetypes/state/useNotetypeQueries";
import { getLocale, t, tn } from "@/lib/i18n";
import { ipc, isTauri } from "@/lib/ipc";
import { useTheme } from "@/stores/theme";
import { toast } from "@/stores/toast";

export interface RouteBlockerState {
  status: string;
  proceed?: () => void;
  reset?: () => void;
}

export interface ConfirmDialogRequest {
  open: boolean;
  title: string;
  description: string;
  variant?: "destructive" | "default";
  confirmLabel?: string;
  onConfirm: () => void;
}

export type StudioViewportMode = "desktop" | "tablet" | "phone";

function readViewportInfo(): { mode: StudioViewportMode; defaultCollapsed: boolean } {
  if (typeof window === "undefined") {
    return { mode: "desktop", defaultCollapsed: false };
  }
  const w = window.innerWidth;
  if (w < 600) return { mode: "phone", defaultCollapsed: true };
  if (w < 1024) return { mode: "tablet", defaultCollapsed: true };
  return { mode: "desktop", defaultCollapsed: w < 1440 };
}

function readUrlNotetypeId(routerSearchId?: number): number | null {
  if (
    typeof routerSearchId === "number" &&
    Number.isInteger(routerSearchId) &&
    routerSearchId > 0
  ) {
    return routerSearchId;
  }
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("id");
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function writeUrlNotetypeId(id: number | null): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (id !== null) {
    params.set("id", String(id));
  } else {
    params.delete("id");
  }
  const qs = params.toString();
  const nextUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
  window.history.replaceState(null, "", nextUrl);
}

interface PersistedLocaleSwitchSnapshot {
  draftState: NotetypeDraftState;
  uiState: StudioUiState;
  activeFieldKey: string | null;
}

const localeRemountSnapshots = new WeakMap<QueryClient, PersistedLocaleSwitchSnapshot>();

/**
 * Screen-level composition hook binding `useNotetypeDraft`, `studioUiReducer`,
 * `useNotetypeQueries`, and `useNotetypeMutations` for Card Studio (`/notetypes`).
 */
export function useNotetypeController() {
  const tauri = isTauri();
  const night = useTheme((s) => s.resolved === "dark");
  const queryClient = useQueryClient();
  const mountedLocaleRef = useRef(getLocale());
  const [restoredOnMount] = useState<PersistedLocaleSwitchSnapshot | null>(
    () => localeRemountSnapshots.get(queryClient) ?? null,
  );

  const router = useRouter({ warn: false });
  const rawRouterSearch = router?.state?.location?.search as { id?: unknown } | undefined;
  const routerSearchId = typeof rawRouterSearch?.id === "number" ? rawRouterSearch.id : undefined;

  const draftApi = useNotetypeDraft(restoredOnMount?.draftState);
  const {
    selectedId,
    selectedTemplateOrd,
    draft,
    activeTemplateDraft,
    editorMode,
    draftPreset,
    cssDraft,
    isPresetDirty: isSimpleDirty,
    isTemplateDirty,
    isCssDirty,
    isFieldsDirty,
    isNameDirty,
    isDirty,
    selectNotetype,
    hydrateDetail,
    selectTemplate,
    editPreset,
    reconcilePartialFieldSave,
    setMode,
    markSaved,
    markNameSaved,
    markAdvancedSaved,
    discard,
  } = draftApi;

  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  const [routeBlocker, setRouteBlocker] = useState<RouteBlockerState | null>(null);

  const [pendingSwitchAction, setPendingSwitchAction] = useState<(() => void) | null>(null);

  const [studioUi, dispatchUi] = useReducer(
    studioUiReducer,
    restoredOnMount?.uiState,
    (arg) => arg ?? createInitialStudioUiState(),
  );
  const [viewport, setViewport] = useState(readViewportInfo);
  const [newDialogOpen, setNewDialogOpen] = useState(false);
  const [changeLayoutOpen, setChangeLayoutOpen] = useState(false);
  const [changeLayoutMode, setChangeLayoutMode] = useState<"change" | "replace">("change");
  const [activeFieldKey, setActiveFieldKey] = useState<string | null>(
    () => restoredOnMount?.activeFieldKey ?? null,
  );
  const [previewCandidateLayout, setPreviewCandidateLayout] = useState<LayoutId | null>(null);
  const [replaceDialogOpen, setReplaceDialogOpen] = useState(false);
  const [mobileAdvPreviewOpen, setMobileAdvPreviewOpen] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [confirmDialogState, setConfirmDialogState] = useState<ConfirmDialogRequest>({
    open: false,
    title: "",
    description: "",
    onConfirm: () => {},
  });

  useEffect(() => {
    const onResize = () => setViewport(readViewportInfo());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const tmplName = activeTemplateDraft?.name ?? "";
  const tmplQfmt = activeTemplateDraft?.qfmt ?? "";
  const tmplAfmt = activeTemplateDraft?.afmt ?? "";
  const ntNameDraft = draft?.name ?? "";

  const queries = useNotetypeQueries({
    tauri,
    selectedId,
    editorMode,
    draftPreset,
    draftFieldEntries: draft?.fieldEntries,
    selectedTemplateOrd,
    tmplQfmt,
    tmplAfmt,
    cssDraft,
    previewNoteIndex: studioUi.sampleIndex,
    previewTemplateOrd: studioUi.cardOrd,
    changeLayoutOpen,
    previewCandidateLayout,
  });

  const { detail: nt, template, layoutCatalog, notetypesList } = queries;

  useEffect(() => {
    if (selectedId === null && notetypesList.length > 0) {
      const requestedId = readUrlNotetypeId(routerSearchId);
      const matched =
        requestedId !== null ? notetypesList.find((n) => n.id === requestedId) : undefined;
      const initialId = matched ? matched.id : notetypesList[0]!.id;
      selectNotetype(initialId);
      writeUrlNotetypeId(initialId);
    }
  }, [notetypesList, routerSearchId, selectedId, selectNotetype]);

  const prevHydratedIdRef = useRef<number | null>(restoredOnMount?.draftState.selectedId ?? null);

  const latestLocaleSnapshotRef = useRef<PersistedLocaleSwitchSnapshot>({
    draftState: draftApi.state,
    uiState: studioUi,
    activeFieldKey,
  });
  latestLocaleSnapshotRef.current = {
    draftState: draftApi.state,
    uiState: studioUi,
    activeFieldKey,
  };

  useEffect(() => {
    if (isDirty) {
      localeRemountSnapshots.set(queryClient, latestLocaleSnapshotRef.current);
    } else {
      localeRemountSnapshots.delete(queryClient);
    }
  }, [activeFieldKey, draftApi.state, isDirty, queryClient, studioUi]);

  useEffect(() => {
    const mountedLocale = mountedLocaleRef.current;
    return () => {
      if (
        getLocale() === mountedLocale ||
        !selectIsDirty(latestLocaleSnapshotRef.current.draftState)
      ) {
        localeRemountSnapshots.delete(queryClient);
      }
    };
  }, [queryClient]);
  useEffect(() => {
    if (!nt) return;
    const switched = prevHydratedIdRef.current !== nt.id;
    prevHydratedIdRef.current = nt.id;
    hydrateDetail(nt, layoutCatalog);
    if (switched) {
      dispatchUi({ type: "resetForNotetype", activeTab: "design" });
      setChangeLayoutOpen(false);
      setActiveFieldKey(null);
      setPreviewCandidateLayout(null);
    }
  }, [nt, layoutCatalog, hydrateDetail]);

  const simplePreviewRef = useRef<HTMLDivElement | null>(null);

  const selectNotetypeWithUrl = useCallback(
    (id: number | null, detail?: typeof nt) => {
      setChangeLayoutOpen(false);
      setActiveFieldKey(null);
      setPreviewCandidateLayout(null);
      selectNotetype(id, detail, layoutCatalog);
      writeUrlNotetypeId(id);
    },
    [layoutCatalog, selectNotetype],
  );

  const mutations = useNotetypeMutations({
    selectedId,
    detail: nt,
    template,
    isTemplateDirty: Boolean(isTemplateDirty),
    isCssDirty,
    tmplName,
    tmplQfmt,
    tmplAfmt,
    draftTemplates: draft?.templates,
    cssDraft,
    onError: setMutationError,
    onClearError: () => setMutationError(null),
    onCreatedNotetype: (created, initialTab = "design") => {
      setNewDialogOpen(false);
      prevHydratedIdRef.current = created.id;
      selectNotetype(created.id, created, layoutCatalog);
      writeUrlNotetypeId(created.id);
      dispatchUi({
        type: "resetForNotetype",
        activeTab: initialTab,
        showDetailOnPhone: true,
        phoneSegment: initialTab === "code" ? "code" : "design",
      });
    },
    onDeletedNotetype: () => {
      prevHydratedIdRef.current = null;
      selectNotetype(null);
      writeUrlNotetypeId(null);
      dispatchUi({ type: "resetForNotetype", activeTab: "design", showDetailOnPhone: false });
    },
    onDuplicatedNotetype: (duplicated) => {
      prevHydratedIdRef.current = duplicated.id;
      selectNotetype(duplicated.id, duplicated, layoutCatalog);
      writeUrlNotetypeId(duplicated.id);
      dispatchUi({ type: "resetForNotetype", activeTab: "design", showDetailOnPhone: true });
    },
    onPresetSaved: (updated) => {
      markSaved(updated, layoutCatalog);
      if (updated?.preset?.mode === "simple") {
        dispatchUi({ type: "setActiveTab", tab: "design" });
        dispatchUi({ type: "setPhoneSegment", segment: "design" });
        dispatchUi({ type: "setCardOrd", ord: 0 });
        selectTemplate(0);
      }
      setNewDialogOpen(false);
    },
    onRenamedNotetype: (name) => markNameSaved(name),
    onModeSwitchedToAdvanced: (updated) => {
      markSaved(updated, layoutCatalog);
      dispatchUi({ type: "setActiveTab", tab: "code" });
    },
    onAdvancedSaved: () => markAdvancedSaved(),
    onTemplateRemoved: () => {
      dispatchUi({ type: "setCardOrd", ord: 0 });
      selectTemplate(0);
    },
    onPartialFieldSaveFailure: (refreshedDetail, plannedOps, completedCount) => {
      reconcilePartialFieldSave(refreshedDetail, plannedOps, completedCount, layoutCatalog);
    },
  });

  const confirmSwitch = (action: () => void, includeAllDraft = false) => {
    if (includeAllDraft && isDirty) {
      setPendingSwitchAction(() => action);
      return;
    }
    if (!includeAllDraft && isTemplateDirty) {
      setConfirmDialogState({
        open: true,
        title: t("notetypes.title"),
        description: t("notetypes.unsavedChanges"),
        onConfirm: () => {
          setConfirmDialogState((s) => ({ ...s, open: false }));
          action();
        },
      });
      return;
    }
    action();
  };

  const commitSimplePresetWithConfirm = async (
    presetToSave: NotetypePreset,
    afterSave?: () => void,
  ): Promise<boolean> => {
    if (!nt) return false;
    const targetCount = getPresetTemplateCount(presetToSave);
    if (targetCount < nt.templates.length) {
      const removedTmpl = nt.templates[nt.templates.length - 1]!;
      const cardCount = await ipc.checkTemplateRemove(nt.id, Number(removedTmpl.ord));
      setConfirmDialogState({
        open: true,
        title: t("notetypes.template.delete"),
        variant: "destructive",
        confirmLabel: t("common.delete"),
        description:
          cardCount > 0
            ? tn("notetypes.deleteTemplateConfirmCards", cardCount, { name: removedTmpl.name })
            : t("notetypes.removeTemplateConfirm", { name: removedTmpl.name }),
        onConfirm: async () => {
          setConfirmDialogState((s) => ({ ...s, open: false }));
          try {
            await mutations.savePreset.mutateAsync({
              id: nt.id,
              preset: presetToSave,
              confirmRemove: true,
            });
            afterSave?.();
          } catch {
            // Handled via mutation error reporting
          }
        },
      });
      return false;
    }
    await mutations.savePreset.mutateAsync({
      id: nt.id,
      preset: presetToSave,
      confirmRemove: false,
    });
    afterSave?.();
    return true;
  };

  const handleRequestModeChange = (
    targetMode: EditorMode,
    targetPhoneSegment?: "code" | "design",
    seedOverride?: { templates?: NotetypeDetail["templates"]; css?: string },
  ) => {
    if (!nt) return;
    if (targetMode === editorMode) {
      dispatchUi({ type: "setActiveTab", tab: targetMode === "simple" ? "design" : "code" });
      if (targetPhoneSegment) {
        dispatchUi({ type: "setPhoneSegment", segment: targetPhoneSegment });
      }
      return;
    }
    if (targetMode === "simple" && nt.is_image_occlusion) return;

    if (targetMode === "advanced") {
      const basePreset =
        nt.preset ??
        draftPreset ??
        createPresetForLayout(Number(nt.kind) === 1 ? "cloze" : "basic", layoutCatalog, nt.fields);
      const compiled = compilePresetClient(
        draftPreset ?? basePreset,
        draft?.fields ?? nt.fields,
        layoutCatalog,
      );
      const seed = {
        templates:
          seedOverride?.templates ??
          compiled.templates.map((tmpl, idx) => ({
            ord: BigInt(idx),
            name: tmpl.name,
            qfmt: tmpl.qfmt,
            afmt: tmpl.afmt,
          })),
        css:
          seedOverride?.css ?? (queries.simplePreviewCss ? queries.simplePreviewCss : compiled.css),
      };
      setConfirmDialogState({
        open: true,
        title: t("notetypes.studio.editCodeTitle"),
        description: t("notetypes.studio.editCodeDesc"),
        variant: "default",
        confirmLabel: t("notetypes.studio.editCodeConfirm"),
        onConfirm: () => {
          setConfirmDialogState((s) => ({ ...s, open: false }));
          const advPreset: NotetypePreset = { ...clonePreset(basePreset), mode: "advanced" };
          setMode("advanced", advPreset, seed);
          dispatchUi({ type: "setActiveTab", tab: "code" });
          if (targetPhoneSegment) {
            dispatchUi({ type: "setPhoneSegment", segment: targetPhoneSegment });
          }
        },
      });
      return;
    }

    const effectiveTemplates = nt.templates.map((tmpl) =>
      Number(tmpl.ord) === selectedTemplateOrd && template
        ? { ...tmpl, name: tmplName, qfmt: tmplQfmt, afmt: tmplAfmt }
        : tmpl,
    );
    if (canReturnToSimple(nt, effectiveTemplates, cssDraft)) {
      const restored =
        nt.preset ??
        detectStockPresetClient(Number(nt.kind), nt.fields, effectiveTemplates, cssDraft);
      setMode("simple", restored ?? undefined);
      dispatchUi({ type: "setActiveTab", tab: "design" });
      dispatchUi({ type: "setPhoneSegment", segment: "design" });
      return;
    }
    setReplaceDialogOpen(true);
  };

  const handleStudioTabChange = (tab: StudioTab) => {
    dispatchUi({ type: "setActiveTab", tab });
  };

  const createFieldAndMap = async (slotId: string, fieldName: string, kind: FieldKind) => {
    if (!nt || !draftPreset) return;
    await mutations.addField.mutateAsync({ name: fieldName, kind });
    editPreset((prev) => ({ ...prev, slots: { ...prev.slots, [slotId]: fieldName } }));
  };

  const requestPaneConfirm = ({
    title,
    description,
    variant = "default",
    confirmLabel,
    onConfirm,
  }: {
    title: string;
    description: string;
    variant?: "destructive" | "default";
    confirmLabel?: string;
    onConfirm: () => void;
  }) =>
    setConfirmDialogState({
      open: true,
      title,
      description,
      variant,
      confirmLabel,
      onConfirm: () => {
        onConfirm();
        setConfirmDialogState((s) => ({ ...s, open: false }));
      },
    });

  const requestRemoveTemplate = async (cardIndex: number) => {
    if (!nt) return;
    const tmpl = (draft?.templates ?? nt.templates)[cardIndex];
    if (!tmpl) return;
    const ord = Number(tmpl.ord);
    const cardsDeleted = await ipc.checkTemplateRemove(nt.id, ord);
    requestPaneConfirm({
      title: t("notetypes.template.delete"),
      description: tn("notetypes.deleteTemplateConfirmCards", cardsDeleted, {
        name: tmpl.name,
        count: cardsDeleted,
      }),
      variant: "destructive",
      confirmLabel: t("common.delete"),
      onConfirm: () => mutations.removeTemplate.mutate(ord),
    });
  };

  const handleSaveBar = async (afterSave?: () => void): Promise<boolean> => {
    if (!nt || !draft) return false;
    try {
      let currentDetail = nt;
      if (isNameDirty) {
        const clean = ntNameDraft.trim();
        if (!clean) {
          mutations.reportError(t("notetypes.fieldName.empty"));
          return false;
        }
        await mutations.renameNotetype.mutateAsync({ id: nt.id, name: clean });
        currentDetail = { ...currentDetail, name: clean };
      }

      if (isFieldsDirty) {
        const afterFields = await mutations.saveFieldBatch.mutateAsync({
          id: currentDetail.id,
          savedDetail: currentDetail,
          draftFields: draft.fieldEntries,
          draftSortKey: draft.sortFieldKey,
        });
        const serverCaughtUp =
          afterFields !== null &&
          afterFields.fields.length === draft.fieldEntries.length &&
          afterFields.fields.every((f, idx) => f.name === draft.fieldEntries[idx]?.name);
        currentDetail = serverCaughtUp
          ? afterFields
          : {
              ...currentDetail,
              sort_field: BigInt(
                Math.max(
                  0,
                  draft.fieldEntries.findIndex((e) => e.key === draft.sortFieldKey),
                ),
              ),
              fields: draft.fields,
              templates: draft.templates,
              css: draft.css,
              preset: draft.preset,
            };
      }

      const needsSimpleSave =
        editorMode === "simple" &&
        draftPreset &&
        (isFieldsDirty
          ? !arePresetsEqual(draftPreset, currentDetail.preset) ||
            (currentDetail.preset?.mode ?? "advanced") !== "simple"
          : isSimpleDirty);

      if (needsSimpleSave && draftPreset) {
        return await commitSimplePresetWithConfirm({ ...draftPreset, mode: "simple" }, afterSave);
      }

      const needsModeToAdvanced =
        editorMode === "advanced" &&
        Boolean(draftPreset) &&
        (currentDetail.preset?.mode ?? "advanced") !== "advanced";

      if (needsModeToAdvanced && draftPreset && typeof ipc.saveNotetypePreset === "function") {
        const advPreset: NotetypePreset = { ...clonePreset(draftPreset), mode: "advanced" };
        const updated = await ipc.saveNotetypePreset(nt.id, advPreset, false);
        if (updated) currentDetail = updated;
      }

      const needsAdvancedSave =
        editorMode === "advanced" &&
        (draft.css !== currentDetail.css ||
          draft.templates.some((d) => {
            const s = currentDetail.templates.find((t) => Number(t.ord) === Number(d.ord));
            return !s || s.name !== d.name || s.qfmt !== d.qfmt || s.afmt !== d.afmt;
          }) ||
          isTemplateDirty ||
          isCssDirty);

      if (needsAdvancedSave) {
        await mutations.saveAdvanced.mutateAsync();
        if (isFieldsDirty || needsModeToAdvanced) {
          markSaved(
            {
              ...currentDetail,
              templates: draft.templates,
              css: draft.css,
            },
            layoutCatalog,
          );
        }
      } else if (needsModeToAdvanced) {
        markSaved(currentDetail, layoutCatalog);
        toast.success(t("browse.saved"));
      } else if (isFieldsDirty) {
        markSaved(currentDetail, layoutCatalog);
        toast.success(t("browse.saved"));
      } else if (isNameDirty) {
        toast.success(t("browse.saved"));
      }

      afterSave?.();
      return true;
    } catch {
      return false;
    }
  };

  const unsavedDialogOpen = pendingSwitchAction !== null || routeBlocker?.status === "blocked";

  const proceedBlockedNavigation = () => {
    isDirtyRef.current = false;
    const action = pendingSwitchAction;
    setPendingSwitchAction(null);
    if (action) {
      action();
    } else if (routeBlocker?.status === "blocked") {
      routeBlocker.proceed?.();
    }
  };

  const handleUnsavedCancel = () => {
    setPendingSwitchAction(null);
    if (routeBlocker?.status === "blocked") {
      routeBlocker.reset?.();
    }
  };

  const handleUnsavedDiscard = () => {
    discard(layoutCatalog);
    proceedBlockedNavigation();
  };

  const handleUnsavedSave = async () => {
    await handleSaveBar(() => proceedBlockedNavigation());
  };

  const handlePreviewCandidate = useCallback((layout: LayoutId | null) => {
    setPreviewCandidateLayout(layout);
  }, []);

  const openChangeLayoutForReplace = useCallback(() => {
    setReplaceDialogOpen(false);
    setChangeLayoutMode("replace");
    setChangeLayoutOpen(true);
  }, []);

  const closeChangeLayout = useCallback(() => {
    setChangeLayoutOpen(false);
    setChangeLayoutMode("change");
    setPreviewCandidateLayout(null);
  }, []);

  const applyLayoutChange = (nextLayout: LayoutId) => {
    if (!nt) return;
    if (changeLayoutMode === "replace") {
      const nextPreset = createPresetForLayout(
        nextLayout,
        layoutCatalog,
        draft?.fields ?? nt.fields,
      );
      nextPreset.mode = "simple";
      setChangeLayoutMode("change");
      setPreviewCandidateLayout(null);
      void commitSimplePresetWithConfirm(nextPreset);
      return;
    }
    if (!draftPreset) return;
    const entry = layoutCatalog.find((c) => c.layout === nextLayout);
    if (!entry) return;
    const nextPreset = clonePreset(draftPreset);
    nextPreset.layout = nextLayout;
    nextPreset.slots = mapSlotsForLayout(entry, draftPreset.slots, draft?.fields ?? nt.fields);
    editPreset(nextPreset);
    setPreviewCandidateLayout(null);
  };

  const studioItems = buildStudioShellItems(notetypesList, nt, draft);
  const activeSummary = nt ? notetypesList.find((s) => s.id === nt.id) : undefined;
  const activeStudioItem = nt
    ? (studioItems.find((i) => i.id === String(nt.id)) ??
      buildFallbackStudioItem(nt, activeSummary, draft))
    : null;
  const listCollapsed =
    studioUi.listPinned === null ? viewport.defaultCollapsed : !studioUi.listPinned;

  const activeFieldIndex =
    activeFieldKey && activeStudioItem
      ? activeStudioItem.fields.findIndex((f) => f.key === activeFieldKey)
      : -1;
  const activeFieldDetail =
    activeFieldIndex >= 0 && activeStudioItem
      ? (activeStudioItem.fields[activeFieldIndex] ?? null)
      : null;
  const otherActiveFieldNames =
    activeFieldDetail && activeStudioItem
      ? activeStudioItem.fields.filter((_, idx) => idx !== activeFieldIndex).map((f) => f.name)
      : [];

  const openFieldDetailByIndex = useCallback(
    (index: number) => {
      const targetKey = draft?.fieldEntries[index]?.key ?? null;
      if (!targetKey) return;
      setChangeLayoutOpen(false);
      setActiveFieldKey(targetKey);
    },
    [draft],
  );

  const updateActiveField = useCallback(
    (patch: Partial<StudioFieldDraft>) => {
      if (!activeFieldKey) return;
      if (patch.name !== undefined) {
        draftApi.renameFieldDraft(activeFieldKey, patch.name);
      }
      const optionPatch: Partial<FieldOptions> = {};
      let hasOptionPatch = false;
      if (patch.kind !== undefined) {
        optionPatch.kind = patch.kind;
        hasOptionPatch = true;
      }
      if (patch.direction !== undefined) {
        optionPatch.direction = patch.direction;
        hasOptionPatch = true;
      }
      if (patch.addHint !== undefined) {
        optionPatch.description = patch.addHint;
        hasOptionPatch = true;
      }
      if (patch.editorFont !== undefined) {
        optionPatch.font =
          patch.editorFont === "mono" ? "mono" : patch.editorFont === "serif" ? "serif" : "";
        hasOptionPatch = true;
      }
      if (patch.size !== undefined) {
        optionPatch.size = patch.size;
        hasOptionPatch = true;
      }
      if (hasOptionPatch) {
        draftApi.updateFieldOptionsDraft(activeFieldKey, optionPatch);
      }
      if (patch.isSort) {
        draftApi.setSortFieldDraft(activeFieldKey);
      }
    },
    [activeFieldKey, draftApi],
  );

  const requestDeleteActiveField = useCallback(async () => {
    if (!nt || !draft || !activeFieldKey || draft.fieldEntries.length <= 1) return;
    const entry = draft.fieldEntries.find((e) => e.key === activeFieldKey);
    if (!entry) return;

    const warning =
      entry.savedOrd !== null
        ? await ipc.checkFieldRemove(nt.id, entry.savedOrd)
        : { notes_with_content: 0, using_templates: [] };

    const parts: string[] = [];
    if (warning.notes_with_content > 0) {
      parts.push(
        tn("notetypes.studio.fieldDeleteNotes", warning.notes_with_content, { name: entry.name }),
      );
    }
    if (warning.using_templates.length > 0) {
      parts.push(
        t("notetypes.fieldUsedInTemplates", { templates: warning.using_templates.join(", ") }),
      );
    }
    const description =
      parts.length > 0
        ? parts.join(" ")
        : t("notetypes.fieldDeleteUnusedConfirm", { name: entry.name });

    const keyToRemove = entry.key;
    setConfirmDialogState({
      open: true,
      title: t("notetypes.field.deleteNamed", { name: entry.name }),
      description,
      variant: "destructive",
      confirmLabel: t("common.delete"),
      onConfirm: () => {
        draftApi.removeFieldDraft(keyToRemove);
        setActiveFieldKey(null);
        setConfirmDialogState((s) => ({ ...s, open: false }));
      },
    });
  }, [activeFieldKey, draft, draftApi, nt]);

  return {
    tauri,
    previewNight: resolvePreviewNight(studioUi.previewTheme, night),
    appNight: night,
    viewport,
    listCollapsed,
    studioUi,
    dispatchUi,
    studioItems,
    activeStudioItem,
    draftApi,
    queries,
    mutations,
    tmplName,
    tmplQfmt,
    tmplAfmt,
    ntNameDraft,
    newDialogOpen,
    setNewDialogOpen,
    changeLayoutOpen,
    setChangeLayoutOpen,
    changeLayoutMode,
    setChangeLayoutMode,
    openChangeLayoutForReplace,
    closeChangeLayout,
    activeFieldKey,
    setActiveFieldKey,
    activeFieldDetail,
    otherActiveFieldNames,
    openFieldDetailByIndex,
    updateActiveField,
    requestDeleteActiveField,
    previewCandidateLayout,
    handlePreviewCandidate,
    applyLayoutChange,
    replaceDialogOpen,
    setReplaceDialogOpen,
    mobileAdvPreviewOpen,
    setMobileAdvPreviewOpen,
    mutationError,
    setMutationError,
    confirmDialogState,
    setConfirmDialogState,
    simplePreviewRef,
    selectNotetypeWithUrl,
    confirmSwitch,
    commitSimplePresetWithConfirm,
    handleRequestModeChange,
    handleStudioTabChange,
    createFieldAndMap,
    handleSaveBar,
    unsavedDialogOpen,
    handleUnsavedCancel,
    handleUnsavedDiscard,
    handleUnsavedSave,
    requestPaneConfirm,
    requestRemoveTemplate,
    hasRouter: Boolean(router),
    isDirtyRef,
    setRouteBlocker,
  };
}
