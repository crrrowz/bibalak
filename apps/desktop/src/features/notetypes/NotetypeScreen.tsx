import { lazy, Suspense, useEffect, type MutableRefObject } from "react";
import { useBlocker } from "@tanstack/react-router";
import { AlertCircle, AlertTriangle, BookType, Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { NotetypeReplaceDialog } from "@/features/notetypes/NotetypeReplaceDialog";
import { compilePresetClient, hasAllRequiredSlots } from "@/features/notetypes/simplePresetHelpers";
import {
  type RouteBlockerState,
  useNotetypeController,
} from "@/features/notetypes/state/useNotetypeController";
import { ChangeLayoutSheet } from "@/features/notetypes/studio/ChangeLayoutSheet";
import { FieldDetailSheet } from "@/features/notetypes/studio/FieldDetailSheet";
import { LazyStudioNewNotetypeDialog } from "@/features/notetypes/studio/LazyStudioNewNotetypeDialog";
import { StudioCardStage } from "@/features/notetypes/studio/StudioCardStage";
import { StudioDesignTab } from "@/features/notetypes/studio/StudioDesignTab";
import { StudioFieldsSection } from "@/features/notetypes/studio/StudioFieldsSection";
import { StudioShell } from "@/features/notetypes/studio/StudioShell";
import { mapLintHintsToProblems } from "@/features/notetypes/studio/lintMapping";
import { t, useLocale } from "@/lib/i18n";

const LazyStudioCodeTab = lazy(() => import("@/features/notetypes/studio/StudioCodeTab"));

function NotetypeRouteBlocker({
  isDirtyRef,
  onBlockerChange,
}: {
  isDirtyRef: MutableRefObject<boolean>;
  onBlockerChange: (blocker: RouteBlockerState | null) => void;
}) {
  const blocker = useBlocker({
    shouldBlockFn: () => isDirtyRef.current,
    enableBeforeUnload: false,
    withResolver: true,
  });

  useEffect(() => {
    onBlockerChange({
      status: blocker.status,
      proceed: blocker.proceed,
      reset: blocker.reset,
    });
    return () => onBlockerChange(null);
  }, [blocker.proceed, blocker.reset, blocker.status, onBlockerChange]);

  return null;
}

/**
 * Note Types Card Studio screen (`NTR2`): composes `StudioShell` over
 * `useNotetypeController` (`notetypeDraft` + `studioUi` + real IPC queries/mutations).
 */
export function NotetypeScreen() {
  useLocale((s) => s.locale);
  const c = useNotetypeController();
  const { draftApi, queries, mutations, studioUi, dispatchUi } = c;
  const { detail: nt, layoutCatalog } = queries;
  const { selectedTemplateOrd, editorMode, draftPreset, cssDraft, isDirty, draft } = draftApi;

  if (!c.tauri) {
    return (
      <EmptyState
        icon={BookType}
        title={t("decks.noTauri.title")}
        description={t("notetypes.noTauri.description")}
      />
    );
  }

  const missingSimpleSlots =
    editorMode === "simple" && draftPreset && nt
      ? !hasAllRequiredSlots(draftPreset, layoutCatalog, draft?.fields ?? nt.fields)
      : false;

  const dialogs = (
    <>
      {c.hasRouter && (
        <NotetypeRouteBlocker isDirtyRef={c.isDirtyRef} onBlockerChange={c.setRouteBlocker} />
      )}
      <ConfirmDialog
        open={c.confirmDialogState.open}
        title={c.confirmDialogState.title}
        description={c.confirmDialogState.description}
        variant={c.confirmDialogState.variant}
        confirmLabel={c.confirmDialogState.confirmLabel}
        onConfirm={c.confirmDialogState.onConfirm}
        onCancel={() => c.setConfirmDialogState((s) => ({ ...s, open: false }))}
      />

      <Dialog
        open={c.unsavedDialogOpen}
        onClose={c.handleUnsavedCancel}
        role="alertdialog"
        ariaLabel={t("notetypes.studio.unsavedPromptTitle")}
        className="max-w-sm p-6"
      >
        <div data-testid="unsaved-changes-dialog">
          <div className="mb-4 flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
              <AlertTriangle className="size-5 text-primary" aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold">{t("notetypes.studio.unsavedPromptTitle")}</h2>
          </div>
          <p className="mb-6 text-sm text-muted-foreground">
            {t("notetypes.studio.unsavedPromptDesc", { name: nt?.name ?? "" })}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 min-w-11 lg:min-h-9 lg:min-w-0"
              onClick={c.handleUnsavedCancel}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 min-w-11 text-destructive hover:text-destructive lg:min-h-9 lg:min-w-0"
              onClick={c.handleUnsavedDiscard}
            >
              {t("notetypes.studio.discard")}
            </Button>
            <Button
              type="button"
              className="min-h-11 min-w-11 lg:min-h-9 lg:min-w-0"
              disabled={
                missingSimpleSlots ||
                mutations.savePreset.isPending ||
                mutations.saveAdvanced.isPending ||
                mutations.renameNotetype.isPending
              }
              onClick={() => void c.handleUnsavedSave()}
            >
              {t("notetypes.studio.save")}
            </Button>
          </div>
        </div>
      </Dialog>

      <NotetypeReplaceDialog
        open={c.replaceDialogOpen}
        hasNoteType={Boolean(nt)}
        onClose={() => c.setReplaceDialogOpen(false)}
        onDuplicateFirst={() => {
          c.setReplaceDialogOpen(false);
          if (nt) {
            mutations.duplicateNotetype.mutate({
              id: nt.id,
              copyNameBase: t("notetypes.copyName", { name: nt.name }),
            });
          }
        }}
        onChooseLayout={() => c.openChangeLayoutForReplace()}
      />

      {c.newDialogOpen && (
        <Suspense fallback={null}>
          <LazyStudioNewNotetypeDialog
            open
            layouts={layoutCatalog}
            notetypesList={queries.notetypesList}
            activeNotetypeId={nt?.id ?? null}
            activeNotetypeDetail={nt}
            night={c.previewNight}
            isSubmitting={mutations.createNotetypeFromPlan.isPending}
            submitError={c.mutationError}
            onClearError={() => c.setMutationError(null)}
            onClose={() => c.setNewDialogOpen(false)}
            onCreate={(plan) => mutations.createNotetypeFromPlan.mutate(plan)}
          />
        </Suspense>
      )}
    </>
  );

  if (queries.isLoadingList || (queries.notetypesList.length > 0 && (!nt || !c.activeStudioItem))) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-background">
        {dialogs}
        <div
          data-testid="studio-loading-shell"
          className="flex h-full min-h-0 flex-1 flex-col bg-background lg:flex-row lg:overflow-hidden"
        >
          <aside className="hidden min-h-0 w-[19rem] shrink-0 flex-col border-e border-border bg-card min-[1440px]:flex" />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="h-[61px] shrink-0 border-b border-border bg-card/70 px-4 py-3" />
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-clip">
              <div className="flex min-h-[20rem] flex-1 items-center justify-center bg-background p-4 sm:p-5 lg:min-h-0 lg:min-w-0 xl:min-w-[480px]">
                <p role="status" className="text-sm text-muted-foreground">
                  {t("common.loading")}
                </p>
              </div>
              <aside
                data-testid="studio-loading-inspector"
                className="flex w-full shrink-0 flex-col border-t border-border bg-card/50 lg:min-h-0 lg:w-[18rem] lg:overflow-clip lg:border-s lg:border-t-0 min-[1360px]:w-[20rem] min-[1440px]:w-[23rem]"
              >
                <div className="space-y-3 p-3">
                  <div className="h-[46px] rounded-[14px] border border-border bg-card" />
                  <div className="h-[46px] rounded-[14px] border border-border bg-card" />
                  <div className="h-56 rounded-[14px] border border-border bg-card" />
                </div>
              </aside>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!nt || !c.activeStudioItem) {
    return (
      <div className="flex h-full flex-col">
        {dialogs}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
          <p>{t("notetypes.select")}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => c.setNewDialogOpen(true)}
            className="min-h-11 gap-1.5 sm:min-h-9"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>{t("notetypes.studio.newButton")}</span>
          </Button>
        </div>
      </div>
    );
  }

  const useDesignPreview = editorMode === "simple" && Boolean(draftPreset);
  const stageQuestionHtml = useDesignPreview
    ? queries.simplePreviewQuestion
    : queries.previewQuestion;
  const stageAnswerHtml = useDesignPreview ? queries.simplePreviewAnswer : queries.previewAnswer;
  const stageCss = useDesignPreview ? queries.simplePreviewCss : cssDraft;
  const stageTemplateCount = useDesignPreview
    ? queries.simpleTemplateCount
    : Math.max(1, nt.templates.length);
  const stageNoteLabel = queries.activeSampleNoteLabel;

  const isCodeWorkspaceVisible =
    c.viewport.mode === "phone" ? studioUi.phoneSegment === "code" : studioUi.activeTab === "code";

  const stageSlot = (
    <StudioCardStage
      noteTypeId={nt.id}
      questionHtml={stageQuestionHtml}
      answerHtml={stageAnswerHtml}
      css={stageCss}
      tauri={c.tauri}
      templateCount={stageTemplateCount}
      cardIndex={useDesignPreview ? queries.clampedSimpleOrd : studioUi.cardOrd}
      side={studioUi.cardSide}
      sampleNoteIndex={studioUi.sampleIndex}
      totalNotes={queries.selectedNoteCount}
      hasSampleNote={queries.hasSampleNote}
      noteLabel={stageNoteLabel}
      previewNight={c.previewNight}
      previewDevice={studioUi.previewDevice}
      compact={isCodeWorkspaceVisible}
      onCardIndexChange={(idx) => {
        dispatchUi({ type: "setCardOrd", ord: idx });
        if (!useDesignPreview) {
          draftApi.selectTemplate(idx);
        }
      }}
      onSideChange={(side) => dispatchUi({ type: "setCardSide", side })}
      onFlip={() => dispatchUi({ type: "flipCard" })}
      onStepSampleNote={(delta) =>
        dispatchUi({
          type: "stepSampleIndex",
          delta,
          total: queries.selectedNoteCount,
        })
      }
      onToggleNight={() => dispatchUi({ type: "togglePreviewTheme", appNight: c.appNight })}
      onDeviceChange={(device) => dispatchUi({ type: "setPreviewDevice", device })}
    />
  );

  const designInspectorSlot = (
    <StudioDesignTab
      item={c.activeStudioItem}
      previewNight={c.previewNight}
      layoutCatalog={layoutCatalog}
      stylePreviews={queries.styleMiniPreviews}
      onOpenChangeLayout={() => {
        c.setChangeLayoutMode("change");
        c.setChangeLayoutOpen(true);
      }}
      onOpenCodeTab={() => c.handleStudioTabChange("code")}
      onUpdatePreset={(updater) => {
        if (draftPreset) draftApi.editPreset(updater(draftPreset));
      }}
      onCreateAndMapField={(slotId, fieldName, kind) =>
        void c.createFieldAndMap(slotId, fieldName, kind)
      }
    />
  );

  const fieldsInspectorSlot = (
    <StudioFieldsSection
      item={c.activeStudioItem}
      onReorderField={(fromIndex, toIndex) => draftApi.reorderFieldsDraft(fromIndex, toIndex)}
      onAddField={(name, kind) => draftApi.addFieldDraft(name, kind)}
      onOpenFieldDetail={c.openFieldDetailByIndex}
    />
  );

  const draftTemplates = draft?.templates ?? nt.templates;
  const generatedDesignCode =
    editorMode === "simple" && draftPreset && !nt.is_image_occlusion
      ? (() => {
          const compiled = compilePresetClient(
            draftPreset,
            draft?.fields ?? nt.fields,
            layoutCatalog,
          );
          return {
            templates: compiled.templates.map((tmpl, idx) => ({
              ord: BigInt(idx),
              name: tmpl.name,
              qfmt: tmpl.qfmt,
              afmt: tmpl.afmt,
            })),
            css:
              useDesignPreview && queries.simplePreviewCss
                ? queries.simplePreviewCss
                : compiled.css,
          };
        })()
      : null;
  const codeStudioItem = generatedDesignCode
    ? {
        ...c.activeStudioItem,
        templates: generatedDesignCode.templates,
        css: generatedDesignCode.css,
      }
    : c.activeStudioItem;
  const activeCodeTemplates = codeStudioItem.templates;
  const activeCodeCss = codeStudioItem.css;
  const activeCodeCardIdx = Math.max(
    0,
    activeCodeTemplates.findIndex((tmpl) => Number(tmpl.ord) === selectedTemplateOrd),
  );
  const mappedCodeProblems = isCodeWorkspaceVisible
    ? mapLintHintsToProblems(queries.lintHints, activeCodeTemplates, activeCodeCss)
    : [];

  const codeWorkspaceSlot = isCodeWorkspaceVisible ? (
    <Suspense
      fallback={
        <div
          role="status"
          data-testid="studio-code-skeleton"
          className="flex min-h-[24rem] items-center justify-center rounded-[14px] border border-border bg-card text-sm text-muted-foreground"
        >
          {t("common.loading")}
        </div>
      }
    >
      <LazyStudioCodeTab
        item={codeStudioItem}
        cardIndex={activeCodeCardIdx}
        side={studioUi.cardSide}
        previewNight={c.previewNight}
        stageSlot={c.viewport.mode !== "phone" ? stageSlot : undefined}
        problems={mappedCodeProblems}
        readOnly={editorMode === "simple"}
        canAddTemplate={Number(nt.kind) === 0}
        canResetToSimple={editorMode === "advanced" && !nt.is_image_occlusion}
        isCreatingField={mutations.addField.isPending}
        isPhoneViewport={c.viewport.mode === "phone"}
        onCardIndexChange={(idx) => {
          const targetOrd = Number(activeCodeTemplates[idx]?.ord ?? idx);
          draftApi.selectTemplate(targetOrd);
          dispatchUi({ type: "setCardOrd", ord: idx });
        }}
        onSideChange={(side) => dispatchUi({ type: "setCardSide", side })}
        onTemplateNameChange={(idx, name) => {
          const targetOrd = Number(draftTemplates[idx]?.ord ?? idx);
          draftApi.editTemplate(targetOrd, { name });
        }}
        onAddTemplate={() => mutations.addTemplate.mutate()}
        onRequestRemoveTemplate={(idx) => void c.requestRemoveTemplate(idx)}
        onTemplateChange={(idx, field, value) => {
          const targetOrd = Number(draftTemplates[idx]?.ord ?? idx);
          draftApi.editTemplate(targetOrd, { [field]: value });
        }}
        onCssChange={draftApi.editCss}
        onRequestUnlockCodeMode={() =>
          c.handleRequestModeChange("advanced", undefined, generatedDesignCode ?? undefined)
        }
        onResetToSimple={() => c.handleRequestModeChange("simple")}
        onCreateMissingField={(fieldName) =>
          void mutations.addField.mutateAsync({ name: fieldName, kind: "text" })
        }
      />
    </Suspense>
  ) : null;

  const isDesktop = c.viewport.mode === "desktop";
  const changeLayoutSheetNode = (
    <ChangeLayoutSheet
      open={c.changeLayoutOpen}
      docked={isDesktop && c.changeLayoutMode !== "replace"}
      item={c.activeStudioItem}
      mode={c.changeLayoutMode}
      lockedKind={
        c.changeLayoutMode === "replace" && nt && queries.selectedNoteCount > 0
          ? Number(nt.kind)
          : null
      }
      layoutCatalog={layoutCatalog}
      currentPreview={
        queries.simplePreviewQuestion
          ? { html: queries.simplePreviewQuestion, css: queries.simplePreviewCss }
          : undefined
      }
      layoutPreviews={queries.layoutMiniPreviews}
      previewNight={c.previewNight}
      onClose={c.closeChangeLayout}
      onPreviewCandidate={c.handlePreviewCandidate}
      onApplyLayout={(nextLayout) => c.applyLayoutChange(nextLayout)}
    />
  );

  const fieldDetailSheetNode = (
    <FieldDetailSheet
      open={c.activeFieldDetail !== null}
      docked={isDesktop}
      field={c.activeFieldDetail}
      otherFieldNames={c.otherActiveFieldNames}
      canDelete={c.activeStudioItem.fields.length > 1}
      onClose={() => c.setActiveFieldKey(null)}
      onUpdateField={c.updateActiveField}
      onDeleteField={() => {
        if (c.activeFieldKey) {
          draftApi.removeFieldDraft(c.activeFieldKey);
          c.setActiveFieldKey(null);
        }
      }}
      onRequestDelete={() => void c.requestDeleteActiveField()}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {c.mutationError && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between border-b border-destructive/20 bg-destructive/10 px-5 py-2 text-xs text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            <span>{c.mutationError}</span>
          </div>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => c.setMutationError(null)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center font-bold hover:opacity-75 lg:min-h-8 lg:min-w-8"
          >
            ×
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        <StudioShell
          items={c.studioItems}
          activeItem={c.activeStudioItem}
          searchQuery={studioUi.searchQuery}
          activeTab={studioUi.activeTab}
          phoneSegment={studioUi.phoneSegment}
          phoneShowDetail={studioUi.phoneShowDetail}
          isDirty={isDirty}
          isSaving={
            mutations.savePreset.isPending ||
            mutations.saveAdvanced.isPending ||
            mutations.renameNotetype.isPending ||
            mutations.saveFieldBatch.isPending
          }
          saveDisabled={missingSimpleSlots}
          saveWarningMessage={
            missingSimpleSlots ? t("notetypes.studio.unsavedSimpleMissing") : null
          }
          headerBadgeLabel={
            nt.is_image_occlusion ? t("notetypes.mode.imageOcclusionBadge") : undefined
          }
          listCollapsed={c.listCollapsed}
          viewportMode={c.viewport.mode}
          onToggleListCollapsed={() =>
            dispatchUi({
              type: "toggleListPinned",
              defaultCollapsed: c.viewport.defaultCollapsed,
            })
          }
          onSearchChange={(query) => dispatchUi({ type: "setSearchQuery", query })}
          onSelectNotetype={(idStr) => {
            const numericId = Number(idStr);
            c.confirmSwitch(() => {
              c.selectNotetypeWithUrl(numericId);
              dispatchUi({
                type: "resetForNotetype",
                activeTab: "design",
                showDetailOnPhone: true,
              });
            }, true);
          }}
          onBackToList={() => dispatchUi({ type: "setPhoneShowDetail", show: false })}
          onRename={(name) => draftApi.editName(name)}
          onDuplicate={() =>
            mutations.duplicateNotetype.mutate({
              id: nt.id,
              copyNameBase: t("notetypes.copyName", { name: nt.name }),
            })
          }
          onDelete={() =>
            c.setConfirmDialogState({
              open: true,
              title: t("notetypes.delete"),
              description: t("notetypes.deleteConfirm", { name: nt.name }),
              onConfirm: () => {
                mutations.deleteNotetype.mutate(nt.id);
                c.setConfirmDialogState((s) => ({ ...s, open: false }));
              },
            })
          }
          onOpenNew={() => c.setNewDialogOpen(true)}
          onTabChange={c.handleStudioTabChange}
          onPhoneSegmentChange={(segment) => dispatchUi({ type: "setPhoneSegment", segment })}
          onDiscard={() => {
            c.setActiveFieldKey(null);
            draftApi.discard(layoutCatalog);
          }}
          onSave={() => void c.handleSaveBar()}
          stageSlot={stageSlot}
          designInspectorSlot={designInspectorSlot}
          fieldsInspectorSlot={fieldsInspectorSlot}
          codeWorkspaceSlot={codeWorkspaceSlot}
          dockedInspectorSheetSlot={
            isDesktop && c.changeLayoutOpen && c.changeLayoutMode === "change"
              ? changeLayoutSheetNode
              : isDesktop && c.activeFieldDetail !== null
                ? fieldDetailSheetNode
                : undefined
          }
          fieldDetailSheetSlot={!isDesktop ? fieldDetailSheetNode : undefined}
          changeLayoutSheetSlot={
            c.changeLayoutMode === "change" ? changeLayoutSheetNode : undefined
          }
        />
      </div>

      {c.changeLayoutMode === "replace" ? changeLayoutSheetNode : null}
      {dialogs}
    </div>
  );
}
