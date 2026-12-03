import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { ActionMenu, ActionMenuItem } from "@/components/ui/action-menu";
import { t, tn } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { NotetypeListContent } from "./StudioListPane";
import type { StudioNotetypeItem, StudioTab } from "./studioTypes";

export interface StudioHeaderProps {
  item: StudioNotetypeItem;
  allItems: StudioNotetypeItem[];
  searchQuery: string;
  canDelete: boolean;
  badgeLabel?: string;
  showSwitcherPopover: boolean;
  showListPinButton?: boolean;
  listPinned?: boolean;
  showBackButton?: boolean;
  showWorkspaceTabs?: boolean;
  activeTab?: StudioTab;
  onSearchChange: (query: string) => void;
  onOpenNew: () => void;
  onToggleListPinned?: () => void;
  onTabChange?: (tab: StudioTab) => void;
  onBackToList?: () => void;
  onSelectFromSwitcher: (id: string) => void;
  onRename: (nextName: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

/**
 * Studio workspace header: single-row header with page-scale note-type title
 * (acting as interactive grouped switcher popover below 1440 px and on tablet),
 * dedicated pencil + menu rename, optional list pin button, inline Design | Code
 * tabs, and ⋯ menu.
 */
export function StudioHeader({
  item,
  allItems,
  searchQuery,
  canDelete,
  badgeLabel,
  showSwitcherPopover,
  showListPinButton = false,
  listPinned = false,
  showBackButton = false,
  showWorkspaceTabs = false,
  activeTab = "design",
  onSearchChange,
  onOpenNew,
  onToggleListPinned,
  onTabChange,
  onBackToList,
  onSelectFromSwitcher,
  onRename,
  onDuplicate,
  onDelete,
}: StudioHeaderProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(item.name);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const switcherContainerRef = useRef<HTMLDivElement>(null);
  const switcherTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setDraftName(item.name);
    setEditingName(false);
    setSwitcherOpen(false);
  }, [item.id, item.name]);

  useEffect(() => {
    if (!showSwitcherPopover) {
      setSwitcherOpen(false);
    }
  }, [showSwitcherPopover]);

  useEffect(() => {
    if (editingName) {
      setSwitcherOpen(false);
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingName]);

  useEffect(() => {
    if (!switcherOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (
        switcherContainerRef.current &&
        !switcherContainerRef.current.contains(e.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [switcherOpen]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== item.name) {
      onRename(trimmed);
    } else {
      setDraftName(item.name);
    }
    setEditingName(false);
  };

  const closeSwitcher = (restoreFocus = false) => {
    setSwitcherOpen(false);
    if (restoreFocus) {
      switcherTriggerRef.current?.focus();
    }
  };

  const cardsPerNote = Math.max(1, item.templates.length);

  return (
    <header
      data-testid="studio-header"
      className={cn(
        "relative z-30 flex items-center justify-between border-b border-border bg-card/70",
        showBackButton ? "flex-nowrap gap-2 px-2.5 py-1.5" : "flex-wrap gap-3 px-4 py-3",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
        {showBackButton && onBackToList && (
          <button
            type="button"
            onClick={onBackToList}
            aria-label={t("notetypes.backToList")}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-accent"
          >
            <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden="true" />
          </button>
        )}

        {showListPinButton && onToggleListPinned && (
          <button
            type="button"
            onClick={onToggleListPinned}
            aria-pressed={listPinned}
            aria-label={
              listPinned ? t("notetypes.studio.collapseList") : t("notetypes.studio.expandList")
            }
            title={
              listPinned ? t("notetypes.studio.collapseList") : t("notetypes.studio.expandList")
            }
            className={cn(
              "hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors lg:flex",
              listPinned
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-card text-foreground hover:bg-accent",
            )}
          >
            {listPinned ? (
              <PanelLeftClose className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            )}
          </button>
        )}

        <div className="min-w-0 flex-1">
          <div
            className={cn("flex items-center gap-2", showBackButton ? "flex-nowrap" : "flex-wrap")}
          >
            {editingName ? (
              <div className="flex items-center gap-1.5">
                <input
                  ref={inputRef}
                  data-testid="studio-inline-rename-input"
                  dir="auto"
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitName();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setDraftName(item.name);
                      setEditingName(false);
                    }
                  }}
                  className="min-h-11 min-w-[10rem] rounded-[10px] border border-primary bg-card px-2.5 text-base font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-9 lg:min-h-9"
                />
                <button
                  type="button"
                  onClick={commitName}
                  aria-label={t("notetypes.studio.saveName")}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-primary text-primary-foreground lg:size-8 lg:min-h-0 lg:min-w-0"
                >
                  <Check className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(item.name);
                    setEditingName(false);
                  }}
                  aria-label={t("notetypes.studio.cancelName")}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-accent lg:size-8 lg:min-h-0 lg:min-w-0"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-1">
                {showSwitcherPopover ? (
                  <div ref={switcherContainerRef} className="relative min-w-0">
                    <button
                      ref={switcherTriggerRef}
                      type="button"
                      data-testid="studio-switcher-trigger"
                      aria-haspopup="dialog"
                      aria-expanded={switcherOpen}
                      aria-label={`${t("notetypes.studio.switchNotetype")}: ${item.name}`}
                      onClick={() => setSwitcherOpen((open) => !open)}
                      className={cn(
                        "inline-flex min-h-11 min-w-11 max-w-full items-center gap-1.5 rounded-xl px-2 py-1 text-start transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-0 lg:min-w-0",
                        switcherOpen && "bg-accent",
                      )}
                    >
                      <h1
                        dir="auto"
                        className="min-w-0 truncate text-[clamp(1.25rem,2vw,1.75rem)] font-semibold leading-[1.2] tracking-[-0.015em] text-foreground [unicode-bidi:isolate]"
                      >
                        {item.name}
                      </h1>
                      <ChevronDown
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground transition-transform",
                          switcherOpen && "rotate-180",
                        )}
                        aria-hidden="true"
                      />
                    </button>

                    {switcherOpen && (
                      <div
                        data-testid="studio-switcher-popover"
                        role="dialog"
                        aria-label={t("notetypes.studio.switchNotetype")}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            closeSwitcher(true);
                          }
                        }}
                        className="absolute start-0 top-full z-50 mt-2 flex w-72 sm:w-80 flex-col overflow-hidden rounded-[14px] border border-border bg-card shadow-lg"
                      >
                        <NotetypeListContent
                          items={allItems}
                          selectedId={item.id}
                          searchQuery={searchQuery}
                          onSearchChange={onSearchChange}
                          onSelect={(id) => {
                            onSelectFromSwitcher(id);
                            closeSwitcher(false);
                          }}
                          onOpenNew={() => {
                            closeSwitcher(false);
                            onOpenNew();
                          }}
                          autoFocusSearch
                          listMaxHeightClassName="max-h-[55vh]"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <h1
                    dir="auto"
                    className="min-w-0 truncate text-[clamp(1.25rem,2vw,1.75rem)] font-semibold leading-[1.2] tracking-[-0.015em] text-foreground [unicode-bidi:isolate]"
                  >
                    {item.name}
                  </h1>
                )}

                <button
                  type="button"
                  data-testid="studio-inline-rename-trigger"
                  onClick={() => setEditingName(true)}
                  aria-label={t("notetypes.studio.editName")}
                  title={t("notetypes.studio.editName")}
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:h-8 lg:w-8 lg:min-h-8 lg:min-w-8"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {badgeLabel && (
              <span
                data-testid="image-occlusion-badge"
                className="rounded-md border border-border bg-secondary/70 px-2 py-0.5 text-[11px] font-medium text-foreground"
              >
                {badgeLabel}
              </span>
            )}
          </div>

          <p
            className={
              showBackButton
                ? "mt-0 truncate text-[11px] text-muted-foreground tnum"
                : "mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tnum"
            }
          >
            <span>{tn("notetypes.studio.noteCount", item.noteCount)}</span>
            <span aria-hidden="true">·</span>
            <span>{tn("notetypes.studio.cardsPerNote", cardsPerNote)}</span>
            <span aria-hidden="true">·</span>
            <span>{tn("notetypes.studio.usedInDecks", item.usedInDecks)}</span>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {showWorkspaceTabs && onTabChange && (
          <div
            role="tablist"
            aria-label={t("notetypes.studio.allTitle")}
            className="inline-grid grid-cols-2 gap-1 rounded-[12px] border border-border bg-secondary/60 p-1"
          >
            {(["design", "code"] as const).map((tab) => {
              const selected = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onTabChange(tab)}
                  className={cn(
                    "min-h-11 min-w-[5rem] rounded-[9px] px-3 text-xs font-semibold transition-colors lg:min-h-8",
                    selected
                      ? "bg-card text-foreground ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(
                    tab === "design" ? "notetypes.studio.tab.design" : "notetypes.studio.tab.code",
                  )}
                </button>
              );
            })}
          </div>
        )}

        <ActionMenu
          menuLabel={t("notetypes.studio.moreActions")}
          triggerAriaLabel={t("notetypes.studio.moreActions")}
          triggerClassName="flex min-h-11 min-w-11 items-center justify-center rounded-[10px] border border-border bg-card text-foreground transition-colors hover:bg-accent lg:min-h-9 lg:min-w-9"
          triggerContent={<MoreHorizontal className="size-4" aria-hidden="true" />}
        >
          <ActionMenuItem
            icon={<Pencil className="size-3.5" aria-hidden="true" />}
            label={t("notetypes.studio.editName")}
            onSelect={() => setEditingName(true)}
          />
          <ActionMenuItem
            icon={<Copy className="size-3.5" aria-hidden="true" />}
            label={t("notetypes.studio.duplicate")}
            onSelect={onDuplicate}
          />
          <ActionMenuItem
            icon={<Trash2 className="size-3.5" aria-hidden="true" />}
            label={t("notetypes.studio.delete")}
            danger
            disabled={!canDelete}
            onSelect={onDelete}
          />
        </ActionMenu>
      </div>
    </header>
  );
}
