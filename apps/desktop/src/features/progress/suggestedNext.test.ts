import { describe, expect, it } from "vitest";
import type {
  DeckSummary,
  MotivationStateDto,
  QuestDto,
  StatsCoachDto,
  TodayBreakdownDto,
} from "@bibalak/ipc-types";
import { computeSuggestedNext } from "./suggestedNext";

function makeDeck(overrides: Partial<DeckSummary> = {}): DeckSummary {
  return {
    id: 2,
    name: "Classical Music Themes",
    parent_id: null,
    new_count: 10,
    learning_count: 5,
    review_count: 25,
    is_filtered: false,
    collapsed: false,
    ...overrides,
  };
}

function makeToday(overrides: Partial<TodayBreakdownDto> = {}): TodayBreakdownDto {
  return {
    day_index: 365,
    date: "2026-11-29",
    reviews: 15,
    passed_reviews: 13,
    accuracy_pct: 86.7,
    time_ms: 300_000, // 20 s/card
    new_cards_learned: 5,
    tasks_completed: 1,
    habits_completed: 1,
    xp_reviews: 15,
    xp_tasks: 10,
    xp_habits: 10,
    answer_buttons: [2, 2, 9, 2],
    ...overrides,
  };
}

function makeMotivation(overrides: Partial<MotivationStateDto> = {}): MotivationStateDto {
  return {
    daily_goal_xp: 20,
    today_xp: 15,
    goal_met_today: false,
    current_streak: 5,
    best_streak: 12,
    studied_today: true,
    next_milestone: 7,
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
        progress: 2,
        target: 2,
        completed: true,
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
    ...overrides,
  };
}

function makeCoach(overrides: Partial<StatsCoachDto> = {}): StatsCoachDto {
  return {
    leech_count: 0,
    leech_card_ids: [],
    leech_weekly_minutes: 0,
    overdue_count: 0,
    suggested_daily_reviews: 0,
    ...overrides,
  };
}

describe("computeSuggestedNext (PROG3-TODAY deterministic offline rules)", () => {
  it("returns new_user when there are no non-filtered decks and 0 reviews today", () => {
    const res = computeSuggestedNext({
      decks: [],
      selectedDeckId: null,
      motivation: makeMotivation(),
      today: makeToday({ reviews: 0, time_ms: 0 }),
      coach: makeCoach(),
    });
    expect(res).toEqual([{ kind: "new_user", primaryAction: "add", secondaryAction: "import" }]);
  });

  it("picks the closest incomplete daily challenge with pace estimate and tie-breaks study before tasks", () => {
    const quests: QuestDto[] = [
      {
        id: "tasks_2",
        kind: "daily",
        metric: "tasks",
        progress: 1,
        target: 2,
        completed: false,
        reward_gold_cents: 200,
      },
      {
        id: "reviews_20",
        kind: "daily",
        metric: "reviews",
        progress: 10,
        target: 20,
        completed: false,
        reward_gold_cents: 200,
      },
    ];
    // Both at 50% — reviews (study) must win the tie-break over tasks; 10 remaining * 20 s/card -> 3 min
    const res = computeSuggestedNext({
      decks: [
        makeDeck({ id: 1, name: "Default", review_count: 2 }),
        makeDeck({ id: 2, review_count: 50 }),
      ],
      selectedDeckId: null,
      motivation: makeMotivation({ daily_quests: quests }),
      today: makeToday({ reviews: 15, time_ms: 300_000 }),
      coach: makeCoach({ overdue_count: 24, suggested_daily_reviews: 45 }),
    });

    expect(res[0]).toMatchObject({
      kind: "closest_challenge",
      quest: { id: "reviews_20" },
      remaining: 10,
      estimatedMinutes: 3,
      actionKind: "study",
      targetDeck: { id: 2 },
    });
    // Secondary stretch hint surfaces overdue backlog
    expect(res[1]).toMatchObject({
      kind: "overdue",
      overdueCount: 24,
      suggestedDaily: 45,
    });
  });

  it("picks overdue when challenges are complete and coach reports overdue cards", () => {
    const res = computeSuggestedNext({
      decks: [makeDeck()],
      selectedDeckId: null,
      motivation: makeMotivation({ goal_met_today: true }),
      today: makeToday(),
      coach: makeCoach({ overdue_count: 24, suggested_daily_reviews: 45, leech_count: 3 }),
    });
    expect(res).toEqual([
      {
        kind: "overdue",
        overdueCount: 24,
        suggestedDaily: 45,
        targetDeck: makeDeck(),
      },
    ]);
  });

  it("picks leeches when challenges are complete, overdue is 0, and leech_count > 0", () => {
    const res = computeSuggestedNext({
      decks: [makeDeck()],
      selectedDeckId: null,
      motivation: makeMotivation({ goal_met_today: true }),
      today: makeToday(),
      coach: makeCoach({ overdue_count: 0, leech_count: 3, leech_weekly_minutes: 14 }),
    });
    expect(res).toEqual([
      {
        kind: "leeches",
        leechCount: 3,
        weeklyMinutes: 14,
      },
    ]);
  });

  it("picks caught_up_goal when total due is 0 and daily XP goal is not yet met", () => {
    const res = computeSuggestedNext({
      decks: [makeDeck({ new_count: 0, learning_count: 0, review_count: 0 })],
      selectedDeckId: null,
      motivation: makeMotivation({ daily_goal_xp: 20, today_xp: 12, goal_met_today: false }),
      today: makeToday(),
      coach: makeCoach(),
    });
    expect(res).toEqual([{ kind: "caught_up_goal", remainingXp: 8 }]);
  });

  it("picks start_today for the highest-due deck when 0 reviews happened today and no challenge is ahead", () => {
    const res = computeSuggestedNext({
      decks: [
        makeDeck({ id: 1, name: "Default", new_count: 2, learning_count: 0, review_count: 3 }),
        makeDeck({ id: 2, name: "Classical", new_count: 10, learning_count: 5, review_count: 25 }),
      ],
      selectedDeckId: null,
      motivation: makeMotivation({
        studied_today: false,
        daily_quests: makeMotivation().daily_quests.map((q) => ({
          ...q,
          progress: 0,
          completed: false,
        })),
      }),
      today: makeToday({ reviews: 0, time_ms: 0 }),
      coach: makeCoach(),
    });
    expect(res[0]).toMatchObject({
      kind: "start_today",
      targetDeck: { id: 2 },
      dueCount: 40,
    });
  });

  it("returns all_done when caught up, goal met, and no overdue/leeches", () => {
    const res = computeSuggestedNext({
      decks: [makeDeck({ new_count: 0, learning_count: 0, review_count: 0 })],
      selectedDeckId: null,
      motivation: makeMotivation({ goal_met_today: true }),
      today: makeToday(),
      coach: makeCoach(),
    });
    expect(res).toEqual([{ kind: "all_done" }]);
  });
});
