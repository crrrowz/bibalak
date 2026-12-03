import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type {
  DeckSummary,
  MotivationStateDto,
  ProgressSummaryDto,
  ProgressWindowDto,
} from "@bibalak/ipc-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ipcModule from "@/lib/ipc";
import { setLocale } from "@/lib/i18n";
import { useStyle } from "@/stores/style";
import { ProgressHub, type ProgressHubProps } from "./ProgressHub";

vi.mock("@/lib/platform", () => ({
  platform: {
    isAvailable: () => true,
    invoke: vi.fn(),
    listen: vi.fn(() => () => {}),
  },
}));

const DECKS: DeckSummary[] = [
  {
    id: 1,
    name: "Default",
    parent_id: null,
    new_count: 5,
    learning_count: 0,
    review_count: 10,
    is_filtered: false,
    collapsed: false,
  },
  {
    id: 2,
    name: "Classical Music Themes",
    parent_id: null,
    new_count: 12,
    learning_count: 3,
    review_count: 25,
    is_filtered: false,
    collapsed: false,
  },
  {
    id: 9,
    name: "Filtered Cram",
    parent_id: null,
    new_count: 0,
    learning_count: 0,
    review_count: 4,
    is_filtered: true,
    collapsed: false,
  },
];

const PROGRESS_SUMMARY: ProgressSummaryDto = {
  level: 4,
  xp_into_level: 120,
  xp_to_next_level: 250,
  total_xp: 570,
  gold_cents: 4750,
  today_xp: 45,
  today_gold_cents: 375,
  tasks_rewarded_today: 2,
  task_reward_daily_cap: 10,
};

const MOTIVATION: MotivationStateDto = {
  daily_goal_xp: 10,
  today_xp: 45,
  goal_met_today: true,
  current_streak: 14,
  best_streak: 21,
  studied_today: true,
  next_milestone: 30,
  today_day_index: 365,
  today_date: "2026-11-29",
  days_remaining_in_week: 3,
  daily_quests: [
    {
      id: "reviews_15",
      kind: "daily",
      metric: "reviews",
      progress: 15,
      target: 15,
      completed: true,
      reward_gold_cents: 200,
    },
    {
      id: "new_5",
      kind: "daily",
      metric: "new_cards",
      progress: 5,
      target: 5,
      completed: true,
      reward_gold_cents: 200,
    },
    {
      id: "tasks_2",
      kind: "daily",
      metric: "tasks",
      progress: 1,
      target: 2,
      completed: false,
      reward_gold_cents: 200,
    },
  ],
  weekly_quest: {
    id: "w_reviews_150",
    kind: "weekly",
    metric: "reviews",
    progress: 92,
    target: 150,
    completed: false,
    reward_gold_cents: 1000,
  },
  monthly_badge: {
    month_key: "2026-11",
    completed_daily_quests: 14,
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

const WINDOW_DTO: ProgressWindowDto = {
  today: {
    day_index: 365,
    date: "2026-11-29",
    reviews: 15,
    passed_reviews: 13,
    accuracy_pct: 86.7,
    time_ms: 384_000,
    new_cards_learned: 5,
    tasks_completed: 2,
    habits_completed: 1,
    xp_reviews: 15,
    xp_tasks: 20,
    xp_habits: 10,
    answer_buttons: [2, 2, 9, 2],
  },
  week_start_day: 362,
  week_end_day: 368,
  week_days: [],
  week_reviews: 92,
  week_accuracy_pct: 89,
  week_time_ms: 2_376_000,
  week_new_cards: 24,
  week_active_days: 4,
};

function renderHub(overrides?: Partial<ProgressHubProps>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: ProgressHubProps = {
    tab: "today",
    horizon: "all",
    deckId: null,
    onTabChange: vi.fn(),
    onHorizonChange: vi.fn(),
    onDeckChange: vi.fn(),
    onDrillToBrowse: vi.fn(),
    ...overrides,
  };
  return {
    props,
    ...render(
      <QueryClientProvider client={qc}>
        <ProgressHub {...props} />
      </QueryClientProvider>,
    ),
  };
}

describe("PROG3-NAV: ProgressHub header, tabs, keyboard nav, and summary strip", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
    vi.spyOn(ipcModule.ipc, "listDecks").mockResolvedValue(DECKS);
    vi.spyOn(ipcModule.ipc, "progressSummary").mockResolvedValue(PROGRESS_SUMMARY);
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(MOTIVATION);
    vi.spyOn(ipcModule.ipc, "getProgressWindow").mockResolvedValue(WINDOW_DTO);
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue({
      today: 365,
      today_date: "2026-11-29",
      dates: {},
      total_reviews: 15,
      studied_days: 1,
      retention_pct: 87,
      retention_goal_pct: 90,
      total_time_ms: 384_000,
      new_count: 12,
      learning_count: 3,
      young_count: 50,
      mature_count: 100,
      suspended_count: 0,
      reviews: [],
      forecast: [],
      backlog_count: 0,
      day0_ms: 0,
      retention_weekly: [],
      answer_buttons: { learning: [0, 0, 0, 0], young: [0, 0, 0, 0], mature: [0, 0, 0, 0] },
      hourly: [],
      fsrs: {
        card_count: 0,
        stability_buckets: [],
        difficulty_buckets: [],
        avg_retrievability: null,
      },
      deck_stats: [],
      coach: {
        leech_count: 0,
        leech_card_ids: [],
        leech_weekly_minutes: 0,
        overdue_count: 0,
        suggested_daily_reviews: 0,
      },
    });
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
  });

  it("renders a single Progress heading, deck Select without filtered decks or double chevron, and 4 tabs", async () => {
    renderHub();

    expect(screen.getAllByRole("heading", { name: "Progress" })).toHaveLength(1);

    const deckSelect = await screen.findByRole("combobox", { name: /All decks/i });
    expect(deckSelect).toHaveAttribute("data-styled-select", "true");
    expect(screen.getByRole("option", { name: "All decks" })).toBeInTheDocument();
    expect(
      await screen.findByRole("option", { name: "Classical Music Themes" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Filtered Cram" })).not.toBeInTheDocument();
    expect(deckSelect.textContent).not.toContain("▼");

    const tablist = screen.getByRole("tablist");
    expect(tablist).toBeInTheDocument();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((el) => el.textContent)).toEqual(["Today", "Week", "Month", "All time"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveAttribute("tabindex", "0");
    expect(tabs[1]).toHaveAttribute("aria-selected", "false");
    expect(tabs[1]).toHaveAttribute("tabindex", "-1");

    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveAttribute("aria-labelledby", tabs[0]!.id);
  });

  it("supports LTR and RTL arrow keys, Home, and End across tabs", () => {
    const onTabChange = vi.fn();
    renderHub({ tab: "today", onTabChange });

    const tabs = screen.getAllByRole("tab");
    tabs[0]!.focus();

    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenLastCalledWith("week");

    fireEvent.keyDown(tabs[0]!, { key: "ArrowLeft" });
    expect(onTabChange).toHaveBeenLastCalledWith("all");

    fireEvent.keyDown(tabs[0]!, { key: "End" });
    expect(onTabChange).toHaveBeenLastCalledWith("all");

    fireEvent.keyDown(tabs[2]!, { key: "Home" });
    expect(onTabChange).toHaveBeenLastCalledWith("today");

    // Flip in RTL
    setLocale("ar");
    document.documentElement.dir = "rtl";
    fireEvent.keyDown(tabs[0]!, { key: "ArrowLeft" });
    expect(onTabChange).toHaveBeenLastCalledWith("week");

    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenLastCalledWith("all");
  });

  it("shows quiet Hub Summary Strip in Default (no gold) and hides ProgressPanel in Game/Scholar", async () => {
    const { rerender } = renderHub();

    const strip = await screen.findByTestId("hub-summary-strip");
    expect(strip).toHaveTextContent("Level 4");
    expect(strip).toHaveTextContent("570 XP");
    expect(strip).toHaveTextContent("14 days");
    expect(strip).not.toHaveTextContent(/gold/i);
    expect(strip.querySelector("[role='progressbar']")).not.toBeNull();
    expect(screen.queryByText("Study progress")).not.toBeInTheDocument();

    useStyle.getState().setStyle("game");
    rerender(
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
    expect(screen.queryByTestId("hub-summary-strip")).not.toBeInTheDocument();

    useStyle.getState().setStyle("scholar");
    rerender(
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
    expect(screen.queryByTestId("hub-summary-strip")).not.toBeInTheDocument();
  });

  it("labels collection-wide items with All decks caption when a specific deck is picked", async () => {
    renderHub({ deckId: 2 });

    const strip = await screen.findByTestId("hub-summary-strip");
    expect(strip).toHaveTextContent("All decks");
  });
});
