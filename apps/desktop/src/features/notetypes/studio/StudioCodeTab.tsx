import { type ReactNode, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Trash2,
} from "lucide-react";
import { CardFace } from "@/components/CardFace";
import { ActionMenu, ActionMenuItem } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AnkiCodeEditorActions, EditorLineDiagnostic } from "./AnkiCodeEditor";
import { LazyAnkiCodeEditor } from "./LazyAnkiCodeEditor";
import { StudioSectionTitle } from "./StudioSectionTitle";
import { SyntaxHelpPanel } from "./SyntaxHelpPanel";
import type { StudioCardSide, StudioNotetypeItem } from "./studioTypes";

export type StudioCodeTarget = "front" | "back" | "css";

export interface StudioCodeProblem {
  id: string;
  cardIndex?: number;
  target: StudioCodeTarget | null;
  line: number | null;
  from?: number | null;
  to?: number | null;
  severity: "error" | "warning";
  message: string;
  fieldName?: string | null;
}

export interface StudioCodeTabProps {
  item: StudioNotetypeItem;
  cardIndex: number;
  side?: StudioCardSide;
  previewNight?: boolean;
  stageSlot?: ReactNode;
  compiledPreview?: { html: string; css: string };
  problems?: readonly StudioCodeProblem[];
  readOnly: boolean;
  canAddTemplate?: boolean;
  canResetToSimple?: boolean;
  isCreatingField?: boolean;
  isPhoneViewport?: boolean;
  onCardIndexChange: (index: number) => void;
  onSideChange?: (side: StudioCardSide) => void;
  onTemplateNameChange?: (cardIndex: number, name: string) => void;
  onAddTemplate?: () => void;
  onRequestRemoveTemplate?: (cardIndex: number) => void;
  onTemplateChange: (cardIndex: number, field: "qfmt" | "afmt", value: string) => void;
  onCssChange: (css: string) => void;
  onRequestUnlockCodeMode?: () => void;
  onUnlockCodeMode?: () => void;
  onResetToSimple?: () => void;
  onCreateMissingField?: (fieldName: string) => void;
}

/**
 * Code tab workspace (`NTR5-EDITOR`): Front / Back / Styling switcher over one
 * lazy-loaded CodeMirror 6 LTR editor, card template switcher + add/rename/delete,
 * live stage preview, Problems panel, and clickable Syntax help.
 */
export function StudioCodeTab({
  item,
  cardIndex,
  side = "front",
  previewNight = false,
  stageSlot,
  compiledPreview,
  problems = [],
  readOnly,
  canAddTemplate = false,
  canResetToSimple = false,
  isCreatingField = false,
  isPhoneViewport = false,
  onCardIndexChange,
  onSideChange,
  onTemplateNameChange,
  onAddTemplate,
  onRequestRemoveTemplate,
  onTemplateChange,
  onCssChange,
  onRequestUnlockCodeMode,
  onUnlockCodeMode,
  onResetToSimple,
  onCreateMissingField,
}: StudioCodeTabProps) {
  const [target, setTarget] = useState<StudioCodeTarget>("front");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [syntaxSheetOpen, setSyntaxSheetOpen] = useState(false);
  const [phoneRenameOpen, setPhoneRenameOpen] = useState(false);
  const editorActionsRef = useRef<AnkiCodeEditorActions | null>(null);

  const safeCardIdx = Math.max(0, Math.min(cardIndex, Math.max(0, item.templates.length - 1)));
  const tpl = item.templates[safeCardIdx] ?? item.templates[0];
  const codeValue =
    target === "front" ? (tpl?.qfmt ?? "") : target === "back" ? (tpl?.afmt ?? "") : item.css;

  const editorAriaLabel =
    target === "css"
      ? t("notetypes.studio.styling")
      : target === "front"
        ? t("notetypes.studio.frontTemplateLabel")
        : t("notetypes.studio.backTemplateLabel");

  const fieldNames = useMemo(() => item.fields.map((f) => f.name), [item.fields]);

  const activeDiagnostics: EditorLineDiagnostic[] = useMemo(
    () =>
      problems
        .filter(
          (p) =>
            p.target === target &&
            p.line !== null &&
            (p.target === "css" || p.cardIndex === undefined || p.cardIndex === safeCardIdx),
        )
        .map((p) => ({
          line: p.line!,
          from: p.from,
          to: p.to,
          severity: p.severity,
          message: p.message,
        })),
    [problems, safeCardIdx, target],
  );

  const handleCodeEdit = (next: string) => {
    if (readOnly) return;
    if (target === "css") {
      onCssChange(next);
    } else if (target === "front") {
      onTemplateChange(safeCardIdx, "qfmt", next);
    } else {
      onTemplateChange(safeCardIdx, "afmt", next);
    }
  };

  const handleInsertSnippet = (
    snippet: string,
    snippetTarget: "html" | "css" = "html",
    wrapEnd?: string,
  ) => {
    if (readOnly) return;
    if (snippetTarget === "css" && target !== "css") {
      setTarget("css");
      requestAnimationFrame(() => {
        editorActionsRef.current?.insertSnippet(snippet, wrapEnd);
      });
      return;
    }
    if (snippetTarget === "html" && target === "css") {
      setTarget("front");
      requestAnimationFrame(() => {
        editorActionsRef.current?.insertSnippet(snippet, wrapEnd);
      });
      return;
    }
    editorActionsRef.current?.insertSnippet(snippet, wrapEnd);
  };

  const handleProblemClick = (prob: StudioCodeProblem) => {
    if (prob.cardIndex !== undefined && prob.cardIndex !== safeCardIdx) {
      onCardIndexChange(prob.cardIndex);
    }
    if (prob.target && prob.target !== target) {
      setTarget(prob.target);
    }
    if (prob.line !== null) {
      const targetLine = prob.line;
      requestAnimationFrame(() => {
        editorActionsRef.current?.focusLine(targetLine);
      });
    }
  };

  const handleUnlockRequest = () => {
    if (onRequestUnlockCodeMode) {
      onRequestUnlockCodeMode();
    } else if (onUnlockCodeMode) {
      setConfirmOpen(true);
    }
  };

  return (
    <div
      data-testid="studio-code-workspace"
      className={cn(
        "grid gap-4",
        isPhoneViewport
          ? "grid-cols-1 pb-3"
          : "h-full min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,1fr)]",
      )}
    >
      {/* Left: Code editor toolbar + CodeMirror 6 LTR editor */}
      <div className="flex min-h-[24rem] min-w-0 flex-col rounded-[14px] border border-border bg-card">
        {/* Card template switcher + Add/Delete/Reset bar */}
        {isPhoneViewport ? (
          <>
            <div
              data-testid="studio-code-template-bar"
              className="flex flex-nowrap items-center justify-between gap-1.5 rounded-t-[14px] border-b border-border bg-muted/20 px-2 py-1"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1">
                {phoneRenameOpen && tpl && onTemplateNameChange && !readOnly ? (
                  <>
                    <input
                      type="text"
                      aria-label={t("notetypes.templateName")}
                      value={tpl.name}
                      onChange={(e) => onTemplateNameChange(safeCardIdx, e.target.value)}
                      className="min-h-11 min-w-0 flex-1 rounded-[8px] border border-primary bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setPhoneRenameOpen(false)}
                      aria-label={t("notetypes.studio.saveName")}
                      className="min-h-11 min-w-11 shrink-0 rounded-[8px]"
                    >
                      <Check className="size-4" aria-hidden="true" />
                    </Button>
                  </>
                ) : item.templates.length > 1 ? (
                  <select
                    aria-label={t("notetypes.templateName")}
                    value={safeCardIdx}
                    onChange={(e) => onCardIndexChange(Number(e.target.value))}
                    className="min-h-11 max-w-full truncate rounded-[8px] border border-border bg-card px-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.templates.map((tmpl, idx) => (
                      <option key={`${tmpl.name}-${idx}`} value={idx}>
                        {tmpl.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="block truncate px-1.5 text-xs font-medium text-foreground">
                    {tpl?.name}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSyntaxSheetOpen(true)}
                  className="min-h-11 gap-1 rounded-[10px] px-2.5 text-xs"
                >
                  <Code2 className="size-3.5" aria-hidden="true" />
                  <span>{t("notetypes.studio.syntaxHelpTitle")}</span>
                </Button>
                <ActionMenu
                  menuLabel={t("notetypes.studio.moreActions")}
                  triggerAriaLabel={t("notetypes.studio.moreActions")}
                  triggerVariant="outline"
                  triggerClassName="min-h-11 min-w-11 shrink-0 rounded-[10px] p-0"
                  triggerContent={<MoreHorizontal className="size-4" aria-hidden="true" />}
                  align="end"
                >
                  <ActionMenuItem
                    icon={<Search className="size-3.5" aria-hidden="true" />}
                    label={t("notetypes.studio.findInCode")}
                    onSelect={() => editorActionsRef.current?.openSearch()}
                    className="min-h-11"
                  />
                  {tpl && onTemplateNameChange && !readOnly && (
                    <ActionMenuItem
                      icon={<Pencil className="size-3.5" aria-hidden="true" />}
                      label={t("notetypes.templateName")}
                      onSelect={() => setPhoneRenameOpen((open) => !open)}
                      className="min-h-11"
                    />
                  )}
                  {canAddTemplate && onAddTemplate && !readOnly && (
                    <ActionMenuItem
                      icon={<Plus className="size-3.5" aria-hidden="true" />}
                      label={t("notetypes.addTemplate")}
                      onSelect={onAddTemplate}
                      className="min-h-11"
                    />
                  )}
                  {item.templates.length > 1 && onRequestRemoveTemplate && !readOnly && (
                    <ActionMenuItem
                      icon={<Trash2 className="size-3.5" aria-hidden="true" />}
                      label={t("notetypes.template.delete")}
                      onSelect={() => onRequestRemoveTemplate(safeCardIdx)}
                      danger
                      className="min-h-11"
                    />
                  )}
                  {canResetToSimple && onResetToSimple && (
                    <ActionMenuItem
                      icon={<RotateCcw className="size-3.5" aria-hidden="true" />}
                      label={t("notetypes.resetToSimple.button")}
                      onSelect={onResetToSimple}
                      className="min-h-11"
                    />
                  )}
                </ActionMenu>
              </div>
            </div>

            <div className="flex items-center border-b border-border px-2 py-1">
              <div
                role="tablist"
                aria-label={t("notetypes.advanced.editorSwitcher")}
                className="grid w-full grid-cols-3 gap-1 rounded-[10px] bg-secondary p-0.5"
              >
                {(
                  [
                    {
                      id: "front" as const,
                      labelKey: "notetypes.studio.front" as const,
                      ariaKey: "notetypes.studio.frontTemplateLabel" as const,
                    },
                    {
                      id: "back" as const,
                      labelKey: "notetypes.studio.back" as const,
                      ariaKey: "notetypes.studio.backTemplateLabel" as const,
                    },
                    {
                      id: "css" as const,
                      labelKey: "notetypes.studio.styling" as const,
                      ariaKey: "notetypes.studio.styling" as const,
                    },
                  ] as const
                ).map((entry) => {
                  const selected = target === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-label={t(entry.ariaKey)}
                      onClick={() => setTarget(entry.id)}
                      className={cn(
                        "min-h-11 truncate rounded-[8px] px-2 text-xs font-medium transition-colors",
                        selected
                          ? "bg-card text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(entry.labelKey)}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <>
            <div
              data-testid="studio-code-template-bar"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {item.templates.map((tmpl, idx) => {
                  const active = idx === safeCardIdx;
                  return (
                    <div
                      key={`${tmpl.name}-${idx}`}
                      className={cn(
                        "inline-flex items-center rounded-[10px] border text-xs transition-colors",
                        active
                          ? "border-primary bg-card font-medium text-foreground shadow-2xs"
                          : "border-transparent text-muted-foreground hover:bg-card/60 hover:text-foreground",
                      )}
                    >
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => onCardIndexChange(idx)}
                        className="min-h-11 px-2.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-8"
                      >
                        {tmpl.name}
                      </button>
                      {item.templates.length > 1 && onRequestRemoveTemplate && !readOnly && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => onRequestRemoveTemplate(idx)}
                          aria-label={t("notetypes.template.delete")}
                          title={t("notetypes.template.delete")}
                          className="me-0.5 min-h-11 min-w-11 text-muted-foreground hover:text-destructive lg:size-7 lg:min-h-7 lg:min-w-7"
                        >
                          <Trash2 className="size-3" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  );
                })}
                {canAddTemplate && onAddTemplate && !readOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onAddTemplate}
                    aria-label={t("notetypes.addTemplate")}
                    title={t("notetypes.addTemplate")}
                    className="min-h-11 gap-1 rounded-[10px] px-2.5 text-xs lg:min-h-8"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    <span>{t("notetypes.addTemplate")}</span>
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {tpl && onTemplateNameChange && !readOnly && (
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>{t("notetypes.templateName")}</span>
                    <input
                      type="text"
                      aria-label={t("notetypes.templateName")}
                      value={tpl.name}
                      onChange={(e) => onTemplateNameChange(safeCardIdx, e.target.value)}
                      className="min-h-11 w-28 rounded-[8px] border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-8 lg:w-32"
                    />
                  </label>
                )}
                {canResetToSimple && onResetToSimple && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onResetToSimple}
                    className="min-h-11 gap-1 rounded-[10px] px-2.5 text-xs lg:min-h-8"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>{t("notetypes.resetToSimple.button")}</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Front | Back | Styling tabs + Find */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
              <div
                role="tablist"
                aria-label={t("notetypes.advanced.editorSwitcher")}
                className="flex items-center gap-1 rounded-[10px] bg-secondary p-0.5"
              >
                {(
                  [
                    {
                      id: "front" as const,
                      labelKey: "notetypes.studio.front" as const,
                      ariaKey: "notetypes.studio.frontTemplateLabel" as const,
                    },
                    {
                      id: "back" as const,
                      labelKey: "notetypes.studio.back" as const,
                      ariaKey: "notetypes.studio.backTemplateLabel" as const,
                    },
                    {
                      id: "css" as const,
                      labelKey: "notetypes.studio.styling" as const,
                      ariaKey: "notetypes.studio.styling" as const,
                    },
                  ] as const
                ).map((entry) => {
                  const selected = target === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-label={t(entry.ariaKey)}
                      onClick={() => setTarget(entry.id)}
                      className={cn(
                        "min-h-11 rounded-[8px] px-2.5 text-xs font-medium transition-colors lg:min-h-8",
                        selected
                          ? "bg-card text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(entry.labelKey)}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => editorActionsRef.current?.openSearch()}
                  className="min-h-11 gap-1 rounded-[10px] px-2.5 text-xs lg:min-h-8"
                >
                  <Search className="size-3.5" aria-hidden="true" />
                  <span>{t("notetypes.studio.findInCode")}</span>
                </Button>
              </div>
            </div>
          </>
        )}

        {/* Read-only banner for Design-mode presets */}
        {readOnly && !item.isImageOcclusion && (
          <div
            data-testid="studio-code-readonly-banner"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-3 py-2"
          >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t("notetypes.studio.readOnlyBanner")}</span>
            </div>
            {(onRequestUnlockCodeMode || onUnlockCodeMode) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleUnlockRequest}
                className="min-h-11 rounded-[10px] px-3 text-xs lg:min-h-8"
              >
                {t("notetypes.studio.editCode")}
              </Button>
            )}
          </div>
        )}

        {/* Informational notice for Image Occlusion custom code */}
        {item.isImageOcclusion && (
          <div
            data-testid="studio-code-io-notice"
            className="flex flex-wrap items-center gap-2 border-b border-border bg-secondary/35 px-3 py-2 text-xs text-muted-foreground"
          >
            <Code2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{t("notetypes.studio.imageOcclusionNotice")}</span>
          </div>
        )}

        {/* CodeMirror editor (always LTR) */}
        <LazyAnkiCodeEditor
          value={codeValue}
          language={target === "css" ? "css" : "html"}
          readOnly={readOnly}
          wrapLines={isPhoneViewport}
          ariaLabel={editorAriaLabel}
          fields={fieldNames}
          diagnostics={activeDiagnostics}
          onChange={handleCodeEdit}
          onRegisterActions={(actions) => {
            editorActionsRef.current = actions;
          }}
        />
        {!readOnly && (
          <p
            data-testid="studio-code-a11y-hint"
            className="border-t border-border bg-muted/20 px-3 py-1.5 text-[11px] text-muted-foreground"
          >
            {t("notetypes.studio.codeTabHint")}
          </p>
        )}
      </div>

      {/* Right column: Stage preview (or prototype fallback), Problems, Syntax help */}
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        {stageSlot ? (
          <div data-testid="studio-code-stage-slot" className="shrink-0">
            {stageSlot}
          </div>
        ) : compiledPreview ? (
          <div
            className={cn(
              "shrink-0 rounded-[14px] border border-border bg-card p-3",
              previewNight && "dark",
            )}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <StudioSectionTitle as="h3">{t("notetypes.preview")}</StudioSectionTitle>
              {onSideChange && (
                <button
                  type="button"
                  onClick={() => onSideChange(side === "front" ? "back" : "front")}
                  className="inline-flex min-h-8 items-center gap-1 rounded-[8px] border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-accent"
                >
                  <RotateCw className="size-3" aria-hidden="true" />
                  <span>
                    {t(side === "front" ? "notetypes.studio.front" : "notetypes.studio.back")}
                  </span>
                </button>
              )}
            </div>
            <CardFace
              html={compiledPreview.html}
              css={compiledPreview.css}
              tauri={false}
              night={previewNight}
              scale={0.85}
              className="min-h-[10rem] max-h-[16rem] overflow-auto rounded-[10px] border border-border bg-background p-3"
            />
          </div>
        ) : null}

        {/* Problems panel */}
        <section
          data-testid="studio-code-problems"
          className="shrink-0 space-y-2 rounded-[14px] border border-border bg-card p-3"
        >
          <div className="flex items-center gap-1.5">
            {problems.length > 0 ? (
              <AlertTriangle className="size-3.5 text-destructive" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
            )}
            <StudioSectionTitle as="h3">
              {t("notetypes.studio.problemsTitle", { count: problems.length })}
            </StudioSectionTitle>
          </div>

          {problems.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("notetypes.studio.problemsNone")}</p>
          ) : (
            <ul className="space-y-1.5">
              {problems.map((prob) => (
                <li key={prob.id} className="space-y-1">
                  <button
                    type="button"
                    data-testid={prob.line !== null ? `studio-lint-line-${prob.line}` : undefined}
                    onClick={() => handleProblemClick(prob)}
                    className="flex min-h-11 w-full items-start gap-2 rounded-[8px] border border-destructive/30 bg-destructive/8 px-2.5 py-2 text-start text-xs text-destructive hover:bg-destructive/12 sm:min-h-8 sm:py-1.5"
                  >
                    <span className="shrink-0 font-mono text-[11px] font-semibold">
                      {prob.line !== null ? (
                        <>
                          <span className="sr-only">
                            {t(
                              prob.severity === "error"
                                ? "notetypes.studio.problemSeverityError"
                                : "notetypes.studio.problemSeverityWarning",
                            )}
                            {": "}
                          </span>
                          {t("notetypes.studio.lintLineBadge", { line: prob.line })}
                        </>
                      ) : (
                        t(
                          prob.severity === "error"
                            ? "notetypes.studio.problemSeverityError"
                            : "notetypes.studio.problemSeverityWarning",
                        )
                      )}
                    </span>
                    <span className="min-w-0 flex-1">{prob.message}</span>
                  </button>
                  {prob.fieldName && onCreateMissingField && !readOnly && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isCreatingField}
                      onClick={() => onCreateMissingField(prob.fieldName!)}
                      className="min-h-11 px-2.5 text-xs lg:min-h-8 lg:px-2"
                    >
                      {t("notetypes.lint.createField", { name: prob.fieldName })}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Syntax help (inline beside editor on >=600px; bottom sheet on phone) */}
        {!isPhoneViewport && (
          <SyntaxHelpPanel
            fields={item.fields}
            isCloze={item.kind === 1}
            readOnly={readOnly}
            onInsertSnippet={handleInsertSnippet}
          />
        )}
      </div>

      {/* Phone (<600px) Syntax help bottom sheet */}
      <Dialog
        open={syntaxSheetOpen && isPhoneViewport}
        onClose={() => setSyntaxSheetOpen(false)}
        ariaLabel={t("notetypes.studio.syntaxHelpTitle")}
        className="mt-auto max-h-[82vh] w-full max-w-full overflow-y-auto rounded-t-[16px] rounded-b-none p-4 sm:max-w-lg sm:rounded-[16px]"
      >
        <div data-testid="studio-code-syntax-sheet" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <StudioSectionTitle as="h2">{t("notetypes.studio.syntaxHelpTitle")}</StudioSectionTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSyntaxSheetOpen(false)}
              className="min-h-11 px-3 text-xs"
            >
              {t("notetypes.studio.syntaxClose")}
            </Button>
          </div>
          <SyntaxHelpPanel
            fields={item.fields}
            isCloze={item.kind === 1}
            readOnly={readOnly}
            hideTitle
            onInsertSnippet={(snippet, snippetTarget, wrapEnd) => {
              handleInsertSnippet(snippet, snippetTarget, wrapEnd);
              setSyntaxSheetOpen(false);
            }}
          />
        </div>
      </Dialog>

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        ariaLabel={t("notetypes.studio.editCodeTitle")}
        className="max-w-md p-6"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <StudioSectionTitle as="h2">{t("notetypes.studio.editCodeTitle")}</StudioSectionTitle>
            <p className="text-sm text-muted-foreground">{t("notetypes.studio.editCodeDesc")}</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmOpen(false)}
              className="min-h-11 min-w-11 lg:min-h-9 lg:min-w-0"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setConfirmOpen(false);
                onUnlockCodeMode?.();
              }}
              className="min-h-11 min-w-11 lg:min-h-9 lg:min-w-0"
            >
              {t("notetypes.studio.editCodeConfirm")}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

export default StudioCodeTab;
