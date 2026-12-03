import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type {
  GameDepthStateDto,
  GameStateDto,
  MotivationStateDto,
  ProgressSummaryDto,
  StatsDto,
  StreakCalendarDto,
} from "@bibalak/ipc-types";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as ipcModule from "@/lib/ipc";
import { setLocale } from "@/lib/i18n";
import { useStyle } from "@/stores/style";
import { AllTimeTab } from "./AllTimeTab";
import { MonthTab } from "./MonthTab";
import { ProgressHub } from "./ProgressHub";
import { StableTab } from "./StableTab";
import { WardrobeTab } from "./WardrobeTab";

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

const EMPTY_STATS: StatsDto = {
  reviews: [],
  forecast: [],
  backlog_count: 0,
  hourly: [],
  new_count: 0,
  learning_count: 0,
  young_count: 0,
  mature_count: 0,
  suspended_count: 0,
  total_reviews: 0,
  studied_days: 0,
  retention_pct: null,
  total_time_ms: 0,
  answer_buttons: {
    learning: [0, 0, 0, 0],
    young: [0, 0, 0, 0],
    mature: [0, 0, 0, 0],
  },
  today: 365,
  today_date: "2026-11-29",
  day0_ms: 1_760_000_000_000,
  dates: {},
  deck_stats: [],
  retention_weekly: [],
  retention_goal_pct: 90,
  fsrs: {
    card_count: 0,
    stability_buckets: [0, 0, 0, 0, 0, 0, 0],
    difficulty_buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    avg_retrievability: null,
  },
  coach: {
    overdue_count: 0,
    leech_count: 0,
    leech_card_ids: [],
    leech_weekly_minutes: 0,
    suggested_daily_reviews: 0,
  },
};

const BRAND_NEW_MOTIVATION: MotivationStateDto = {
  daily_goal_xp: 20,
  today_xp: 0,
  goal_met_today: false,
  current_streak: 0,
  best_streak: 0,
  studied_today: false,
  next_milestone: 7,
  today_day_index: 365,
  today_date: "2026-11-29",
  days_remaining_in_week: 1,
  daily_quests: [],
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
    seen: false,
    reward_gold_cents: 1000,
  },
  earned_monthly_badges: [],
  comeback_offer: null,
  onboarding_completed: true,
  auto_frozen_day: null,
};

const EMPTY_CALENDAR: StreakCalendarDto = {
  year: 2026,
  month: 11,
  today_day_index: 365,
  today_date: "2026-11-29",
  daily_goal_xp: 20,
  current_streak: 0,
  best_streak: 0,
  studied_today: false,
  next_milestone: 7,
  milestones: [
    { target: 7, achieved: false },
    { target: 30, achieved: false },
    { target: 100, achieved: false },
    { target: 365, achieved: false },
  ],
  freeze_tokens_held: 0,
  freeze_token_cap: 3,
  can_freeze_day: null,
  days: [
    {
      day_index: 365,
      date: "2026-11-29",
      day_of_month: 29,
      studied: false,
      goal_met: false,
      frozen: false,
      is_future: false,
      xp: 0,
      reviews: 0,
      tasks_completed: 0,
      habits_completed: 0,
    },
  ],
};

const STARTER_GAME: GameStateDto = {
  level: 1,
  xp_into_level: 0,
  xp_to_next_level: 100,
  total_xp: 0,
  earned_gold_cents: 0,
  spent_gold_cents: 0,
  available_gold_cents: 0,
  study_streak: 0,
  studied_today: false,
  freeze_tokens_held: 0,
  freeze_token_cap: 3,
  avatar: {
    body_tone: "tone_1",
    hair_style: "hair_1",
    hair_color: "black",
    starter_outfit: "tunic_slate",
    starter_accessory: "none",
  },
  equipped: [{ slot: "main_hand", item_key: "item_sword_bronze" }],
  owned_item_keys: [],
  catalog: [],
};

const EMPTY_DEPTH: GameDepthStateDto = {
  pets: [],
  active_pet_id: null,
  mounted: false,
  chosen_path: null,
  achievements: [],
  unseen_unlocks: [],
  backfill_applied: false,
} as never;

const SUMMARY: ProgressSummaryDto = {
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

describe("PROG4-CLEAN: lazy panels, no duplicate ProgressPanel, reduced motion, empty states", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setLocale("en");
    useStyle.getState().setStyle("default");
    mockReducedMotion = false;

    vi.spyOn(ipcModule.ipc, "listDecks").mockResolvedValue([]);
    vi.spyOn(ipcModule.ipc, "progressSummary").mockResolvedValue(SUMMARY);
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(BRAND_NEW_MOTIVATION);
    vi.spyOn(ipcModule.ipc, "getStreakCalendar").mockResolvedValue(EMPTY_CALENDAR);
    vi.spyOn(ipcModule.ipc, "getProgressWindow").mockResolvedValue({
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
      week_days: [],
      week_reviews: 0,
      week_accuracy_pct: null,
      week_time_ms: 0,
      week_new_cards: 0,
      week_active_days: 0,
    });
    vi.spyOn(ipcModule.ipc, "studyDays").mockResolvedValue([]);
    vi.spyOn(ipcModule.ipc, "progressHistory").mockResolvedValue([]);
    vi.spyOn(ipcModule.ipc, "progressByDeck").mockResolvedValue([]);
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(EMPTY_STATS);
    vi.spyOn(ipcModule.ipc, "aiGetConfig").mockResolvedValue({
      enabled: false,
      provider: "openai",
      model: "gpt-4o-mini",
      has_api_key: false,
      base_url: null,
    } as never);
    vi.spyOn(ipcModule.ipc, "getGameState").mockResolvedValue(STARTER_GAME);
    vi.spyOn(ipcModule.ipc, "getGameDepthState").mockResolvedValue(EMPTY_DEPTH);
    vi.spyOn(ipcModule.ipc, "listDeckAlgorithms").mockResolvedValue([]);
  });

  afterEach(() => {
    setLocale("en");
    useStyle.getState().setStyle("default");
    mockReducedMotion = false;
  });

  it("lazy-loads heavy chart and avatar tab panels inside ProgressHub", () => {
    const hubSrc = fs.readFileSync(path.resolve(__dirname, "ProgressHub.tsx"), "utf8");
    expect(hubSrc).toMatch(/lazy\(/);
    expect(hubSrc).not.toMatch(/^import\s+\{\s*AllTimeTab\s*\}/m);
    expect(hubSrc).not.toMatch(/^import\s+\{\s*MonthTab\s*\}/m);
    expect(hubSrc).not.toMatch(/^import\s+\{\s*WardrobeTab\s*\}/m);
    expect(hubSrc).not.toMatch(/^import\s+\{\s*StableTab\s*\}/m);
    expect(hubSrc).not.toMatch(/^import\s+\{\s*TranscriptTab\s*\}/m);
  });

  it("never renders duplicate ProgressPanel inside Game or Scholar ProgressHub tabs", async () => {
    for (const [style, tab] of [
      ["game", "month"],
      ["game", "all"],
      ["game", "wardrobe"],
      ["scholar", "all"],
      ["scholar", "transcript"],
    ] as const) {
      useStyle.getState().setStyle(style);
      const { unmount } = render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ProgressHub
            tab={tab}
            horizon="all"
            deckId={null}
            onTabChange={vi.fn()}
            onHorizonChange={vi.fn()}
            onDeckChange={vi.fn()}
            onDrillToBrowse={vi.fn()}
          />
        </QueryClientProvider>,
      );
      await vi.waitFor(() => {
        expect(screen.queryByTestId("progress-tab-loading")).not.toBeInTheDocument();
      });
      expect(screen.queryByTestId("hub-summary-strip")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Study progress")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("applies transition-none across Month, All time, Wardrobe, and Hub Summary Strip when reduced motion is active", async () => {
    mockReducedMotion = true;
    useStyle.getState().setStyle("default");
    const { unmount } = render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ProgressHub
          tab="month"
          horizon="all"
          deckId={null}
          onTabChange={vi.fn()}
          onHorizonChange={vi.fn()}
          onDeckChange={vi.fn()}
          onDrillToBrowse={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const streakChip = await screen.findByRole("button", { name: /0 days/i });
    expect(streakChip.className).toContain("transition-none");
    unmount();

    useStyle.getState().setStyle("game");
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <WardrobeTab sub="equipment" onSubChange={vi.fn()} />
      </QueryClientProvider>,
    );
    const unequipBtn = await screen.findByRole("button", { name: /Unequip/i });
    expect(unequipBtn.className).toContain("transition-none");
  });

  it("renders calm §6.3 empty states for brand-new users in Month, All time, Wardrobe, and Stable", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const monthRender = render(
      <QueryClientProvider client={client}>
        <MonthTab
          deckId={null}
          decks={[]}
          onClearDeck={vi.fn()}
          onViewAllTime={vi.fn()}
          onDrillToBrowse={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(
        "No 30-day review history yet — complete a review session to see retention trends.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/0\s*\/\s*20/)).toBeInTheDocument();
    monthRender.unmount();

    const allRender = render(
      <QueryClientProvider client={client}>
        <AllTimeTab
          deckId={null}
          decks={[]}
          horizon="all"
          onHorizonChange={vi.fn()}
          onDeckChange={vi.fn()}
          onDrillToBrowse={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(
        "No study history yet — complete your first review session to unlock retention and FSRS insights",
      ),
    ).toBeInTheDocument();
    allRender.unmount();

    useStyle.getState().setStyle("game");
    const wardrobeRender = render(
      <QueryClientProvider client={client}>
        <WardrobeTab sub="equipment" onSubChange={vi.fn()} />
      </QueryClientProvider>,
    );
    const shopLinks = await screen.findAllByRole("link", { name: /Open Shop/i });
    expect(shopLinks[0]).toHaveAttribute("href", "/shop");
    wardrobeRender.unmount();

    render(
      <QueryClientProvider client={client}>
        <StableTab />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText("Study cards or finish tasks to unlock your first companion."),
    ).toBeInTheDocument();
  });
});
