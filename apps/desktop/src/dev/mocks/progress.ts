import type {
  DeckProgress,
  ProgressDay,
  ProgressSummaryDto,
  ProgressWindowDto,
  StudyDay,
  WeekDayPointDto,
  YesterdaySummaryDto,
} from "@bibalak/ipc-types";

export const PREVIEW_TODAY_INDEX = 365;

export const PREVIEW_TODAY_STATS = {
  day_index: PREVIEW_TODAY_INDEX,
  reviews: 15,
  passed_reviews: 13,
  time_ms: 384_000,
  minutes: 6.4,
  new_cards_learned: 5,
  tasks_completed: 2,
  habits_completed: 1,
  xp: 45,
  xp_reviews: 15,
  xp_tasks: 20,
  xp_habits: 10,
  gold_cents: 375,
  answer_buttons: [2, 2, 9, 2] as [number, number, number, number],
} as const;

export const PREVIEW_YESTERDAY_STATS = {
  day_index: PREVIEW_TODAY_INDEX - 1,
  reviews: 32,
  passed_reviews: 29,
  time_ms: 852_000,
  minutes: 14.2,
  new_cards_learned: 8,
  tasks_completed: 3,
  habits_completed: 2,
  xp: 140,
  study_xp: 90,
  gold_cents: 1300,
  study_gold_cents: 800,
} as const;

export const mockProgressDefault: ProgressSummaryDto = {
  level: 4,
  xp_into_level: 120,
  xp_to_next_level: 250,
  total_xp: 570,
  gold_cents: 4750,
  today_xp: PREVIEW_TODAY_STATS.xp,
  today_gold_cents: PREVIEW_TODAY_STATS.gold_cents,
  tasks_rewarded_today: PREVIEW_TODAY_STATS.tasks_completed,
  task_reward_daily_cap: 10,
};

export const mockProgressScholar: ProgressSummaryDto = {
  level: 5,
  xp_into_level: 80,
  xp_to_next_level: 300,
  total_xp: 780,
  gold_cents: 4750,
  today_xp: PREVIEW_TODAY_STATS.xp,
  today_gold_cents: PREVIEW_TODAY_STATS.gold_cents,
  tasks_rewarded_today: PREVIEW_TODAY_STATS.tasks_completed,
  task_reward_daily_cap: 10,
};

function recentIsoDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const mockProgressHistoryDefault: ProgressDay[] = [
  {
    day: 356,
    date: recentIsoDate(9),
    xp: 120,
    gold_cents: 1000,
    cumulative_xp: 120,
    level_after: 2,
  },
  {
    day: 359,
    date: recentIsoDate(6),
    xp: 160,
    gold_cents: 1250,
    cumulative_xp: 280,
    level_after: 3,
  },
  {
    day: 362,
    date: recentIsoDate(3),
    xp: 185,
    gold_cents: 1500,
    cumulative_xp: 465,
    level_after: 4,
  },
  {
    day: 365,
    date: recentIsoDate(0),
    xp: 105,
    gold_cents: 1000,
    cumulative_xp: 570,
    level_after: 4,
  },
];

export const mockProgressHistoryScholar: ProgressDay[] = [
  {
    day: 354,
    date: recentIsoDate(11),
    xp: 120,
    gold_cents: 750,
    cumulative_xp: 120,
    level_after: 2,
  },
  {
    day: 357,
    date: recentIsoDate(8),
    xp: 180,
    gold_cents: 1000,
    cumulative_xp: 300,
    level_after: 3,
  },
  {
    day: 360,
    date: recentIsoDate(5),
    xp: 200,
    gold_cents: 1250,
    cumulative_xp: 500,
    level_after: 4,
  },
  {
    day: 363,
    date: recentIsoDate(2),
    xp: 235,
    gold_cents: 1375,
    cumulative_xp: 735,
    level_after: 5,
  },
  { day: 365, date: recentIsoDate(0), xp: 45, gold_cents: 375, cumulative_xp: 780, level_after: 5 },
];

export const mockProgressByDeckScholar: DeckProgress[] = [
  {
    deck_id: 2,
    name: "Classical Music Themes",
    total_cards: 1350,
    mature_pct: 48,
    retention_pct: 89,
    xp: 460,
    gold_cents: 2750,
    last_studied_date: recentIsoDate(0),
  },
  {
    deck_id: 1,
    name: "Default",
    total_cards: 85,
    mature_pct: 62,
    retention_pct: 94,
    xp: 60,
    gold_cents: 500,
    last_studied_date: recentIsoDate(5),
  },
  {
    deck_id: 4,
    name: "Spanish",
    total_cards: 420,
    mature_pct: 35,
    retention_pct: 91,
    xp: 260,
    gold_cents: 1500,
    last_studied_date: recentIsoDate(1),
  },
];

export const mockStudyDaysScholar: StudyDay[] = [
  {
    day: PREVIEW_TODAY_STATS.day_index,
    date: recentIsoDate(0),
    reviews: PREVIEW_TODAY_STATS.reviews,
    minutes: PREVIEW_TODAY_STATS.minutes,
    deck_ids: [2],
    xp: PREVIEW_TODAY_STATS.xp,
    gold_cents: PREVIEW_TODAY_STATS.gold_cents,
    tasks_completed: PREVIEW_TODAY_STATS.tasks_completed,
    habits_completed: PREVIEW_TODAY_STATS.habits_completed,
  },
  {
    day: PREVIEW_YESTERDAY_STATS.day_index,
    date: recentIsoDate(1),
    reviews: PREVIEW_YESTERDAY_STATS.reviews,
    minutes: PREVIEW_YESTERDAY_STATS.minutes,
    deck_ids: [2, 4],
    xp: PREVIEW_YESTERDAY_STATS.study_xp,
    gold_cents: PREVIEW_YESTERDAY_STATS.study_gold_cents,
    tasks_completed: PREVIEW_YESTERDAY_STATS.tasks_completed,
    habits_completed: PREVIEW_YESTERDAY_STATS.habits_completed,
  },
  {
    day: 363,
    date: recentIsoDate(2),
    reviews: 54,
    minutes: 22.8,
    deck_ids: [2, 4],
    xp: 145,
    gold_cents: 1350,
    tasks_completed: 1,
    habits_completed: 2,
  },
  {
    day: 360,
    date: recentIsoDate(5),
    reviews: 68,
    minutes: 28.5,
    deck_ids: [1, 2, 4],
    xp: 200,
    gold_cents: 1700,
    tasks_completed: 2,
    habits_completed: 1,
  },
  {
    day: 357,
    date: recentIsoDate(8),
    reviews: 60,
    minutes: 24.0,
    deck_ids: [2, 4],
    xp: 180,
    gold_cents: 1500,
    tasks_completed: 1,
    habits_completed: 1,
  },
  {
    day: 354,
    date: recentIsoDate(11),
    reviews: 41,
    minutes: 16.5,
    deck_ids: [2],
    xp: 120,
    gold_cents: 1025,
    tasks_completed: 0,
    habits_completed: 1,
  },
];

function isScholarPreset(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const styleParam = params.get("style");
  const progressParam = params.get("progress");
  const levelParam = params.get("level");
  if (styleParam === "scholar" || progressParam === "scholar" || levelParam === "5") {
    return true;
  }
  try {
    return !styleParam && localStorage.getItem("keepsake-style") === "scholar";
  } catch {
    return false;
  }
}

let yesterdayDismissedDay = 0;

export const mockYesterdaySummary: YesterdaySummaryDto = {
  day: PREVIEW_YESTERDAY_STATS.day_index,
  date: recentIsoDate(1),
  reviews: PREVIEW_YESTERDAY_STATS.reviews,
  tasks_completed: PREVIEW_YESTERDAY_STATS.tasks_completed,
  habits_completed: PREVIEW_YESTERDAY_STATS.habits_completed,
  xp: PREVIEW_YESTERDAY_STATS.xp,
  gold_cents: PREVIEW_YESTERDAY_STATS.gold_cents,
};

function buildMockProgressWindow(deckId?: number | null): ProgressWindowDto {
  const scale = deckId == null ? 1 : deckId === 2 ? 0.6 : 0.2;
  const scaleCount = (n: number) => (scale === 1 ? n : Math.round(n * scale));
  const weekStartDay = PREVIEW_TODAY_INDEX - 3;
  const weekEndDay = PREVIEW_TODAY_INDEX + 3;

  const baseDays: WeekDayPointDto[] = [
    {
      day_index: weekStartDay,
      date: recentIsoDate(3),
      reviews: scaleCount(25),
      passed_reviews: scaleCount(22),
      time_ms: scaleCount(630_000),
      new_cards_learned: scaleCount(6),
      tasks_completed: 2,
      habits_completed: 1,
      xp: scale === 1 ? 85 : scaleCount(55) + 30,
    },
    {
      day_index: weekStartDay + 1,
      date: recentIsoDate(2),
      reviews: scaleCount(20),
      passed_reviews: scaleCount(18),
      time_ms: scaleCount(510_000),
      new_cards_learned: scaleCount(5),
      tasks_completed: 1,
      habits_completed: 2,
      xp: scale === 1 ? 75 : scaleCount(45) + 30,
    },
    {
      day_index: PREVIEW_YESTERDAY_STATS.day_index,
      date: recentIsoDate(1),
      reviews: scaleCount(PREVIEW_YESTERDAY_STATS.reviews),
      passed_reviews: scaleCount(PREVIEW_YESTERDAY_STATS.passed_reviews),
      time_ms: scaleCount(PREVIEW_YESTERDAY_STATS.time_ms),
      new_cards_learned: scaleCount(PREVIEW_YESTERDAY_STATS.new_cards_learned),
      tasks_completed: PREVIEW_YESTERDAY_STATS.tasks_completed,
      habits_completed: PREVIEW_YESTERDAY_STATS.habits_completed,
      xp: scale === 1 ? PREVIEW_YESTERDAY_STATS.xp : scaleCount(90) + 50,
    },
    {
      day_index: PREVIEW_TODAY_STATS.day_index,
      date: recentIsoDate(0),
      reviews: scaleCount(PREVIEW_TODAY_STATS.reviews),
      passed_reviews: scaleCount(PREVIEW_TODAY_STATS.passed_reviews),
      time_ms: scaleCount(PREVIEW_TODAY_STATS.time_ms),
      new_cards_learned: scaleCount(PREVIEW_TODAY_STATS.new_cards_learned),
      tasks_completed: PREVIEW_TODAY_STATS.tasks_completed,
      habits_completed: PREVIEW_TODAY_STATS.habits_completed,
      xp:
        scale === 1
          ? PREVIEW_TODAY_STATS.xp
          : scaleCount(PREVIEW_TODAY_STATS.xp_reviews) +
            PREVIEW_TODAY_STATS.xp_tasks +
            PREVIEW_TODAY_STATS.xp_habits,
    },
    {
      day_index: weekStartDay + 4,
      date: recentIsoDate(-1),
      reviews: 0,
      passed_reviews: 0,
      time_ms: 0,
      new_cards_learned: 0,
      tasks_completed: 0,
      habits_completed: 0,
      xp: 0,
    },
    {
      day_index: weekStartDay + 5,
      date: recentIsoDate(-2),
      reviews: 0,
      passed_reviews: 0,
      time_ms: 0,
      new_cards_learned: 0,
      tasks_completed: 0,
      habits_completed: 0,
      xp: 0,
    },
    {
      day_index: weekEndDay,
      date: recentIsoDate(-3),
      reviews: 0,
      passed_reviews: 0,
      time_ms: 0,
      new_cards_learned: 0,
      tasks_completed: 0,
      habits_completed: 0,
      xp: 0,
    },
  ];

  const todayPoint = baseDays[3]!;
  const todayButtons: [number, number, number, number] = [
    scaleCount(PREVIEW_TODAY_STATS.answer_buttons[0]),
    scaleCount(PREVIEW_TODAY_STATS.answer_buttons[1]),
    scaleCount(PREVIEW_TODAY_STATS.answer_buttons[2]),
    scaleCount(PREVIEW_TODAY_STATS.answer_buttons[3]),
  ];
  const weekReviews = baseDays.reduce((s, d) => s + d.reviews, 0);
  const weekPassed = baseDays.reduce((s, d) => s + d.passed_reviews, 0);

  return {
    today: {
      day_index: todayPoint.day_index,
      date: todayPoint.date,
      reviews: todayPoint.reviews,
      passed_reviews: todayPoint.passed_reviews,
      accuracy_pct:
        todayPoint.reviews > 0 ? (todayPoint.passed_reviews / todayPoint.reviews) * 100 : null,
      time_ms: todayPoint.time_ms,
      new_cards_learned: todayPoint.new_cards_learned,
      tasks_completed: todayPoint.tasks_completed,
      habits_completed: todayPoint.habits_completed,
      xp_reviews: scaleCount(PREVIEW_TODAY_STATS.xp_reviews),
      xp_tasks: PREVIEW_TODAY_STATS.xp_tasks,
      xp_habits: PREVIEW_TODAY_STATS.xp_habits,
      answer_buttons: todayButtons,
    },
    week_start_day: weekStartDay,
    week_end_day: weekEndDay,
    week_days: baseDays,
    week_reviews: weekReviews,
    week_accuracy_pct: weekReviews > 0 ? (weekPassed / weekReviews) * 100 : null,
    week_time_ms: baseDays.reduce((s, d) => s + d.time_ms, 0),
    week_new_cards: baseDays.reduce((s, d) => s + d.new_cards_learned, 0),
    week_active_days: baseDays.filter((d) => d.reviews > 0).length,
  };
}

export const progressMocks: Record<string, unknown> = {
  progress_summary: (): ProgressSummaryDto =>
    isScholarPreset() ? mockProgressScholar : mockProgressDefault,
  progress_history: (): ProgressDay[] =>
    isScholarPreset() ? mockProgressHistoryScholar : mockProgressHistoryDefault,
  study_days: (args?: { limit?: number | null }): StudyDay[] => {
    const limit = typeof args?.limit === "number" ? Math.max(0, Math.min(365, args.limit)) : 30;
    return mockStudyDaysScholar.slice(0, limit);
  },
  progress_by_deck: (): DeckProgress[] => mockProgressByDeckScholar,
  yesterday_summary: (): YesterdaySummaryDto | null =>
    yesterdayDismissedDay >= PREVIEW_TODAY_INDEX ? null : mockYesterdaySummary,
  dismiss_yesterday_summary: (args?: { day?: number }): void => {
    if (typeof args?.day === "number") {
      yesterdayDismissedDay = Math.max(yesterdayDismissedDay, args.day);
    }
  },
  get_progress_window: (args?: { deckId?: number | null }): ProgressWindowDto =>
    buildMockProgressWindow(args?.deckId ?? null),
};
