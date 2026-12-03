import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type {
  DeckSummary,
  MotivationStateDto,
  ProgressSummaryDto,
  ProgressWindowDto,
  StatsDto,
} from "@bibalak/ipc-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ipcModule from "@/lib/ipc";
import { setLocale } from "@/lib/i18n";
import { useStyle } from "@/stores/style";
import { TodayTab } from "./TodayTab";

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
    new_count: 12,
    learning_count: 3,
    review_count: 25,
    is_filtered: false,
    collapsed: false,
  },
];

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
    accuracy_pct: 87,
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

const SUMMARY_DTO: ProgressSummaryDto = {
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

const STATS_TODAY: StatsDto = {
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
  reviews: [{ day: 365, count: 15, date: "2026-11-29" }],
  forecast: [],
  backlog_count: 24,
  day0_ms: 0,
  retention_weekly: [],
  answer_buttons: { learning: [1, 1, 3, 0], young: [1, 1, 4, 1], mature: [0, 0, 2, 1] },
  hourly: [{ hour: 16, total: 15, passed: 13 }],
  fsrs: { card_count: 150, stability_buckets: [], difficulty_buckets: [], avg_retrievability: 90 },
  deck_stats: [],
  coach: {
    leech_count: 0,
    leech_card_ids: [],
    leech_weekly_minutes: 0,
    overdue_count: 24,
    suggested_daily_reviews: 45,
  },
};

function renderToday(deckId: number | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TodayTab deckId={deckId} decks={DECKS} onClearDeck={vi.fn()} onDrillToBrowse={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("PROG3-TODAY: TodayTab snapshot, QuestCard behind-the-numbers, overlap fix, and Default gold hiding", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setLocale("en");
    useStyle.getState().setStyle("default");
    vi.spyOn(ipcModule.ipc, "getProgressWindow").mockResolvedValue(WINDOW_DTO);
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(MOTIVATION);
    vi.spyOn(ipcModule.ipc, "progressSummary").mockResolvedValue(SUMMARY_DTO);
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(STATS_TODAY);
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    useStyle.getState().setStyle("default");
  });

  it("renders Today snapshot KPIs from ProgressWindowDto.today, behind-the-numbers strips, and hides gold in Default", async () => {
    renderToday();

    const snap = await screen.findByTestId("today-snapshot");
    expect(snap).toHaveTextContent("45 / 10 XP");
    expect(snap).toHaveTextContent("15");
    expect(snap).toHaveTextContent("87%");
    expect(snap).toHaveTextContent("6.4");
    expect(snap).toHaveTextContent("25.6");
    expect(snap).toHaveTextContent("5");
    expect(snap).toHaveTextContent("Reviews +15 · Tasks +20 · Habits +10");
    expect(snap).toHaveTextContent("Tasks 2 of 10 cap");

    // Default style hides gold amounts on QuestCards
    expect(screen.queryByTestId("quest-reward-chip")).not.toBeInTheDocument();

    // Behind-the-numbers strips & quick action on incomplete tasks quest
    const behindStrips = screen.getAllByTestId("quest-behind-stats");
    expect(behindStrips).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: /Open Matrix/i }).length).toBeGreaterThanOrEqual(
      1,
    );

    // Suggested next card appears with overdue / closest challenge
    expect(await screen.findByTestId("suggested-next-section")).toBeInTheDocument();

    // Today's answer buttons breakdown
    expect(screen.getByTestId("today-answer-buttons")).toHaveTextContent("Good");
  });

  it("shows Scholar knowledge points with non-overlapping flex-wrap header and min-w-0 title", async () => {
    useStyle.getState().setStyle("scholar");
    renderToday();

    const chips = await screen.findAllByTestId("quest-reward-chip");
    expect(chips).toHaveLength(3);
    expect(chips[0]).toHaveTextContent("+2 knowledge points");

    const title = screen.getByRole("heading", { name: "Review 15 cards" });
    expect(title.className).toContain("min-w-0");
    expect(title.closest("article")?.firstElementChild?.className).toContain("flex-wrap");
  });

  it("labels collection-wide goal, XP split, and daily challenges with All decks caption when deckId is set", async () => {
    renderToday(2);

    const captions = await screen.findAllByText("All decks");
    expect(captions.length).toBeGreaterThanOrEqual(2);
  });

  it("renders behind-the-numbers strips for minutes, xp, and habits metrics and Arabic Scholar layout", async () => {
    setLocale("ar");
    document.documentElement.dir = "rtl";
    useStyle.getState().setStyle("scholar");
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue({
      ...MOTIVATION,
      daily_quests: [
        {
          id: "minutes_10",
          kind: "daily",
          metric: "minutes",
          progress: 6,
          target: 10,
          completed: false,
          reward_gold_cents: 200,
        },
        {
          id: "xp_30",
          kind: "daily",
          metric: "xp",
          progress: 45,
          target: 30,
          completed: true,
          reward_gold_cents: 200,
        },
        {
          id: "habits_1",
          kind: "daily",
          metric: "habits",
          progress: 0,
          target: 1,
          completed: false,
          reward_gold_cents: 200,
        },
      ],
    });

    renderToday();

    const strips = await screen.findAllByTestId("quest-behind-stats");
    expect(strips).toHaveLength(3);
    expect(strips[0]).toHaveTextContent("15");
    expect(strips[1]).toHaveTextContent("+15 XP");
    expect(strips[2]).toHaveTextContent("+10");
    expect(screen.getByRole("button", { name: "افتح العادات" })).toBeInTheDocument();
    document.documentElement.dir = "ltr";
  });
});
