import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type {
  DeckSummary,
  MotivationStateDto,
  ProgressWindowDto,
  StatsDto,
} from "@bibalak/ipc-types";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { motivationMocks, resetMotivationPreviewMocks } from "@/dev/mocks/motivation";
import { progressMocks } from "@/dev/mocks/progress";
import * as ipcModule from "@/lib/ipc";
import { setLocale } from "@/lib/i18n";
import { useStyle } from "@/stores/style";
import { WeekTab } from "./WeekTab";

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
    new_count: 12,
    learning_count: 3,
    review_count: 25,
    is_filtered: false,
    collapsed: false,
  },
];

function makeStats(overrides?: Partial<StatsDto>): StatsDto {
  return {
    today: 365,
    today_date: "2026-11-29",
    dates: {},
    total_reviews: 92,
    studied_days: 4,
    retention_pct: 89,
    retention_goal_pct: 90,
    total_time_ms: 2_376_000,
    new_count: 12,
    learning_count: 3,
    young_count: 50,
    mature_count: 100,
    suspended_count: 0,
    reviews: [
      { day: 356, count: 40, date: "2026-11-20" },
      { day: 358, count: 40, date: "2026-11-22" },
    ],
    forecast: Array.from({ length: 30 }, (_, i) => ({
      day: i,
      count: 10 + i,
      date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    })),
    backlog_count: 0,
    day0_ms: 0,
    retention_weekly: [],
    answer_buttons: { learning: [2, 1, 10, 1], young: [3, 2, 30, 5], mature: [2, 1, 30, 5] },
    hourly: [{ hour: 16, total: 92, passed: 82 }],
    fsrs: {
      card_count: 150,
      stability_buckets: [],
      difficulty_buckets: [],
      avg_retrievability: 90,
    },
    deck_stats: [],
    coach: {
      leech_count: 0,
      leech_card_ids: [],
      leech_weekly_minutes: 0,
      overdue_count: 0,
      suggested_daily_reviews: 0,
    },
    ...overrides,
  };
}

function renderWeek(deckId: number | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <WeekTab
        deckId={deckId}
        decks={DECKS}
        onClearDeck={vi.fn()}
        onViewAllTime={vi.fn()}
        onDrillToBrowse={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe("PROG3-WEEK: WeekTab snapshot, weekly challenge parity with shared mocks, and 7-day forecast", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setLocale("en");
    useStyle.getState().setStyle("default");
    resetMotivationPreviewMocks();

    const getWin = progressMocks.get_progress_window as (args?: {
      deckId?: number | null;
    }) => ProgressWindowDto;
    const getMot = motivationMocks.get_motivation_state as () => MotivationStateDto;

    vi.spyOn(ipcModule.ipc, "getProgressWindow").mockImplementation(async (deckId) =>
      getWin({ deckId }),
    );
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockImplementation(async () => getMot());
    vi.spyOn(ipcModule.ipc, "getStats").mockImplementation(async () => makeStats());
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    useStyle.getState().setStyle("default");
  });

  it("renders Week snapshot tiles with delta vs last week, active days x/7, and matching 92 total on weekly challenge & day bars", async () => {
    renderWeek();

    const snap = await screen.findByTestId("week-snapshot");
    expect(snap).toHaveTextContent("92");
    // Prior week sum is 80 -> (92 - 80)/80 = +15%
    expect(snap).toHaveTextContent("+15%");
    expect(snap).toHaveTextContent("89%");
    expect(snap).toHaveTextContent("4 / 7");

    const challenge = await screen.findByTestId("weekly-challenge-card");
    expect(challenge).toHaveTextContent("Review 150 cards");
    expect(challenge).toHaveTextContent("92 / 150");
    expect(challenge).toHaveTextContent("3 days remaining");
    expect(challenge).toHaveTextContent("58 left");
    // Default style hides gold amounts
    expect(screen.queryByTestId("quest-reward-chip")).not.toBeInTheDocument();

    // Verify each of the 7 day bars from ProgressWindowDto.week_days sums to 92 === weekly_quest.progress
    const dayBars = screen.getAllByTestId("weekly-challenge-day-bar");
    expect(dayBars).toHaveLength(7);
    const barTotal = dayBars.reduce(
      (sum, el) => sum + Number(el.getAttribute("data-value") ?? "0"),
      0,
    );
    expect(barTotal).toBe(92);

    // 7-day forecast (0..=6 = 7 days: 10+11+12+13+14+15+16 = 91)
    expect(await screen.findByTestId("week-forecast-card")).toHaveTextContent("91");
  });

  it("shows em-dash delta when prior week has 0 reviews and adds All decks caption when deckId is set", async () => {
    vi.spyOn(ipcModule.ipc, "getStats").mockResolvedValue(makeStats({ reviews: [] }));
    renderWeek(2);

    const snap = await screen.findByTestId("week-snapshot");
    expect(snap).toHaveTextContent("—");

    const challenge = await screen.findByTestId("weekly-challenge-card");
    expect(challenge).toHaveTextContent("All decks");
    expect(challenge).toHaveTextContent("92 / 150");
  });
});
