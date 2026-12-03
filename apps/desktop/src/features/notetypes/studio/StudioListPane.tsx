import { useRef } from "react";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t, tn } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { StudioSectionTitle } from "./StudioSectionTitle";
import type { StudioGroup, StudioNotetypeItem } from "./studioTypes";

export interface NotetypeListContentProps {
  items: StudioNotetypeItem[];
  selectedId: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSelect: (id: string) => void;
  onOpenNew: () => void;
  autoFocusSearch?: boolean;
  showNewFooter?: boolean;
  listMaxHeightClassName?: string;
}

export interface StudioListPaneProps {
  items: StudioNotetypeItem[];
  selectedId: string;
  searchQuery: string;
  headingAs?: "h1" | "h2";
  onSearchChange: (query: string) => void;
  onSelect: (id: string) => void;
  onOpenNew: () => void;
}

const GROUPS: StudioGroup[] = ["builtin", "mine", "imported"];

const GROUP_LABEL_KEY: Record<StudioGroup, Parameters<typeof t>[0]> = {
  builtin: "notetypes.studio.group.builtin",
  mine: "notetypes.studio.group.mine",
  imported: "notetypes.studio.group.imported",
};

/**
 * Shared grouped note-type list (search, Built-in / Mine / Imported sections,
 * labelled note counts, keyboard arrow navigation, and "New note type" footer).
 * Used identically by the full sidebar pane (>= 1440 px / pinned) and the
 * header switcher popover (< 1440 px & tablet).
 */
export function NotetypeListContent({
  items,
  selectedId,
  searchQuery,
  onSearchChange,
  onSelect,
  onOpenNew,
  autoFocusSearch = false,
  showNewFooter = true,
  listMaxHeightClassName,
}: NotetypeListContentProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const needle = searchQuery.trim().toLowerCase();
  const filtered = needle
    ? items.filter((item) => item.name.toLowerCase().includes(needle))
    : items;

  const focusOptionAt = (index: number) => {
    const buttons = Array.from(
      containerRef.current?.querySelectorAll<HTMLButtonElement>('[data-notetype-option="true"]') ??
        [],
    );
    if (buttons.length === 0) return;
    const bounded = ((index % buttons.length) + buttons.length) % buttons.length;
    buttons[bounded]?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(
      containerRef.current?.querySelectorAll<HTMLButtonElement>('[data-notetype-option="true"]') ??
        [],
    );
    if (buttons.length === 0) return;
    e.preventDefault();
    const activeEl = document.activeElement as HTMLElement | null;
    const currentIdx = buttons.findIndex((b) => b === activeEl);
    if (e.key === "Home") {
      focusOptionAt(0);
    } else if (e.key === "End") {
      focusOptionAt(buttons.length - 1);
    } else if (e.key === "ArrowDown") {
      focusOptionAt(currentIdx < 0 ? 0 : currentIdx + 1);
    } else if (e.key === "ArrowUp") {
      focusOptionAt(currentIdx <= 0 ? buttons.length - 1 : currentIdx - 1);
    }
  };

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className="flex min-h-0 flex-1 flex-col bg-card text-foreground"
    >
      <div className="border-b border-border px-3 py-2">
        <label className="relative block">
          <Search
            className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            autoFocus={autoFocusSearch}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("notetypes.studio.searchPlaceholder")}
            aria-label={t("notetypes.studio.searchLabel")}
            className="min-h-11 w-full rounded-[10px] border border-border bg-background pe-2.5 ps-8 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-9 lg:min-h-9"
          />
        </label>
      </div>

      <div className={cn("flex-1 space-y-4 overflow-y-auto px-2.5 py-3", listMaxHeightClassName)}>
        {items.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">
            {t("notetypes.select")}
          </p>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">
            {t("notetypes.studio.emptySearch")}
          </p>
        ) : (
          GROUPS.map((group) => {
            const groupItems = filtered.filter((item) => item.group === group);
            if (groupItems.length === 0) return null;
            return (
              <section key={group} aria-label={t(GROUP_LABEL_KEY[group])}>
                <h2
                  data-testid="studio-group-heading"
                  className="mb-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  {t(GROUP_LABEL_KEY[group])}
                </h2>
                <ul className="space-y-1">
                  {groupItems.map((item) => {
                    const active = item.id === selectedId;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          data-notetype-option="true"
                          onClick={() => onSelect(item.id)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex min-h-11 w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-start text-sm text-foreground transition-colors lg:min-h-9",
                            active
                              ? "bg-primary/14 font-semibold ring-1 ring-primary/40"
                              : "font-medium hover:bg-accent",
                          )}
                        >
                          <span dir="auto" className="truncate [unicode-bidi:isolate]">
                            {item.name}
                          </span>
                          <span className="shrink-0 text-xs font-normal text-muted-foreground tnum">
                            {tn("notetypes.studio.noteCount", item.noteCount)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })
        )}
      </div>

      {showNewFooter && (
        <div className="border-t border-border p-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenNew}
            className="min-h-11 w-full justify-center gap-1.5 rounded-[10px] text-xs font-medium text-foreground lg:h-9 lg:min-h-9"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{t("notetypes.studio.newButton")}</span>
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Full left Studio note-type list pane (>= 1440 px, or manually pinned open below
 * 1440 px). Renders no 56 px icon rail; when unpinned below 1440 px the header
 * switcher popover provides the full searchable grouped list instead.
 */
export function StudioListPane({
  items,
  selectedId,
  searchQuery,
  headingAs = "h2",
  onSearchChange,
  onSelect,
  onOpenNew,
}: StudioListPaneProps) {
  return (
    <aside
      data-testid="studio-notetype-list"
      className="flex h-full w-56 shrink-0 flex-col border-e border-border bg-card xl:w-60 min-[1440px]:w-[19rem]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <StudioSectionTitle as={headingAs} className="min-w-0 truncate">
          {t("notetypes.title")}
        </StudioSectionTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenNew}
          className="min-h-11 shrink-0 gap-1 rounded-[10px] px-2 text-xs font-medium text-foreground lg:h-8 lg:min-h-0"
        >
          <Plus className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t("notetypes.studio.newButton")}</span>
        </Button>
      </div>

      <NotetypeListContent
        items={items}
        selectedId={selectedId}
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
        onSelect={onSelect}
        onOpenNew={onOpenNew}
        showNewFooter={false}
      />
    </aside>
  );
}
