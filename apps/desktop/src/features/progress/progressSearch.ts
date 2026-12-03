import type { Style } from "@/stores/style";

export const CORE_PROGRESS_TABS = ["today", "week", "month", "all"] as const;
export const PROGRESS_TABS = [
  "today",
  "week",
  "month",
  "all",
  "wardrobe",
  "stable",
  "transcript",
] as const;
export type ProgressTab = (typeof PROGRESS_TABS)[number];

export const WARDROBE_SUB_TABS = ["equipment", "appearance", "paths"] as const;
export type WardrobeSubTab = (typeof WARDROBE_SUB_TABS)[number];

export function visibleTabsForStyle(style: Style): readonly ProgressTab[] {
  if (style === "game") {
    return [...CORE_PROGRESS_TABS, "wardrobe", "stable"];
  }
  if (style === "scholar") {
    return [...CORE_PROGRESS_TABS, "transcript"];
  }
  return CORE_PROGRESS_TABS;
}

export const PROGRESS_HORIZONS = ["3m", "1y", "all"] as const;
export type ProgressHorizon = (typeof PROGRESS_HORIZONS)[number];

export type LegacyStatsRange = "7d" | "1m" | "3m" | "1y" | "all";
export const STATS_RANGES = ["7d", "1m", "3m", "1y", "all"] as const;

export interface ProgressSearch {
  tab?: ProgressTab;
  horizon?: ProgressHorizon;
  deck?: number;
  sub?: WardrobeSubTab;
}

export interface LegacyStatsSearch {
  deck?: number;
  range?: LegacyStatsRange;
}

export interface LegacyDeckOnlySearch {
  deck?: number;
}

export function parseDeckParam(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && /^\d+$/.test(raw)) return Number(raw);
  return undefined;
}

export function validateProgressSearch(search: Record<string, unknown>): ProgressSearch {
  const rawSub = search.sub === "wardrobe" ? "equipment" : search.sub;
  return {
    tab: PROGRESS_TABS.includes(search.tab as ProgressTab)
      ? (search.tab as ProgressTab)
      : undefined,
    horizon: PROGRESS_HORIZONS.includes(search.horizon as ProgressHorizon)
      ? (search.horizon as ProgressHorizon)
      : undefined,
    deck: parseDeckParam(search.deck),
    sub: WARDROBE_SUB_TABS.includes(rawSub as WardrobeSubTab)
      ? (rawSub as WardrobeSubTab)
      : undefined,
  };
}

export function validateLegacyStatsSearch(search: Record<string, unknown>): LegacyStatsSearch {
  return {
    deck: parseDeckParam(search.deck),
    range: STATS_RANGES.includes(search.range as LegacyStatsRange)
      ? (search.range as LegacyStatsRange)
      : undefined,
  };
}

export function validateLegacyDeckOnlySearch(
  search: Record<string, unknown>,
): LegacyDeckOnlySearch {
  return {
    deck: parseDeckParam(search.deck),
  };
}

/** Map legacy `/stats` search params to `/progress` search params (`PROG3-ROUTE`). */
export function statsSearchToProgressSearch(search: LegacyStatsSearch): ProgressSearch {
  const deck = search.deck;
  switch (search.range) {
    case "7d":
      return { tab: "week", ...(deck !== undefined ? { deck } : {}) };
    case "1m":
      return { tab: "month", ...(deck !== undefined ? { deck } : {}) };
    case "3m":
    case "1y":
    case "all":
      return {
        tab: "all",
        horizon: search.range,
        ...(deck !== undefined ? { deck } : {}),
      };
    default:
      return { tab: "all", ...(deck !== undefined ? { deck } : {}) };
  }
}

/** Resolve Browse "Back to Progress" search params from either new or legacy return params. */
export function browseBackToProgressSearch(search: {
  backDeck?: number;
  backRange?: LegacyStatsRange;
  backTab?: ProgressTab;
  backHorizon?: ProgressHorizon;
}): ProgressSearch {
  if (search.backTab) {
    return {
      tab: search.backTab,
      ...(search.backHorizon !== undefined ? { horizon: search.backHorizon } : {}),
      ...(search.backDeck !== undefined ? { deck: search.backDeck } : {}),
    };
  }
  return statsSearchToProgressSearch({
    deck: search.backDeck,
    range: search.backRange,
  });
}

export interface LegacyCharacterSearch {
  tab?: string;
}

export function validateLegacyCharacterSearch(
  search: Record<string, unknown>,
): LegacyCharacterSearch {
  return {
    tab:
      typeof search.tab === "string" && search.tab.trim().length > 0
        ? search.tab.trim()
        : undefined,
  };
}

/** Map legacy `/character?tab=` to `/progress` target for Game and Scholar styles (`PROG4-ROUTE`). */
export function characterTabToProgressRedirect(
  tab: string | undefined,
  style: Exclude<Style, "default">,
): { search: ProgressSearch; hash?: string } {
  if (tab === "achievements") {
    return { search: { tab: "all" }, hash: "achievements" };
  }
  if (style === "scholar") {
    return { search: { tab: "transcript" }, hash: "portrait" };
  }
  if (tab === "stable") {
    return { search: { tab: "stable" } };
  }
  if (tab === "appearance") {
    return { search: { tab: "wardrobe", sub: "appearance" } };
  }
  if (tab === "paths") {
    return { search: { tab: "wardrobe", sub: "paths" } };
  }
  return { search: { tab: "wardrobe" } };
}
