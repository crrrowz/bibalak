import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  DeckSummary,
  MotivationStateDto,
  ProgressWindowDto,
  StatsDto,
  StreakCalendarDto,
  StudyDay,
} from "@bibalak/ipc-types";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { motivationMocks, resetMotivationPreviewMocks } from "@/dev/mocks/motivation";
import { setLocale } from "@/lib/i18n";
import * as ipcModule from "@/lib/ipc";
import { useStyle } from "@/stores/style";
import { MonthTab } from "./MonthTab";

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

function makeMotivation(overrides?: Partial<MotivationStateDto>): MotivationStateDto {
  return {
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
    daily_quests: [],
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
    earned_monthly_badges: [
      {
        month_key: "2026-10",
        quest_count_at_earn: 21,
        earned_at: Date.UTC(2026, 9, 28),
        seen: true,
      },
    ],
    comeback_offer: null,
    onboarding_completed: true,
    auto_frozen_day: null,
    ...overrides,
  };
}

function makeCalendar(overrides?: Partial<StreakCalendarDto>): StreakCalendarDto {
  return {
    year: 2026,
    month: 11,
    today_day_index: 365,
    today_date: "2026-11-29",
    daily_goal_xp: 10,
    current_streak: 14,
    best_streak: 21,
    studied_today: true,
    next_milestone: 30,
    milestones: [
      { target: 7, achieved: true },
      { target: 30, achieved: false },
      { target: 100, achieved: false },
      { target: 365, achieved: false },
    ],
    freeze_tokens_held: 2,
    freeze_token_cap: 3,
    can_freeze_day: null,
    days: [
      {
        day_index: 362,
        date: "2026-11-26",
        day_of_month: 26,
        is_future: false,
        studied: false,
        goal_met: false,
        frozen: true,
        xp: 0,
        reviews: 0,
        tasks_completed: 0,
        habits_completed: 0,
      },
      {
        day_index: 363,
        date: "2026-11-27",
        day_of_month: 27,
        is_future: false,
        studied: false,
        goal_met: false,
        frozen: false,
        xp: 0,
        reviews: 0,
        tasks_completed: 0,
        habits_completed: 0,
      },
      {
        day_index: 364,
        date: "2026-11-28",
        day_of_month: 28,
        is_future: false,
        studied: true,
        goal_met: true,
        frozen: false,
        xp: 140,
        reviews: 32,
        tasks_completed: 3,
        habits_completed: 2,
      },
      {
        day_index: 365,
        date: "2026-11-29",
        day_of_month: 29,
        is_future: false,
        studied: true,
        goal_met: true,
        frozen: false,
        xp: 45,
        reviews: 15,
        tasks_completed: 2,
        habits_completed: 1,
      },
    ],
    ...overrides,
  };
}

function makeStats30(overrides?: Partial<StatsDto>): StatsDto {
  return {
    today: 365,
    today_date: "2026-11-29",
    dates: {},
    total_reviews: 450,
    studied_days: 20,
    retention_pct: 89,
    retention_goal_pct: 90,
    total_time_ms: 9_000_000,
    new_count: 50,
    learning_count: 10,
    young_count: 120,
    mature_count: 300,
    suspended_count: 5,
    reviews: [{ day: 365, count: 15, date: "2026-11-29" }],
    forecast: Array.from({ length: 30 }, (_, i) => ({
      day: i,
      count: 12 + (i % 5),
      date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    })),
    backlog_count: 3,
    day0_ms: 0,
    retention_weekly: [
      { week_index: 49, young_total: 40, young_passed: 35, mature_total: 60, mature_passed: 56 },
      { week_index: 50, young_total: 45, young_passed: 40, mature_total: 70, mature_passed: 64 },
      { week_index: 51, young_total: 50, young_passed: 44, mature_total: 80, mature_passed: 74 },
      { week_index: 52, young_total: 48, young_passed: 43, mature_total: 76, mature_passed: 70 },
    ],
    answer_buttons: { learning: [2, 1, 10, 1], young: [5, 3, 40, 8], mature: [4, 2, 60, 10] },
    hourly: [{ hour: 16, total: 45, passed: 40 }],
    fsrs: {
      card_count: 420,
      stability_buckets: [],
      difficulty_buckets: [],
      avg_retrievability: 91,
    },
    deck_stats: [],
    coach: {
      leech_count: 0,
      leech_card_ids: [],
      leech_weekly_minutes: 0,
      overdue_count: 3,
      suggested_daily_reviews: 10,
    },
    ...overrides,
  };
}

const STUDY_DAYS: StudyDay[] = [
  {
    day: 365,
    date: "2026-11-29",
    reviews: 15,
    minutes: 6.4,
    deck_ids: [2],
    xp: 45,
    gold_cents: 375,
    tasks_completed: 2,
    habits_completed: 1,
  },
  {
    day: 364,
    date: "2026-11-28",
    reviews: 32,
    minutes: 14.2,
    deck_ids: [2],
    xp: 90,
    gold_cents: 800,
    tasks_completed: 3,
    habits_completed: 2,
  },
];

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
  week_days: [
    {
      day_index: 364,
      date: "2026-11-28",
      reviews: 32,
      passed_reviews: 29,
      time_ms: 852_000,
      new_cards_learned: 8,
      tasks_completed: 3,
      habits_completed: 2,
      xp: 140,
    },
    {
      day_index: 365,
      date: "2026-11-29",
      reviews: 15,
      passed_reviews: 13,
      time_ms: 384_000,
      new_cards_learned: 5,
      tasks_completed: 2,
      habits_completed: 1,
      xp: 45,
    },
  ],
  week_reviews: 47,
  week_accuracy_pct: 89.4,
  week_time_ms: 1_236_000,
  week_new_cards: 13,
  week_active_days: 2,
};

function renderMonth(deckId: number | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MonthTab
        deckId={deckId}
        decks={DECKS}
        onClearDeck={vi.fn()}
        onViewAllTime={vi.fn()}
        onDrillToBrowse={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe("PROG4-MONTH: MonthTab streak sync, freeze rules, monthly behind-the-numbers, and 30d trends", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    // Fixtures are dated 2026-11-29 and the tab falls back to the device
    // month before data loads, so pin the clock (Date only) to that day.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T12:00:00"));
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
    resetMotivationPreviewMocks();
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(makeMotivation());
    vi.spyOn(ipcModule.ipc, "getStreakCalendar").mockResolvedValue(makeCalendar());
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(makeStats30());
    vi.spyOn(ipcModule.ipc, "studyDays").mockResolvedValue(STUDY_DAYS);
    vi.spyOn(ipcModule.ipc, "getProgressWindow").mockResolvedValue(WINDOW_DTO);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
  });

  it("uses MotivationStateDto as single source of truth for streak summary and milestone sync", async () => {
    // Deliberately disagree on calendar payload to prove summary reads MotivationStateDto
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(
      makeMotivation({
        current_streak: 14,
        best_streak: 21,
        next_milestone: 30,
        studied_today: true,
      }),
    );
    vi.spyOn(ipcModule.ipc, "getStreakCalendar").mockResolvedValue(
      makeCalendar({
        current_streak: 3,
        best_streak: 5,
        next_milestone: 7,
        studied_today: false,
      }),
    );

    renderMonth();

    await screen.findByText("14 days");
    const view = screen.getByTestId("streak-view");
    expect(view).toHaveTextContent("14 days");
    expect(view).toHaveTextContent("21 days");
    expect(view).toHaveTextContent("Next milestone: 30 days");
    expect(view).toHaveTextContent("14 / 30 days");
    expect(view).toHaveTextContent("Active today");
  });

  it("applies freeze strip rules per style and hides Protect yesterday when yesterday was already studied", async () => {
    // Default with 0 tokens and can_freeze_day = null -> freeze strip hidden
    vi.spyOn(ipcModule.ipc, "getStreakCalendar").mockResolvedValue(
      makeCalendar({ freeze_tokens_held: 0, can_freeze_day: null }),
    );
    const { unmount } = renderMonth();
    await screen.findByTestId("streak-view");
    expect(screen.queryByTestId("streak-freeze-strip")).not.toBeInTheDocument();
    unmount();

    // Scholar with tokens held, and bogus can_freeze_day pointing at ALREADY studied day 364 -> strip shown without shop link AND without Protect yesterday
    useStyle.getState().setStyle("scholar");
    vi.spyOn(ipcModule.ipc, "getStreakCalendar").mockResolvedValue(
      makeCalendar({ freeze_tokens_held: 2, can_freeze_day: 364 }),
    );
    const { unmount: unmountScholar } = renderMonth();
    const strip = await screen.findByTestId("streak-freeze-strip");
    expect(strip).toBeInTheDocument();
    expect(strip).not.toHaveTextContent(/Visit Shop/i);
    expect(screen.queryByRole("button", { name: /Protect yesterday/i })).not.toBeInTheDocument();
    unmountScholar();

    // Game with 0 tokens -> freeze strip still shown (with Shop link)
    useStyle.getState().setStyle("game");
    vi.spyOn(ipcModule.ipc, "getStreakCalendar").mockResolvedValue(
      makeCalendar({ freeze_tokens_held: 0, can_freeze_day: null }),
    );
    renderMonth();
    const gameStrip = await screen.findByTestId("streak-freeze-strip");
    expect(gameStrip).toHaveTextContent(/Shop/i);
  });

  it("renders preview mock without Nov 28 studied + Protect yesterday contradiction and marks frozen day consistently across styles", () => {
    const getCal = motivationMocks.get_streak_calendar as (args?: {
      year?: number;
      month?: number;
    }) => StreakCalendarDto;

    useStyle.getState().setStyle("scholar");
    const scholarCal = getCal({ year: 2026, month: 11 });
    expect(scholarCal.can_freeze_day).toBeNull();
    const scholarFrozenDay = scholarCal.days.find(
      (d) => d.day_index === scholarCal.today_day_index - 3,
    );
    expect(scholarFrozenDay?.frozen).toBe(true);

    useStyle.getState().setStyle("game");
    const gameCal = getCal({ year: 2026, month: 11 });
    const gameFrozenDay = gameCal.days.find((d) => d.day_index === gameCal.today_day_index - 3);
    expect(gameFrozenDay?.frozen).toBe(true);
  });

  it("renders monthly milestone behind-the-numbers, Scholar wording, day-detail minutes/accuracy, and 30d trends", async () => {
    useStyle.getState().setStyle("scholar");
    renderMonth();

    const monthlySection = await screen.findByTestId("month-milestone-section");
    expect(monthlySection).toHaveTextContent("14 of 20 daily assignments");
    expect(monthlySection).toHaveTextContent("Distinctions earned");
    expect(monthlySection).toHaveTextContent("6 left this month");
    expect(monthlySection).toHaveTextContent("2 active days");

    // Day-detail footer shows minutes and accuracy when available for today
    const detail = screen.getByTestId("streak-day-detail");
    expect(detail).toHaveTextContent("6.4");
    expect(detail).toHaveTextContent("87%");

    // Clicking a missed day updates footer via keyboard/click and does not show fabricated accuracy
    const user = userEvent.setup();
    await user.click(screen.getByTestId("streak-day-27"));
    expect(within(detail).getByText("No activity")).toBeInTheDocument();
    expect(detail).not.toHaveTextContent(/accuracy/i);

    // 30-day trends section
    const trends = screen.getByTestId("month-trends-section");
    expect(trends).toHaveTextContent("Retention over time");
    expect(trends).toHaveTextContent("Forecast (next 30 days)");
  });

  it("hides gold chip on MonthlyBadgeCard in Default style and shows All decks caption when filtered", async () => {
    useStyle.getState().setStyle("default");
    renderMonth(2);

    const monthlySection = await screen.findByTestId("month-milestone-section");
    expect(within(monthlySection).queryByTestId("monthly-reward-chip")).not.toBeInTheDocument();
    expect(screen.getAllByText("All decks").length).toBeGreaterThanOrEqual(1);
  });
});
