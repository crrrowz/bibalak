import { afterEach, describe, expect, it } from "vitest";
import { clearMocks } from "@tauri-apps/api/mocks";
import { installPreviewMocks } from "@/dev/previewMocks";
import { ipc } from "@/lib/ipc";
import { mockStudyDaysScholar, PREVIEW_TODAY_STATS, PREVIEW_YESTERDAY_STATS } from "./progress";

describe("progress preview mocks (Z1a)", () => {
  afterEach(() => {
    clearMocks();
  });

  it("keeps lecture-log rows consistent with the reward rule (25 gold_cents/review, XP 1x..3x)", () => {
    expect(mockStudyDaysScholar.length).toBeGreaterThan(0);
    for (const row of mockStudyDaysScholar) {
      expect(row.gold_cents).toBe(row.reviews * 25);
      expect(row.xp).toBeGreaterThanOrEqual(row.reviews);
      expect(row.xp).toBeLessThanOrEqual(row.reviews * 3);
    }
  });

  it("PROG2-UI: keeps today and yesterday consistent across motivation, stats, and progress mocks", async () => {
    installPreviewMocks();

    const [mot, stats, summary, studyDays, yesterday, win] = await Promise.all([
      ipc.getMotivationState(),
      ipc.getStats(null, null),
      ipc.progressSummary(),
      ipc.studyDays(30),
      ipc.yesterdaySummary(),
      ipc.getProgressWindow(null),
    ]);

    const todayCal = await ipc.getStreakCalendar(
      Number(mot.today_date.slice(0, 4)),
      Number(mot.today_date.slice(5, 7)),
    );
    const calToday = todayCal.days.find((d) => d.day_index === mot.today_day_index);
    const calYesterday = todayCal.days.find((d) => d.day_index === mot.today_day_index - 1);

    // Today consistency (15 cards, 6.4m, 45 XP, 2 tasks, 1 habit)
    expect(PREVIEW_TODAY_STATS.reviews).toBe(15);
    expect(PREVIEW_TODAY_STATS.xp).toBe(45);
    expect(summary.today_xp).toBe(PREVIEW_TODAY_STATS.xp);
    expect(mot.today_xp).toBe(PREVIEW_TODAY_STATS.xp);
    expect(win.today.reviews).toBe(PREVIEW_TODAY_STATS.reviews);
    expect(win.today.time_ms).toBe(PREVIEW_TODAY_STATS.time_ms);
    expect(win.today.xp_reviews + win.today.xp_tasks + win.today.xp_habits).toBe(
      PREVIEW_TODAY_STATS.xp,
    );
    expect(win.today.tasks_completed).toBe(PREVIEW_TODAY_STATS.tasks_completed);
    expect(win.today.habits_completed).toBe(PREVIEW_TODAY_STATS.habits_completed);
    expect(studyDays[0]?.reviews).toBe(PREVIEW_TODAY_STATS.reviews);
    expect(studyDays[0]?.minutes).toBe(PREVIEW_TODAY_STATS.minutes);
    expect(studyDays[0]?.tasks_completed).toBe(PREVIEW_TODAY_STATS.tasks_completed);
    expect(studyDays[0]?.habits_completed).toBe(PREVIEW_TODAY_STATS.habits_completed);
    expect(stats.reviews.find((r) => r.day === stats.today)?.count).toBe(
      PREVIEW_TODAY_STATS.reviews,
    );
    expect(calToday?.reviews).toBe(PREVIEW_TODAY_STATS.reviews);
    expect(calToday?.xp).toBe(PREVIEW_TODAY_STATS.xp);
    expect(calToday?.tasks_completed).toBe(PREVIEW_TODAY_STATS.tasks_completed);
    expect(calToday?.habits_completed).toBe(PREVIEW_TODAY_STATS.habits_completed);

    // Yesterday consistency (32 cards, 14.2m, 140 XP, 3 tasks, 2 habits)
    expect(PREVIEW_YESTERDAY_STATS.reviews).toBe(32);
    expect(PREVIEW_YESTERDAY_STATS.xp).toBe(140);
    expect(yesterday?.reviews).toBe(PREVIEW_YESTERDAY_STATS.reviews);
    expect(yesterday?.xp).toBe(PREVIEW_YESTERDAY_STATS.xp);
    expect(yesterday?.tasks_completed).toBe(PREVIEW_YESTERDAY_STATS.tasks_completed);
    expect(yesterday?.habits_completed).toBe(PREVIEW_YESTERDAY_STATS.habits_completed);
    expect(studyDays[1]?.reviews).toBe(PREVIEW_YESTERDAY_STATS.reviews);
    expect(studyDays[1]?.minutes).toBe(PREVIEW_YESTERDAY_STATS.minutes);
    expect(stats.reviews.find((r) => r.day === stats.today - 1)?.count).toBe(
      PREVIEW_YESTERDAY_STATS.reviews,
    );
    if (calYesterday) {
      expect(calYesterday.reviews).toBe(PREVIEW_YESTERDAY_STATS.reviews);
      expect(calYesterday.xp).toBe(PREVIEW_YESTERDAY_STATS.xp);
      expect(calYesterday.tasks_completed).toBe(PREVIEW_YESTERDAY_STATS.tasks_completed);
      expect(calYesterday.habits_completed).toBe(PREVIEW_YESTERDAY_STATS.habits_completed);
    }

    // Weekly quest progress agrees with progress window
    expect(win.week_reviews).toBe(mot.weekly_quest.progress);
  });
});
