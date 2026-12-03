import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  DeckProgress,
  DeckSummary,
  GameDepthStateDto,
  GameStateDto,
  MotivationStateDto,
  ProgressDay,
  ProgressSummaryDto,
  ProgressWindowDto,
  StudyDay,
} from "@bibalak/ipc-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockGameState } from "@/dev/mocks/game";
import { mockGameDepthLv10 } from "@/dev/mocks/gameDepth";
import { setLocale } from "@/lib/i18n";
import * as ipcModule from "@/lib/ipc";
import { useStyle } from "@/stores/style";
import { ProgressHub, type ProgressHubProps } from "./ProgressHub";
import { validateProgressSearch } from "./progressSearch";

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

const SUMMARY: ProgressSummaryDto = {
  level: 10,
  xp_into_level: 100,
  xp_to_next_level: 550,
  total_xp: 2800,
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

const HISTORY: ProgressDay[] = [
  { day: 1, date: "2026-11-10", xp: 700, gold_cents: 2500, cumulative_xp: 700, level_after: 5 },
];

const BY_DECK: DeckProgress[] = [
  {
    deck_id: 2,
    name: "Classical Music Themes",
    total_cards: 120,
    mature_pct: 50,
    retention_pct: 92,
    xp: 1800,
    gold_cents: 3000,
    last_studied_date: "2026-11-29",
  },
];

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
];

function renderHub(overrides?: Partial<ProgressHubProps>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: ProgressHubProps = {
    tab: "today",
    horizon: "all",
    deckId: null,
    sub: "equipment",
    onTabChange: vi.fn(),
    onHorizonChange: vi.fn(),
    onDeckChange: vi.fn(),
    onSubChange: vi.fn(),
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

describe("PROG4-STYLE: style-specific tabs (Wardrobe, Stable, Transcript), keyboard nav, and Default style gates", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
    vi.spyOn(ipcModule.ipc, "listDecks").mockResolvedValue(DECKS);
    vi.spyOn(ipcModule.ipc, "progressSummary").mockResolvedValue(SUMMARY);
    vi.spyOn(ipcModule.ipc, "progressHistory").mockResolvedValue(HISTORY);
    vi.spyOn(ipcModule.ipc, "progressByDeck").mockResolvedValue(BY_DECK);
    vi.spyOn(ipcModule.ipc, "studyDays").mockResolvedValue(STUDY_DAYS);
    vi.spyOn(ipcModule.ipc, "getMotivationState").mockResolvedValue(MOTIVATION);
    vi.spyOn(ipcModule.ipc, "getProgressWindow").mockResolvedValue(WINDOW_DTO);
    vi.spyOn(ipcModule.ipc, "getGameState").mockResolvedValue(
      structuredClone(mockGameState) as GameStateDto,
    );
    vi.spyOn(ipcModule.ipc, "getGameDepthState").mockResolvedValue(
      structuredClone(mockGameDepthLv10) as GameDepthStateDto,
    );
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    document.documentElement.dir = "ltr";
    useStyle.getState().setStyle("default");
  });

  it("validates wardrobe, stable, transcript tabs and sub param", () => {
    expect(validateProgressSearch({ tab: "wardrobe", sub: "paths" })).toEqual({
      tab: "wardrobe",
      horizon: undefined,
      deck: undefined,
      sub: "paths",
    });
    expect(validateProgressSearch({ tab: "wardrobe", sub: "wardrobe" })).toEqual({
      tab: "wardrobe",
      horizon: undefined,
      deck: undefined,
      sub: "equipment",
    });
    expect(validateProgressSearch({ tab: "stable" }).tab).toBe("stable");
    expect(validateProgressSearch({ tab: "transcript" }).tab).toBe("transcript");
  });

  it("shows 4 core tabs in Default, 6 in Game, 5 in Scholar, and extends keyboard nav to new tabs", () => {
    useStyle.getState().setStyle("default");
    const { unmount } = renderHub({ tab: "today" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Today",
      "Week",
      "Month",
      "All time",
    ]);
    unmount();

    useStyle.getState().setStyle("game");
    const onGameTab = vi.fn();
    const { unmount: unmountGame } = renderHub({ tab: "all", onTabChange: onGameTab });
    const gameTabs = screen.getAllByRole("tab");
    expect(gameTabs.map((t) => t.textContent)).toEqual([
      "Today",
      "Week",
      "Month",
      "All time",
      "Wardrobe",
      "Stable",
    ]);
    gameTabs[3]!.focus();
    fireEvent.keyDown(gameTabs[3]!, { key: "ArrowRight" });
    expect(onGameTab).toHaveBeenLastCalledWith("wardrobe");
    fireEvent.keyDown(gameTabs[3]!, { key: "End" });
    expect(onGameTab).toHaveBeenLastCalledWith("stable");
    unmountGame();

    useStyle.getState().setStyle("scholar");
    const onScholarTab = vi.fn();
    renderHub({ tab: "all", onTabChange: onScholarTab });
    const scholarTabs = screen.getAllByRole("tab");
    expect(scholarTabs.map((t) => t.textContent)).toEqual([
      "Today",
      "Week",
      "Month",
      "All time",
      "Transcript",
    ]);
    scholarTabs[3]!.focus();
    fireEvent.keyDown(scholarTabs[3]!, { key: "ArrowRight" });
    expect(onScholarTab).toHaveBeenLastCalledWith("transcript");
  });

  it("gates Wardrobe/Stable/Transcript in Default style without fetching Game state", () => {
    useStyle.getState().setStyle("default");
    const gameSpy = vi.spyOn(ipcModule.ipc, "getGameState");
    const { unmount } = renderHub({ tab: "wardrobe" });
    expect(
      screen.getByText("Character & academic portrait are available in Game or Scholar style."),
    ).toBeInTheDocument();
    expect(gameSpy).not.toHaveBeenCalled();
    unmount();

    renderHub({ tab: "transcript" });
    expect(screen.getByText("The transcript is part of the Scholar style.")).toBeInTheDocument();
  });

  it("renders Game Wardrobe (with Equipment, Appearance, Level-10 paths sub-pills + AvatarStage + /shop links) and Stable", async () => {
    useStyle.getState().setStyle("game");
    const user = userEvent.setup();
    const onSubChange = vi.fn();
    const { unmount } = renderHub({ tab: "wardrobe", sub: "equipment", onSubChange });

    const stages = await screen.findAllByTestId("avatar-stage");
    expect(stages.some((el) => el.style.width === "128px")).toBe(true);
    const subGroup = screen.getByRole("group", { name: /Wardrobe sections/i });
    expect(within(subGroup).getByRole("button", { name: "Equipment" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(subGroup).getByRole("button", { name: "Appearance" })).toBeInTheDocument();
    expect(within(subGroup).getByRole("button", { name: "Level-10 paths" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open Shop/i })).toHaveAttribute("href", "/shop");

    await user.click(within(subGroup).getByRole("button", { name: "Appearance" }));
    expect(onSubChange).toHaveBeenCalledWith("appearance");
    unmount();

    // Sub = paths shows PathSelector
    const { unmount: unmountPaths } = renderHub({ tab: "wardrobe", sub: "paths" });
    expect(await screen.findByText(/Cosmetic crest, avatar frame/i)).toBeInTheDocument();
    unmountPaths();

    // Stable tab keeps AvatarStage beside StablePanel
    renderHub({ tab: "stable" });
    expect((await screen.findAllByTestId("avatar-stage")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Barn Owl").length).toBeGreaterThanOrEqual(2);
  });

  it("renders Scholar Transcript tab with Academic Portrait & Regalia (ScholarOutfitPreview + AppearanceEditor)", async () => {
    useStyle.getState().setStyle("scholar");
    renderHub({ tab: "transcript" });

    expect(await screen.findByText("Lecturer · Level 10")).toBeInTheDocument();
    expect(screen.getByText("Certificates earned")).toBeInTheDocument();
    expect(screen.getByText("Courses")).toBeInTheDocument();
    expect(screen.getByText("Lecture log")).toBeInTheDocument();

    const portrait = screen.getByTestId("scholar-portrait-section");
    expect(portrait).toHaveAttribute("id", "portrait");
    expect(portrait).toHaveTextContent("Academic Portrait & Regalia");
    expect(within(portrait).getByText("Current regalia")).toBeInTheDocument();
    expect(within(portrait).getByRole("button", { name: "Skin tone 1" })).toBeInTheDocument();
  });
});
