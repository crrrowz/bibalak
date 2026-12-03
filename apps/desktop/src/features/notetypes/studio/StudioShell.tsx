import type { ReactNode } from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { StudioHeader } from "./StudioHeader";
import { StudioListPane } from "./StudioListPane";
import { StudioSaveBar } from "./StudioSaveBar";
import type { StudioNotetypeItem, StudioPhoneSegment, StudioTab } from "./studioTypes";

export interface StudioShellProps {
  items: StudioNotetypeItem[];
  activeItem: StudioNotetypeItem;
  searchQuery: string;
  activeTab: StudioTab;
  phoneSegment: StudioPhoneSegment;
  phoneShowDetail: boolean;
  isDirty: boolean;
  isSaving?: boolean;
  saveDisabled?: boolean;
  saveWarningMessage?: string | null;
  canDelete?: boolean;
  headerBadgeLabel?: string;
  listCollapsed: boolean;
  viewportMode: "desktop" | "tablet" | "phone";
  onToggleListCollapsed: () => void;
  onSearchChange: (q: string) => void;
  onSelectNotetype: (id: string) => void;
  onBackToList: () => void;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onOpenNew: () => void;
  onTabChange: (tab: StudioTab) => void;
  onPhoneSegmentChange: (segment: StudioPhoneSegment) => void;
  onDiscard: () => void;
  onSave: () => void;
  stageSlot: ReactNode;
  designInspectorSlot: ReactNode;
  fieldsInspectorSlot: ReactNode;
  codeWorkspaceSlot: ReactNode;
  dockedInspectorSheetSlot?: ReactNode;
  newDialogSlot?: ReactNode;
  fieldDetailSheetSlot?: ReactNode;
  changeLayoutSheetSlot?: ReactNode;
}

const PHONE_SEGMENTS: Array<{ id: StudioPhoneSegment; key: Parameters<typeof t>[0] }> = [
  { id: "card", key: "notetypes.studio.tab.card" },
  { id: "design", key: "notetypes.studio.tab.design" },
  { id: "fields", key: "notetypes.studio.tab.fields" },
  { id: "code", key: "notetypes.studio.tab.code" },
];

/**
 * Top-level presentational layout for the NTR0 Card Studio prototype:
 * - Desktop (>=1024px): left list (rail below 1280px), central hero stage,
 *   right Design/Code inspector; Code mode uses the full workspace cleanly.
 * - Tablet (600-1023px): header dropdown for list + clean stacked/split studio.
 * - Phone (<600px): master-detail list -> top `Card | Design | Fields | Code`.
 */
export function StudioShell({
  items,
  activeItem,
  searchQuery,
  activeTab,
  phoneSegment,
  phoneShowDetail,
  isDirty,
  isSaving = false,
  saveDisabled = false,
  saveWarningMessage,
  canDelete,
  headerBadgeLabel,
  listCollapsed,
  viewportMode,
  onToggleListCollapsed,
  onSearchChange,
  onSelectNotetype,
  onBackToList,
  onRename,
  onDuplicate,
  onDelete,
  onOpenNew,
  onTabChange,
  onPhoneSegmentChange,
  onDiscard,
  onSave,
  stageSlot,
  designInspectorSlot,
  fieldsInspectorSlot,
  codeWorkspaceSlot,
  dockedInspectorSheetSlot,
  newDialogSlot,
  fieldDetailSheetSlot,
  changeLayoutSheetSlot,
}: StudioShellProps) {
  if (viewportMode === "phone" && !phoneShowDetail) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-background">
        <div className="flex-1 min-h-0 overflow-hidden [&>aside]:w-full [&>aside]:border-e-0">
          <StudioListPane
            items={items}
            selectedId={activeItem.id}
            searchQuery={searchQuery}
            headingAs="h1"
            onSearchChange={onSearchChange}
            onSelect={onSelectNotetype}
            onOpenNew={onOpenNew}
          />
        </div>
        {newDialogSlot}
      </div>
    );
  }

  const showSidebarList = viewportMode === "desktop" && !listCollapsed;

  return (
    <div className="flex h-full min-h-0 w-full overflow-clip bg-background">
      {showSidebarList && (
        <StudioListPane
          items={items}
          selectedId={activeItem.id}
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          onSelect={onSelectNotetype}
          onOpenNew={onOpenNew}
        />
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
        <StudioHeader
          item={activeItem}
          allItems={items}
          searchQuery={searchQuery}
          canDelete={canDelete ?? items.length > 1}
          badgeLabel={headerBadgeLabel}
          showSwitcherPopover={
            viewportMode === "tablet" || (viewportMode === "desktop" && listCollapsed)
          }
          showListPinButton={viewportMode === "desktop"}
          listPinned={!listCollapsed}
          showBackButton={viewportMode === "phone"}
          showWorkspaceTabs={viewportMode !== "phone"}
          activeTab={activeTab}
          onSearchChange={onSearchChange}
          onOpenNew={onOpenNew}
          onToggleListPinned={onToggleListCollapsed}
          onTabChange={onTabChange}
          onBackToList={onBackToList}
          onSelectFromSwitcher={onSelectNotetype}
          onRename={onRename}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />

        {viewportMode === "phone" ? (
          <>
            <div
              role="tablist"
              aria-label={t("notetypes.studio.allTitle")}
              className="grid grid-cols-4 gap-1 border-b border-border bg-card/50 px-2.5 py-1.5"
            >
              {PHONE_SEGMENTS.map((seg, idx) => {
                const selected = phoneSegment === seg.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    role="tab"
                    tabIndex={selected ? 0 : -1}
                    aria-selected={selected}
                    onClick={() => onPhoneSegmentChange(seg.id)}
                    onKeyDown={(e) => {
                      const isRtl =
                        typeof document !== "undefined" && document.documentElement.dir === "rtl";
                      let nextIdx: number | null = null;
                      if (e.key === "ArrowRight") {
                        nextIdx = isRtl
                          ? (idx - 1 + PHONE_SEGMENTS.length) % PHONE_SEGMENTS.length
                          : (idx + 1) % PHONE_SEGMENTS.length;
                      } else if (e.key === "ArrowLeft") {
                        nextIdx = isRtl
                          ? (idx + 1) % PHONE_SEGMENTS.length
                          : (idx - 1 + PHONE_SEGMENTS.length) % PHONE_SEGMENTS.length;
                      } else if (e.key === "Home") {
                        nextIdx = 0;
                      } else if (e.key === "End") {
                        nextIdx = PHONE_SEGMENTS.length - 1;
                      }
                      if (nextIdx !== null) {
                        e.preventDefault();
                        const nextSeg = PHONE_SEGMENTS[nextIdx]!;
                        onPhoneSegmentChange(nextSeg.id);
                        const siblingTabs =
                          e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                            '[role="tab"]',
                          );
                        siblingTabs?.[nextIdx]?.focus();
                      }
                    }}
                    className={cn(
                      "min-h-11 rounded-[10px] px-2 text-xs font-medium transition-colors",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary/70 text-foreground hover:bg-accent",
                    )}
                  >
                    {t(seg.key)}
                  </button>
                );
              })}
            </div>

            <div
              className={cn(
                "min-h-0 flex-1 overflow-x-hidden overflow-y-auto",
                phoneSegment === "card" ? "px-3 pt-1.5 pb-3" : "p-3",
              )}
            >
              {phoneSegment === "card" && stageSlot}
              {phoneSegment === "design" && designInspectorSlot}
              {phoneSegment === "fields" && fieldsInspectorSlot}
              {phoneSegment === "code" && codeWorkspaceSlot}
            </div>
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-clip">
            {activeTab === "code" ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:overflow-clip">
                {codeWorkspaceSlot}
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-clip">
                <div className="flex shrink-0 flex-col bg-background p-4 sm:p-5 lg:min-h-0 lg:min-w-0 lg:flex-1 lg:overflow-y-auto xl:min-w-[480px]">
                  {stageSlot}
                </div>

                <aside
                  data-testid="studio-inspector"
                  className="flex w-full shrink-0 flex-col border-t border-border bg-card/50 lg:min-h-0 lg:w-[18rem] lg:overflow-clip lg:border-s lg:border-t-0 min-[1360px]:w-[20rem] min-[1440px]:w-[23rem]"
                >
                  {dockedInspectorSheetSlot}
                  <div
                    hidden={Boolean(dockedInspectorSheetSlot)}
                    className={cn(
                      "space-y-3 p-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto",
                      dockedInspectorSheetSlot && "hidden",
                    )}
                  >
                    {designInspectorSlot}
                    {fieldsInspectorSlot}
                  </div>
                </aside>
              </div>
            )}
          </div>
        )}

        <StudioSaveBar
          visible={isDirty}
          isSaving={isSaving}
          saveDisabled={saveDisabled}
          warningMessage={saveWarningMessage}
          onDiscard={onDiscard}
          onSave={onSave}
        />
        {viewportMode !== "desktop" && fieldDetailSheetSlot}
        {viewportMode !== "desktop" && changeLayoutSheetSlot}
      </div>

      {newDialogSlot}
    </div>
  );
}
