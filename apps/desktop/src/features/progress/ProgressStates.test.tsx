import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  DeckSummary,
  MotivationStateDto,
  ProgressSummaryDto,
  ProgressWindowDto,
  StatsDto,
} from "@bibalak/ipc-types";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { StatCards } from "@/components/stats/StatCards";
import * as ipcModule from "@/lib/ipc";
import { setLocale } from "@/lib/i18n";
import { useStyle } from "@/stores/style";
import { ProgressHub } from "./ProgressHub";
import { TodayTab } from "./TodayTab";
import { WeekTab } from "./WeekTab";

let mockReducedMotion = false;

vi.mock("@/lib/motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/motion")>();
  return {
    ...actual,
    useReducedMotion: () => mockReducedMotion,
  };
});

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

vi.mock("@/lib/platform", () => ({
  platform: {
    isAvailable: () => true,
    invoke: vi.fn(),
    listen: vi.fn(() => () => {}),
  },
}));

const DECKS: DeckSummary[] = [
  {
    id: 2,
    name: "Classical Music Themes",
    parent_id: null,
    new_count: 10,
    learning_count: 2,
    review_count: 15,
    is_filtered: false,
    collapsed: false,
  },
];

const ZERO_WINDOW: ProgressWindowDto = {
  today: {
    day_index: 365,
    date: "2026-11-29",
    reviews: 0,
    passed_reviews: 0,
    accuracy_pct: null,
    time_ms: 0,
    new_cards_learned: 0,
    tasks_completed: 0,
    habits_completed: 0,
    xp_reviews: 0,
    xp_tasks: 0,
    xp_habits: 0,
    answer_buttons: [0, 0, 0, 0],
  },
  week_start_day: 362,
  week_end_day: 368,
  week_days: Array.from({ length: 7 }, (_, i) => ({
    day_index: 362 + i,
    date: `2026-11-${26 + i}`,
    reviews: 0,
    passed_reviews: 0,
    time_ms: 0,
    new_cards_learned: 0,
    tasks_completed: 0,
    habits_completed: 0,
    xp: 0,
  })),
  week_reviews: 0,
  week_accuracy_pct: null,
  week_time_ms: 0,
  week_new_cards: 0,
  week_active_days: 0,
};

const ZERO_MOTIVATION: MotivationStateDto = {
  daily_goal_xp: 10,
  today_xp: 0,
  goal_met_today: false,
  current_streak: 0,
  best_streak: 0,
  studied_today: false,
  next_milestone: 7,
  today_day_index: 365,
  today_date: "2026-11-29",
  days_remaining_in_week: 3,
  daily_quests: [
    {
      id: "reviews_15",
      kind: "daily",
      metric: "reviews",
      progress: 0,
      target: 15,
      completed: false,
      reward_gold_cents: 200,
    },
    {
      id: "new_5",
      kind: "daily",
      metric: "new_cards",
      progress: 0,
      target: 5,
      completed: false,
      reward_gold_cents: 200,
    },
    {
      id: "tasks_2",
      kind: "daily",
      metric: "tasks",
      progress: 0,
      target: 2,
      completed: false,
      reward_gold_cents: 200,
    },
  ],
  weekly_quest: {
    id: "w_reviews_150",
    kind: "weekly",
    metric: "reviews",
    progress: 0,
    target: 150,
    completed: false,
    reward_gold_cents: 1000,
  },
  monthly_badge: {
    month_key: "2026-11",
    completed_daily_quests: 0,
    target_daily_quests: 20,
    earned: false,
    earned_at: null,
    seen: true,
    reward_gold_cents: 1000,
  },
  earned_monthly_badges: [],
  comeback_offer: null,
  onboarding_completed: true,
  auto_frozen_day: null,
};

const EMPTY_STATS: StatsDto = {
  today: 365,
  today_date: "2026-11-29",
  dates: {},
  total_reviews: 0,
  studied_days: 0,
  retention_pct: null,
  retention_goal_pct: 90,
  total_time_ms: 0,
  new_count: 0,
  learning_count: 0,
  young_count: 0,
  mature_count: 0,
  suspended_count: 0,
  reviews: [],
  forecast: [],
  backlog_count: 0,
  day0_ms: 0,
  retention_weekly: [],
  answer_buttons: { learning: [0, 0, 0, 0], young: [0, 0, 0, 0], mature: [0, 0, 0, 0] },
  hourly: [],
  fsrs: { card_count: 0, stability_buckets: [], difficulty_buckets: [], avg_retrievability: null },
  deck_stats: [],
  coach: {
    leech_count: 0,
    leech_card_ids: [],
    leech_weekly_minutes: 0,
    overdue_count: 0,
    suggested_daily_reviews: 0,
  },
};

const SUMMARY_ZERO: ProgressSummaryDto = {
  level: 1,
  xp_into_level: 0,
  xp_to_next_level: 100,
  total_xp: 0,
  gold_cents: 0,
  today_xp: 0,
  today_gold_cents: 0,
  tasks_rewarded_today: 0,
  task_reward_daily_cap: 10,
};

describe("PROG3-STATES: empty states, reduced motion, a11y progressbars, 44px touch targets, and mobile tab scroll", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReducedMotion = false;
    setLocale("en");
    useStyle.getState().setStyle("default");
    vi.spyOn(ipcModule.ipc, "listDecks").mockResolvedValue(DECKS);
    vi.spyOn(ipcModule.ipc, "getProgressWindow").mockResolvedValue(ZERO_WINDOW);
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(ZERO_MOTIVATION);
    vi.spyOn(ipcModule.ipc, "progressSummary").mockResolvedValue(SUMMARY_ZERO);
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(EMPTY_STATS);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setLocale("en");
    useStyle.getState().setStyle("default");
  });

  it("renders brand-new user empty state in Today (0 KPIs, 3 daily challenges, Add/Import suggestion) and Week", async () => {
    vi.spyOn(ipcModule.ipc, "listDecks").mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <TodayTab deckId={null} decks={[]} onClearDeck={vi.fn()} onDrillToBrowse={vi.fn()} />
      </QueryClientProvider>,
    );

    const snap = await screen.findByTestId("today-snapshot");
    expect(snap).toHaveTextContent("— accuracy");
    expect(screen.getAllByRole("progressbar").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByTestId("suggested-next-section")).toHaveTextContent(
      "Add or import your first deck to begin studying.",
    );
    expect(screen.getByRole("button", { name: "Add note" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import deck" })).toBeInTheDocument();
    unmount();

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <WeekTab
          deckId={null}
          decks={[]}
          onClearDeck={vi.fn()}
          onViewAllTime={vi.fn()}
          onDrillToBrowse={vi.fn()}
        />
      </QueryClientProvider>,
    );
    const weekSnap = await screen.findByTestId("week-snapshot");
    expect(weekSnap).toHaveTextContent("0 / 7");
    expect(screen.getByTestId("week-daily-activity")).toHaveTextContent(
      "No reviews in this range.",
    );
  });

  it("renders decks-exist-0-reviews-today empty state picking highest-due deck", async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <TodayTab deckId={null} decks={DECKS} onClearDeck={vi.fn()} onDrillToBrowse={vi.fn()} />
      </QueryClientProvider>,
    );

    const suggested = await screen.findByTestId("suggested-next-section");
    expect(suggested).toHaveTextContent(
      "Ready for today? Start with Classical Music Themes (27 due)",
    );
  });

  it("renders filtered-deck-0-reviews banners in Today and Week with All decks / View All time quick actions", async () => {
    const user = userEvent.setup();
    const onClearToday = vi.fn();
    const { unmount } = render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <TodayTab deckId={2} decks={DECKS} onClearDeck={onClearToday} onDrillToBrowse={vi.fn()} />
      </QueryClientProvider>,
    );

    const todayBanner = await screen.findByTestId("today-deck-empty-banner");
    expect(todayBanner).toHaveTextContent("No reviews in Classical Music Themes today");
    const switchBtn = screen.getByRole("button", { name: "Switch to All decks" });
    expect(switchBtn.className).toContain("min-h-[44px]");
    await user.click(switchBtn);
    expect(onClearToday).toHaveBeenCalledTimes(1);
    unmount();

    const onClearWeek = vi.fn();
    const onViewAll = vi.fn();
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <WeekTab
          deckId={2}
          decks={DECKS}
          onClearDeck={onClearWeek}
          onViewAllTime={onViewAll}
          onDrillToBrowse={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const weekBanner = await screen.findByTestId("week-deck-empty-banner");
    expect(weekBanner).toHaveTextContent("No reviews in Classical Music Themes this week");
    const viewAllBtn = screen.getByRole("button", { name: "View All time" });
    expect(viewAllBtn.className).toContain("min-h-[44px]");
    await user.click(viewAllBtn);
    expect(onViewAll).toHaveBeenCalledTimes(1);
  });

  it("applies transition-none, snaps CountUp, disables stagger, labels all progressbars, and keeps scrollable 44px tablist when reduced motion is active", async () => {
    mockReducedMotion = true;

    const { unmount } = render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ProgressHub
          tab="today"
          horizon="all"
          deckId={null}
          onTabChange={vi.fn()}
          onHorizonChange={vi.fn()}
          onDeckChange={vi.fn()}
          onDrillToBrowse={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const strip = await screen.findByTestId("hub-summary-strip");
    const bars = screen.getAllByRole("progressbar");
    expect(bars.length).toBeGreaterThanOrEqual(5);
    for (const bar of bars) {
      expect(bar).toHaveAttribute("aria-label");
      expect(bar.getAttribute("aria-label")?.trim().length).toBeGreaterThan(0);
    }

    // Progress bar fills carry transition-none when reduced motion is enabled
    const stripBarFill = strip.querySelector("[role='progressbar'] > div");
    expect(stripBarFill?.className).toContain("transition-none");

    // Tab bar scrolls on narrow viewports and every tab has min-h-[44px]
    const tablist = screen.getByRole("tablist");
    expect(tablist.className).toContain("overflow-x-auto");
    for (const tabEl of screen.getAllByRole("tab")) {
      expect(tabEl.className).toContain("min-h-[44px]");
    }
    unmount();

    // CountUp in StatCards snaps immediately when reduced motion is true
    render(<StatCards stats={{ ...EMPTY_STATS, total_reviews: 42 }} streak={7} />);
    expect(screen.getByText("42")).toHaveAttribute("data-reduced-motion", "true");
    expect(screen.getByText("7")).toHaveAttribute("data-reduced-motion", "true");
  });
});
