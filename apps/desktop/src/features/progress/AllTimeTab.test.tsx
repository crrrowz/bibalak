import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  DeckSummary,
  GameDepthStateDto,
  MotivationStateDto,
  StatsDto,
} from "@bibalak/ipc-types";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mockGameDepthStarter } from "@/dev/mocks/gameDepth";
import { setLocale } from "@/lib/i18n";
import * as ipcModule from "@/lib/ipc";
import { useStyle } from "@/stores/style";
import { AllTimeTab, type AllTimeTabProps } from "./AllTimeTab";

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

function makeStats(overrides?: Partial<StatsDto>): StatsDto {
  return {
    today: 365,
    today_date: "2026-11-29",
    dates: {},
    total_reviews: 18_420,
    studied_days: 212,
    retention_pct: 89.4,
    retention_goal_pct: 90,
    total_time_ms: 312 * 3_600_000,
    new_count: 120,
    learning_count: 15,
    young_count: 400,
    mature_count: 900,
    suspended_count: 10,
    reviews: [{ day: 365, count: 15, date: "2026-11-29" }],
    forecast: Array.from({ length: 30 }, (_, i) => ({
      day: i,
      count: 15 + i,
      date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    })),
    backlog_count: 24,
    day0_ms: 0,
    retention_weekly: [
      { week_index: 50, young_total: 40, young_passed: 35, mature_total: 60, mature_passed: 56 },
      { week_index: 51, young_total: 45, young_passed: 40, mature_total: 70, mature_passed: 64 },
    ],
    answer_buttons: { learning: [4, 2, 20, 4], young: [10, 5, 80, 15], mature: [20, 10, 200, 30] },
    hourly: [{ hour: 16, total: 100, passed: 90 }],
    fsrs: {
      card_count: 1300,
      stability_buckets: [100, 200, 300, 350, 200, 100, 50],
      difficulty_buckets: [50, 150, 300, 400, 250, 100, 50],
      avg_retrievability: 91,
    },
    deck_stats: [
      {
        deck_id: 2,
        name: "Classical Music Themes",
        parent_id: null,
        total_cards: 1350,
        due_today: 28,
        new_count: 12,
        learning_count: 3,
        young_count: 400,
        mature_count: 900,
        suspended_count: 5,
        retention_pct: 89,
        reviews_7d: 180,
      },
      {
        deck_id: 9,
        name: "Filtered Cram",
        parent_id: null,
        total_cards: 4,
        due_today: 4,
        new_count: 0,
        learning_count: 0,
        young_count: 2,
        mature_count: 2,
        suspended_count: 0,
        retention_pct: 85,
        reviews_7d: 12,
      },
    ],
    coach: {
      leech_count: 3,
      leech_card_ids: [101, 102, 103],
      leech_weekly_minutes: 14,
      overdue_count: 24,
      suggested_daily_reviews: 45,
    },
    ...overrides,
  };
}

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
  earned_monthly_badges: [],
  comeback_offer: null,
  onboarding_completed: true,
  auto_frozen_day: null,
};

function renderAllTime(overrides?: Partial<AllTimeTabProps>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: AllTimeTabProps = {
    deckId: null,
    decks: DECKS,
    horizon: "all",
    onHorizonChange: vi.fn(),
    onDeckChange: vi.fn(),
    onDrillToBrowse: vi.fn(),
    ...overrides,
  };
  return {
    props,
    ...render(
      <QueryClientProvider client={qc}>
        <AllTimeTab {...props} />
      </QueryClientProvider>,
    ),
  };
}

describe("PROG4-ALL: AllTimeTab horizon toggle, deck click, YearHeatmap label, RTL legends, and style achievements", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReducedMotion = false;
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(makeStats());
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(MOTIVATION);
    vi.spyOn(ipcModule.ipc, "listDeckAlgorithms").mockResolvedValue([
      { deck_id: 1, algorithm: "sm2" },
      { deck_id: 2, algorithm: "fsrs" },
    ]);
    vi.spyOn(ipcModule.ipc, "aiGetConfig").mockResolvedValue({
      enabled: false,
      provider: "ollama",
      base_url: "http://localhost:11434",
      model: "llama3.1",
      has_api_key: false,
    });
    vi.spyOn(ipcModule.ipc, "getGameDepthState").mockResolvedValue(
      structuredClone(mockGameDepthStarter) as GameDepthStateDto,
    );
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
  });

  it("renders 3M · 1Y · All horizon pill (no 7d/1M), passes 90/365/null days, and labels YearHeatmap Last 52 weeks", async () => {
    const getStatsSpy = vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(makeStats());
    const user = userEvent.setup();
    const { props } = renderAllTime({ horizon: "all" });

    const group = await screen.findByRole("group", { name: /Time horizon/i });
    expect(within(group).getByRole("button", { name: "3M" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "1Y" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "All" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(group).queryByRole("button", { name: "7d" })).not.toBeInTheDocument();
    expect(within(group).queryByRole("button", { name: "1M" })).not.toBeInTheDocument();

    expect(getStatsSpy).toHaveBeenCalledWith(null, null);

    await user.click(within(group).getByRole("button", { name: "3M" }));
    expect(props.onHorizonChange).toHaveBeenCalledWith("3m");

    // Verify YearHeatmap panel says Last 52 weeks
    expect(screen.getByText(/Last 52 weeks/i)).toBeInTheDocument();
  });

  it("sets ?deck= when clicking a normal deck row and ignores filtered deck rows", async () => {
    const user = userEvent.setup();
    const { props } = renderAllTime();

    const deckBtn = await screen.findByRole("button", { name: "Classical Music Themes" });
    await user.click(deckBtn);
    expect(props.onDeckChange).toHaveBeenCalledWith(2);

    // Filtered deck row must not call onDeckChange
    (props.onDeckChange as ReturnType<typeof vi.fn>).mockClear();
    await user.click(screen.getByText("Filtered Cram"));
    expect(props.onDeckChange).not.toHaveBeenCalled();
  });

  it("renders achievements per style at #achievements and keeps Default milestones collapsed initially", async () => {
    const user = userEvent.setup();

    // Default style: quiet collapsible "Milestones (4 / 25)", collapsed initially
    useStyle.getState().setStyle("default");
    const { unmount } = renderAllTime();
    const achSection = await screen.findByTestId("alltime-achievements");
    expect(achSection).toHaveAttribute("id", "achievements");
    const toggle = await within(achSection).findByRole("button", {
      name: /Milestones \(4 \/ 25\)/i,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(achSection).queryByText("First Recall")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await within(achSection).findByText("First Recall")).toBeInTheDocument();
    unmount();

    // Scholar style: "Academic Milestones"
    useStyle.getState().setStyle("scholar");
    const { unmount: unmountScholar } = renderAllTime();
    expect(await screen.findByRole("heading", { name: "Academic Milestones" })).toBeInTheDocument();
    unmountScholar();

    // Game style: "Achievements"
    useStyle.getState().setStyle("game");
    renderAllTime();
    expect(await screen.findByRole("heading", { name: "Achievements" })).toBeInTheDocument();
  });

  it("renders brand-new empty state without chart canvases and keeps #achievements", async () => {
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(
      makeStats({
        total_reviews: 0,
        studied_days: 0,
        retention_pct: null,
        total_time_ms: 0,
        new_count: 0,
        learning_count: 0,
        young_count: 0,
        mature_count: 0,
        suspended_count: 0,
        reviews: [],
        forecast: [],
        backlog_count: 0,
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
      }),
    );

    renderAllTime({ decks: [] });

    expect(
      await screen.findByText(/No study history yet — complete your first review session/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Go to Decks/i })).toBeInTheDocument();
    expect(screen.queryByText("Review activity")).not.toBeInTheDocument();
    expect(screen.getByTestId("alltime-achievements")).toBeInTheDocument();
  });
});
