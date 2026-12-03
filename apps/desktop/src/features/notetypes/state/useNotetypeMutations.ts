import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  FieldKind,
  FieldOptions,
  NotetypeDetail,
  NotetypePreset,
  TemplateSummary,
} from "@bibalak/ipc-types";
import { t } from "@/lib/i18n";
import {
  executeNewNotetypePlan,
  type NewNotetypeExecutionResult,
  type NewNotetypePlan,
} from "./newNotetypePlan";
import { ipc } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { toast } from "@/stores/toast";

import type { DraftFieldRecord, FieldSaveOp } from "./fieldOps";
import { planFieldSaveOps } from "./fieldOps";

export interface UseNotetypeMutationsParams {
  selectedId: number | null;
  detail: NotetypeDetail | null;
  template: TemplateSummary | undefined;
  isTemplateDirty: boolean;
  isCssDirty: boolean;
  tmplName: string;
  tmplQfmt: string;
  tmplAfmt: string;
  draftTemplates?: TemplateSummary[];
  cssDraft: string;
  onError: (message: string) => void;
  onClearError: () => void;
  onCreatedNotetype: (created: NotetypeDetail, initialTab?: "design" | "code") => void;
  onDeletedNotetype: () => void;
  onDuplicatedNotetype: (duplicated: NotetypeDetail) => void;
  onPresetSaved: (updated: NotetypeDetail | undefined) => void;
  onRenamedNotetype?: (name: string) => void;
  onModeSwitchedToAdvanced: (updated: NotetypeDetail | undefined) => void;
  onAdvancedSaved: () => void;
  onTemplateRemoved: () => void;
  onPartialFieldSaveFailure?: (
    refreshedDetail: NotetypeDetail,
    plannedOps: FieldSaveOp[],
    completedCount: number,
  ) => void;
}

/**
 * Centralises every note-type IPC mutation with its exact query invalidations
 * (`notetypes`, `notetype(id)`, and `notesAll` on sort-field change) and toasts.
 */
export function useNotetypeMutations({
  selectedId,
  detail: nt,
  template,
  isTemplateDirty,
  isCssDirty,
  tmplName,
  tmplQfmt,
  tmplAfmt,
  draftTemplates,
  cssDraft,
  onError,
  onClearError,
  onCreatedNotetype,
  onDeletedNotetype,
  onDuplicatedNotetype,
  onPresetSaved,
  onRenamedNotetype,
  onModeSwitchedToAdvanced,
  onAdvancedSaved,
  onTemplateRemoved,
  onPartialFieldSaveFailure,
}: UseNotetypeMutationsParams) {
  const queryClient = useQueryClient();

  function invalidate() {
    onClearError();
    void queryClient.invalidateQueries({ queryKey: queryKeys.notetypes });
    if (selectedId !== null) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.notetype(selectedId),
      });
    }
  }

  const reportError = (message: string) => {
    onError(message);
    toast.error(message);
  };

  const handleMutationError = (err: unknown) => {
    reportError(err instanceof Error ? err.message : String(err));
  };

  const createNotetypeFromPlan = useMutation({
    mutationFn: (plan: NewNotetypePlan): Promise<NewNotetypeExecutionResult> =>
      executeNewNotetypePlan(plan, {
        createNotetype: (name, kind) => ipc.createNotetype(name, kind),
        listStockNotetypes: () => ipc.listStockNotetypes(),
        addStockNotetype: (index) => ipc.addStockNotetype(index),
        duplicateNotetype: (notetypeId, copyNameBase) =>
          ipc.duplicateNotetype(notetypeId, copyNameBase),
        renameNotetype: (notetypeId, name) => ipc.renameNotetype(notetypeId, name),
        renameField: (notetypeId, ord, name) => ipc.renameField(notetypeId, ord, name),
        addField: (notetypeId, name) => ipc.addField(notetypeId, name),
        removeField: (notetypeId, ord) => ipc.removeField(notetypeId, ord),
        reorderFields: (notetypeId, order) => ipc.reorderFields(notetypeId, order),
        saveFieldOptions: (notetypeId, ord, options) =>
          ipc.saveFieldOptions(notetypeId, ord, options),
        saveNotetypePreset: (notetypeId, preset, confirmRemove) =>
          ipc.saveNotetypePreset(notetypeId, preset, confirmRemove),
        deleteNotetype: (notetypeId) => ipc.deleteNotetype(notetypeId),
        getNotetype: (notetypeId) => ipc.getNotetype(notetypeId),
      }),
    onSuccess: ({ detail, initialTab }) => {
      onCreatedNotetype(detail, initialTab);
      invalidate();
    },
    onError: handleMutationError,
  });

  const deleteNotetype = useMutation({
    mutationFn: (id: number) => ipc.deleteNotetype(id),
    onSuccess: () => {
      onDeletedNotetype();
      invalidate();
    },
    onError: handleMutationError,
  });

  const duplicateNotetype = useMutation({
    mutationFn: ({ id, copyNameBase }: { id: number; copyNameBase: string }) =>
      ipc.duplicateNotetype(id, copyNameBase),
    onSuccess: (duplicated) => {
      invalidate();
      onDuplicatedNotetype(duplicated);
    },
    onError: handleMutationError,
  });

  const renameNotetype = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => ipc.renameNotetype(id, name),
    onSuccess: (_res, vars) => {
      onRenamedNotetype?.(vars.name);
      invalidate();
    },
    onError: handleMutationError,
  });

  const savePreset = useMutation({
    mutationFn: ({
      id,
      preset,
      confirmRemove,
    }: {
      id: number;
      preset: NotetypePreset;
      confirmRemove: boolean;
    }) => ipc.saveNotetypePreset(id, preset, confirmRemove),
    onSuccess: (updated) => {
      onPresetSaved(updated);
      invalidate();
      toast.success(t("browse.saved"));
    },
    onError: handleMutationError,
  });

  const switchModeMutation = useMutation({
    mutationFn: ({ id, preset }: { id: number; preset: NotetypePreset }) =>
      ipc.saveNotetypePreset(id, preset, false),
    onSuccess: (updated) => {
      onModeSwitchedToAdvanced(updated);
      invalidate();
    },
    onError: handleMutationError,
  });

  const saveAdvanced = useMutation({
    mutationFn: async () => {
      if (!nt) return;
      if (draftTemplates && draftTemplates.length > 0) {
        const dirtyTemplates = draftTemplates.filter((d) => {
          const s = nt.templates.find((orig) => Number(orig.ord) === Number(d.ord));
          return !s || s.name !== d.name || s.qfmt !== d.qfmt || s.afmt !== d.afmt;
        });
        for (const dt of dirtyTemplates) {
          await ipc.saveTemplate(nt.id, Number(dt.ord), dt.name, dt.qfmt, dt.afmt);
        }
      } else if (isTemplateDirty && template) {
        await ipc.saveTemplate(nt.id, Number(template.ord), tmplName, tmplQfmt, tmplAfmt);
      }
      if (isCssDirty) {
        await ipc.saveNotetypeCss(nt.id, cssDraft);
      }
    },
    onSuccess: () => {
      onAdvancedSaved();
      invalidate();
      toast.success(t("browse.saved"));
    },
    onError: handleMutationError,
  });

  const addField = useMutation({
    mutationFn: async ({ name, kind }: { name: string; kind: FieldKind }) => {
      const targetId = selectedId!;
      await ipc.addField(targetId, name);
      if (kind !== "text") {
        const nextOrd =
          nt && nt.fields.length > 0 ? Math.max(...nt.fields.map((f) => Number(f.ord))) + 1 : 0;
        await ipc.saveFieldOptions(targetId, nextOrd, {
          direction: "auto",
          font: "",
          size: 0,
          description: "",
          kind,
        });
      }
    },
    onSuccess: invalidate,
    onError: handleMutationError,
  });

  const removeField = useMutation({
    mutationFn: (ord: number) => ipc.removeField(selectedId!, ord),
    onSuccess: invalidate,
    onError: handleMutationError,
  });

  const renameField = useMutation({
    mutationFn: ({ ord, name }: { ord: number; name: string }) =>
      ipc.renameField(selectedId!, ord, name),
    onSuccess: invalidate,
    onError: handleMutationError,
  });

  const reorderFields = useMutation({
    mutationFn: (newOrder: number[]) => ipc.reorderFields(selectedId!, newOrder),
    onSuccess: invalidate,
    onError: handleMutationError,
  });

  const saveFieldOptions = useMutation({
    mutationFn: ({ ord, options }: { ord: number; options: FieldOptions }) =>
      ipc.saveFieldOptions(selectedId!, ord, options),
    onSuccess: invalidate,
    onError: handleMutationError,
  });

  const setSortField = useMutation({
    mutationFn: (ord: number) => ipc.setSortField(selectedId!, ord),
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll });
    },
    onError: handleMutationError,
  });

  const addTemplate = useMutation({
    mutationFn: () => {
      const f1 = nt?.fields[0]?.name ?? "Front";
      const f2 = nt?.fields[1]?.name ?? f1;
      return ipc.addTemplate(
        selectedId!,
        `Card ${(nt?.templates.length ?? 0) + 1}`,
        `{{${f1}}}`,
        `{{FrontSide}}\n\n<hr id=answer>\n\n{{${f2}}}`,
      );
    },
    onSuccess: invalidate,
    onError: handleMutationError,
  });

  const removeTemplate = useMutation({
    mutationFn: (ord: number) => ipc.removeTemplate(selectedId!, ord),
    onSuccess: () => {
      onTemplateRemoved();
      invalidate();
    },
    onError: handleMutationError,
  });

  const saveFieldBatch = useMutation({
    mutationFn: async (params: {
      id: number;
      savedDetail: NotetypeDetail;
      draftFields: DraftFieldRecord[];
      draftSortKey: string;
    }): Promise<NotetypeDetail | null> => {
      const { id, savedDetail, draftFields, draftSortKey } = params;
      const ops = planFieldSaveOps({
        savedFields: savedDetail.fields,
        savedSortOrd: Number(savedDetail.sort_field),
        draftFields,
        draftSortKey,
      });
      if (ops.length === 0) return null;

      let completedCount = 0;
      try {
        for (const op of ops) {
          switch (op.type) {
            case "remove":
              await ipc.removeField(id, op.ord);
              break;
            case "rename":
              await ipc.renameField(id, op.ord, op.name);
              break;
            case "add":
              await ipc.addField(id, op.name);
              break;
            case "reorder":
              await ipc.reorderFields(id, op.newOrder);
              break;
            case "saveOptions":
              await ipc.saveFieldOptions(id, op.ord, op.options);
              break;
            case "setSortField":
              await ipc.setSortField(id, op.ord);
              break;
          }
          completedCount += 1;
        }
      } catch (err) {
        reportError(err instanceof Error ? err.message : String(err));
        try {
          const refreshed = await ipc.getNotetype(id);
          if (refreshed) {
            onPartialFieldSaveFailure?.(refreshed, ops, completedCount);
          }
        } catch {
          // Leave existing draft untouched if refresh fails
        }
        void queryClient.invalidateQueries({ queryKey: queryKeys.notetypes });
        void queryClient.invalidateQueries({ queryKey: queryKeys.notetype(id) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll });
        throw err;
      }

      onClearError();
      const updated = await ipc.getNotetype(id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.notetypes });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notetype(id) });
      if (
        ops.some((o) => o.type === "setSortField" || o.type === "remove" || o.type === "reorder")
      ) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll });
      }
      return updated;
    },
  });

  return {
    reportError,
    createNotetypeFromPlan,
    deleteNotetype,
    duplicateNotetype,
    renameNotetype,
    savePreset,
    switchModeMutation,
    saveAdvanced,
    addField,
    removeField,
    renameField,
    reorderFields,
    saveFieldOptions,
    setSortField,
    addTemplate,
    removeTemplate,
    saveFieldBatch,
  };
}
