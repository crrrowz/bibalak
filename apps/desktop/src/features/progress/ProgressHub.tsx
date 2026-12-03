import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck } from "lucide-react";
import { LevelIcon, XpIcon } from "@/components/icons/progress";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useMotivationState } from "@/features/motivation/useMotivation";
import { TodayTab } from "./TodayTab";

const WeekTab = lazy(() => import("./WeekTab").then((m) => ({ default: m.WeekTab })));
const MonthTab = lazy(() => import("./MonthTab").then((m) => ({ default: m.MonthTab })));
const AllTimeTab = lazy(() => import("./AllTimeTab").then((m) => ({ default: m.AllTimeTab })));
const WardrobeTab = lazy(() => import("./WardrobeTab").then((m) => ({ default: m.WardrobeTab })));
const StableTab = lazy(() => import("./StableTab").then((m) => ({ default: m.StableTab })));
const TranscriptTab = lazy(() =>
  import("./TranscriptTab").then((m) => ({ default: m.TranscriptTab })),
);
import { formatNumber, t, tn } from "@/lib/i18n";
import { ipc, isTauri } from "@/lib/ipc";
import { useReducedMotion } from "@/lib/motion";
import { queryKeys } from "@/lib/queryKeys";
import { useOptionalNavigate } from "@/lib/useOptionalNavigate";
import { cn } from "@/lib/utils";
import type { LocaleKey } from "@/locales/en";
import { useStyle } from "@/stores/style";
import {
  visibleTabsForStyle,
  type ProgressHorizon,
  type ProgressTab,
  type WardrobeSubTab,
} from "./progressSearch";
import { useProgressSummary } from "./useProgressSummary";

const TAB_LABELS: Record<ProgressTab, LocaleKey> = {
  today: "progress.hub.tab.today",
  week: "progress.hub.tab.week",
  month: "progress.hub.tab.month",
  all: "progress.hub.tab.all",
  wardrobe: "game.character.tabWardrobe",
  stable: "game.depth.stable.title",
  transcript: "scholar.transcript.title",
};

function deckDepth(name: string): number {
  return name.split("::").length - 1;
}

function deckLeafName(name: string): string {
  const parts = name.split("::");
  return parts[parts.length - 1] ?? name;
}

export interface ProgressHubProps {
  tab: ProgressTab;
  horizon: ProgressHorizon;
  deckId: number | null;
  sub?: WardrobeSubTab;
  onTabChange: (tab: ProgressTab) => void;
  onHorizonChange: (horizon: ProgressHorizon) => void;
  onDeckChange: (deckId: number | null) => void;
  onSubChange?: (sub: WardrobeSubTab) => void;
  onDrillToBrowse: (query: string) => void;
}

function StyleGateCard({ noteKey }: { noteKey: LocaleKey }) {
  const navigate = useOptionalNavigate();
  const openAppearanceSettings = () => {
    try {
      sessionStorage.setItem("keepsake-settings-category", "general");
    } catch {
      // ignore sessionStorage failures
    }
    navigate?.("/settings");
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5">
      <p className="text-sm text-foreground">{t(noteKey)}</p>
      <Button type="button" size="sm" onClick={openAppearanceSettings}>
        {t("scholar.transcript.openAppearance")}
      </Button>
    </div>
  );
}

/**
 * Shared Progress Hub content (reused by desktop route and mobile):
 * single Progress header with deck scope selector, accessible style-aware tab bar
 * (`Today · Week · Month · All time`, plus `Wardrobe · Stable` in Game and
 * `Transcript` in Scholar), quiet Default-style summary strip (omitted in
 * Game/Scholar because StyleHud is pinned above `<main>`), and per-tab panels.
 */
export function ProgressHub({
  tab,
  horizon,
  deckId,
  sub: subProp,
  onTabChange,
  onHorizonChange,
  onDeckChange,
  onSubChange,
  onDrillToBrowse,
}: ProgressHubProps) {
  const tauri = isTauri();
  const style = useStyle((s) => s.style);
  const reducedMotion = Boolean(useReducedMotion());
  const tabRefs = useRef<Partial<Record<ProgressTab, HTMLButtonElement | null>>>({});
  const [localSub, setLocalSub] = useState<WardrobeSubTab>("equipment");
  const sub = subProp ?? localSub;
  const handleSubChange = (nextSub: WardrobeSubTab) => {
    setLocalSub(nextSub);
    onSubChange?.(nextSub);
  };
  const visibleTabs = useMemo(() => visibleTabsForStyle(style), [style]);

  const decksQuery = useQuery({
    queryKey: queryKeys.decks,
    queryFn: ipc.listDecks,
    enabled: tauri,
  });
  const nonFilteredDecks = useMemo(
    () => (decksQuery.data ?? []).filter((d) => !d.is_filtered),
    [decksQuery.data],
  );

  const isDefault = style === "default";
  const summaryQuery = useProgressSummary(tauri && isDefault);
  const motivationQuery = useMotivationState(tauri);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const delta =
      e.key === "ArrowRight" ? (isRtl ? -1 : 1) : e.key === "ArrowLeft" ? (isRtl ? 1 : -1) : 0;

    let targetIndex: number | null = null;
    if (delta !== 0) {
      targetIndex = (index + delta + visibleTabs.length) % visibleTabs.length;
    } else if (e.key === "Home") {
      targetIndex = 0;
    } else if (e.key === "End") {
      targetIndex = visibleTabs.length - 1;
    }

    if (targetIndex !== null) {
      e.preventDefault();
      const targetTab = visibleTabs[targetIndex]!;
      onTabChange(targetTab);
      tabRefs.current[targetTab]?.focus();
    }
  };

  const summary = summaryQuery.data;
  const streak = motivationQuery.data?.current_streak ?? 0;
  const xpPct =
    summary && summary.xp_to_next_level > 0
      ? Math.min(100, Math.max(0, (summary.xp_into_level / summary.xp_to_next_level) * 100))
      : 0;

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        title={t("nav.progress")}
        actions={
          tauri ? (
            <Select
              aria-label={t("stats.allDecks")}
              containerClassName="w-auto min-w-[160px] max-w-[240px]"
              value={deckId ?? "all"}
              onChange={(e) =>
                onDeckChange(e.target.value === "all" ? null : Number(e.target.value))
              }
            >
              <option value="all">{t("stats.allDecks")}</option>
              {nonFilteredDecks.map((d) => (
                <option key={d.id} value={d.id}>
                  {"\u00a0\u00a0".repeat(deckDepth(d.name))}
                  {deckLeafName(d.name)}
                </option>
              ))}
            </Select>
          ) : null
        }
      />

      {/* Tab bar */}
      <div className="border-b border-border bg-background/80 px-4 sm:px-6 lg:px-8">
        <div
          role="tablist"
          aria-label={t("progress.hub.tabsAria")}
          className="mx-auto flex max-w-5xl items-center gap-1 overflow-x-auto scroll-px-4 py-1.5"
        >
          {visibleTabs.map((tabId, index) => {
            const selected = tab === tabId;
            return (
              <button
                key={tabId}
                ref={(el) => {
                  tabRefs.current[tabId] = el;
                }}
                id={`progress-tab-${tabId}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`progress-panel-${tabId}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTabChange(tabId)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={cn(
                  "inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-lg px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  reducedMotion ? "transition-none" : "transition-colors",
                  selected
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                {t(TAB_LABELS[tabId])}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-6 lg:p-8">
        <div
          role="tabpanel"
          id={`progress-panel-${tab}`}
          aria-labelledby={`progress-tab-${tab}`}
          className="mx-auto max-w-5xl space-y-6"
        >
          {/* Quiet Hub Summary Strip in Default style only (no gold) */}
          {isDefault && tauri && summary && (
            <section
              data-testid="hub-summary-strip"
              aria-label={t("progress.panel.title")}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card px-4 py-3"
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <LevelIcon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="tnum">
                    {t("progress.level", { level: formatNumber(summary.level) })}
                  </span>
                </div>

                <div className="flex min-w-[140px] max-w-xs flex-1 items-center gap-2.5">
                  <div
                    role="progressbar"
                    aria-label={t("progress.levelProgress")}
                    aria-valuemin={0}
                    aria-valuemax={summary.xp_to_next_level}
                    aria-valuenow={summary.xp_into_level}
                    className="h-2 flex-1 overflow-hidden rounded-full bg-secondary"
                  >
                    <div
                      className={cn(
                        "h-full rounded-full bg-primary",
                        reducedMotion
                          ? "transition-none"
                          : "transition-[width] duration-200 ease-out",
                      )}
                      style={{ width: `${xpPct}%` }}
                    />
                  </div>
                  <span className="tnum shrink-0 text-xs text-muted-foreground">
                    {t("progress.xpIntoNext", {
                      current: formatNumber(summary.xp_into_level),
                      next: formatNumber(summary.xp_to_next_level),
                    })}
                  </span>
                </div>

                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <XpIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="tnum">
                    {t("progress.totalXp", { xp: formatNumber(summary.total_xp) })}
                  </span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {deckId !== null && (
                  <span
                    data-testid="hub-summary-all-decks-caption"
                    className="rounded-md border border-border/70 bg-secondary/45 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                  >
                    {t("progress.hub.allDecksCaption")}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onTabChange("month")}
                  className={cn(
                    "inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-border/70 bg-secondary/40 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    reducedMotion ? "transition-none" : "transition-colors",
                  )}
                >
                  <CalendarCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="tnum">
                    {tn("motivation.streak.dayCount", streak, { count: formatNumber(streak) })}
                  </span>
                </button>
              </div>
            </section>
          )}

          {tab === "today" ? (
            <TodayTab
              deckId={deckId}
              decks={nonFilteredDecks}
              onClearDeck={() => onDeckChange(null)}
              onDrillToBrowse={onDrillToBrowse}
            />
          ) : (
            <Suspense
              fallback={
                <div data-testid="progress-tab-loading" className="space-y-4">
                  <div className="h-32 rounded-xl border border-border bg-card" />
                  <div className="h-56 rounded-xl border border-border bg-card" />
                </div>
              }
            >
              {tab === "week" ? (
                <WeekTab
                  deckId={deckId}
                  decks={nonFilteredDecks}
                  onClearDeck={() => onDeckChange(null)}
                  onViewAllTime={() => onTabChange("all")}
                  onDrillToBrowse={onDrillToBrowse}
                />
              ) : tab === "month" ? (
                <MonthTab
                  deckId={deckId}
                  decks={nonFilteredDecks}
                  onClearDeck={() => onDeckChange(null)}
                  onViewAllTime={() => onTabChange("all")}
                  onDrillToBrowse={onDrillToBrowse}
                />
              ) : tab === "all" ? (
                <AllTimeTab
                  deckId={deckId}
                  decks={nonFilteredDecks}
                  horizon={horizon}
                  onHorizonChange={onHorizonChange}
                  onDeckChange={onDeckChange}
                  onDrillToBrowse={onDrillToBrowse}
                />
              ) : tab === "wardrobe" ? (
                style === "game" ? (
                  <WardrobeTab sub={sub} onSubChange={handleSubChange} />
                ) : (
                  <StyleGateCard
                    noteKey={
                      style === "default"
                        ? "game.character.defaultStyleNote"
                        : "progress.style.gameOnlyNote"
                    }
                  />
                )
              ) : tab === "stable" ? (
                style === "game" ? (
                  <StableTab />
                ) : (
                  <StyleGateCard
                    noteKey={
                      style === "default"
                        ? "game.character.defaultStyleNote"
                        : "progress.style.gameOnlyNote"
                    }
                  />
                )
              ) : style === "scholar" ? (
                <TranscriptTab />
              ) : (
                <StyleGateCard noteKey="scholar.transcript.defaultStyleNote" />
              )}
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}
