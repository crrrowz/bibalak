import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DeckSummary } from "@bibalak/ipc-types";
import { ForecastChart } from "@/components/stats/ForecastChart";
import { RetentionChart } from "@/components/stats/RetentionChart";
import { Button } from "@/components/ui/button";
import { StreakView, type StreakDayExtraMetrics } from "@/features/motivation/StreakView";
import {
  splitIsoDate,
  useMotivationState,
  useStreakCalendar,
} from "@/features/motivation/useMotivation";
import { MonthlyBadgeCard } from "@/features/quests/MonthlyBadgeCard";
import { formatNumber, t, tn } from "@/lib/i18n";
import { ipc, isTauri } from "@/lib/ipc";
import { useReducedMotion } from "@/lib/motion";
import { queryKeys } from "@/lib/queryKeys";
import { styleKey } from "@/lib/styles/styleKey";
import { useStyle } from "@/stores/style";
import { useStudyDays } from "./useProgressSummary";
import { useProgressWindow } from "./useProgressWindow";

export interface MonthTabProps {
  deckId: number | null;
  decks: DeckSummary[];
  onClearDeck: () => void;
  onViewAllTime: () => void;
  onDrillToBrowse: (query: string) => void;
}

function formatStudyTime(minutes: number): string {
  if (minutes >= 60) {
    return t("stats.unit.hours", {
      n: formatNumber(minutes / 60, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    });
  }
  return t("stats.unit.minutes", {
    n: formatNumber(minutes, {
      minimumFractionDigits: minutes > 0 && minutes < 10 ? 1 : 0,
      maximumFractionDigits: 1,
    }),
  });
}

/**
 * Progress Hub `Month` tab (`PROG4-MONTH`):
 * streak summary + freeze bar + interactive month grid (`StreakView` synced to
 * `MotivationStateDto`), monthly milestone/distinction with behind-the-numbers
 * context, and 30-day retention & forecast trends.
 */
export function MonthTab({
  deckId,
  decks,
  onClearDeck,
  onViewAllTime,
  onDrillToBrowse,
}: MonthTabProps) {
  const tauri = isTauri();
  const style = useStyle((s) => s.style);
  const reducedMotion = Boolean(useReducedMotion());

  const motivationQuery = useMotivationState(tauri);
  const motivation = motivationQuery.data ?? null;
  const initialPeriod = splitIsoDate(motivation?.today_date);
  const [viewedPeriod, setViewedPeriod] = useState<{ year: number; month: number }>(initialPeriod);

  const handlePeriodChange = useCallback((year: number, month: number) => {
    setViewedPeriod((prev) =>
      prev.year === year && prev.month === month ? prev : { year, month },
    );
  }, []);

  const calQuery = useStreakCalendar(viewedPeriod.year, viewedPeriod.month);
  const studyDaysQuery = useStudyDays(31, tauri);
  const collectionWindowQuery = useProgressWindow(null, tauri);
  const stats30dQuery = useQuery({
    queryKey: queryKeys.stats(deckId, 30),
    queryFn: () => ipc.getStats(deckId, 30),
    enabled: tauri,
  });

  const selectedDeckName = useMemo(
    () => (deckId !== null ? (decks.find((d) => d.id === deckId)?.name ?? null) : null),
    [deckId, decks],
  );

  // Combine real per-day minutes (`StudyDay` / `ProgressWindowDto`) and real
  // per-day accuracy (`ProgressWindowDto.today` / `week_days`) without inventing missing fields.
  const dayMetrics = useMemo(() => {
    const map = new Map<number, StreakDayExtraMetrics>();
    for (const sd of studyDaysQuery.data ?? []) {
      map.set(sd.day, { minutes: sd.minutes });
    }
    const win = collectionWindowQuery.data;
    if (win) {
      for (const wd of win.week_days) {
        const existing = map.get(wd.day_index) ?? {};
        const acc = wd.reviews > 0 ? (wd.passed_reviews / wd.reviews) * 100 : null;
        map.set(wd.day_index, {
          minutes: existing.minutes ?? wd.time_ms / 60_000,
          accuracyPct: acc,
        });
      }
      const existingToday = map.get(win.today.day_index) ?? {};
      map.set(win.today.day_index, {
        minutes: existingToday.minutes ?? win.today.time_ms / 60_000,
        accuracyPct: win.today.accuracy_pct,
      });
    }
    return map;
  }, [studyDaysQuery.data, collectionWindowQuery.data]);

  const monthBehindStats = useMemo(() => {
    const badge = motivation?.monthly_badge;
    if (!badge) return null;
    const calDays = calQuery.data?.days ?? [];
    const calMonthMatches =
      calQuery.data &&
      `${calQuery.data.year}-${String(calQuery.data.month).padStart(2, "0")}` === badge.month_key;
    const activeDays = calMonthMatches
      ? calDays.filter((d) => !d.is_future && (d.studied || d.goal_met)).length
      : 0;
    const monthXp = calMonthMatches ? calDays.reduce((sum, d) => sum + d.xp, 0) : 0;
    const monthReviews = calMonthMatches ? calDays.reduce((sum, d) => sum + d.reviews, 0) : 0;
    const monthMinutes = (studyDaysQuery.data ?? [])
      .filter((sd) => sd.date.startsWith(badge.month_key))
      .reduce((sum, sd) => sum + sd.minutes, 0);
    const leftCount = Math.max(0, badge.target_daily_quests - badge.completed_daily_quests);
    return { activeDays, monthXp, monthReviews, monthMinutes, leftCount };
  }, [motivation?.monthly_badge, calQuery.data, studyDaysQuery.data]);

  const stats30 = stats30dQuery.data ?? null;
  const totalDeckCards = stats30
    ? stats30.new_count +
      stats30.learning_count +
      stats30.young_count +
      stats30.mature_count +
      stats30.suspended_count
    : 0;
  const isDeckEmpty30 =
    deckId !== null && selectedDeckName !== null && stats30 !== null && stats30.total_reviews === 0;
  const isBrandNewEmpty =
    deckId === null &&
    decks.length === 0 &&
    stats30 !== null &&
    stats30.total_reviews === 0 &&
    totalDeckCards === 0;

  return (
    <div className="space-y-6">
      {isDeckEmpty30 && (
        <div
          data-testid="month-deck-empty-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card px-4 py-3"
        >
          <p className="text-sm text-muted-foreground">
            {t("progress.month.deckEmpty", { deck: selectedDeckName })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[44px]"
              onClick={onViewAllTime}
            >
              {t("progress.week.viewAllTime")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[44px]"
              onClick={onClearDeck}
            >
              {t("progress.hub.allDecksCaption")}
            </Button>
          </div>
        </div>
      )}

      {/* Streak summary + Freeze bar + Month grid */}
      <StreakView
        embedded
        showTitle={false}
        allDecksCaption={deckId !== null}
        dayMetrics={dayMetrics}
        onPeriodChange={handlePeriodChange}
      />

      {/* Monthly milestone / distinction */}
      {motivation && (
        <section
          data-testid="month-milestone-section"
          aria-labelledby="month-milestone-heading"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="month-milestone-heading"
              className="scholar-heading-rule pb-1.5 text-base font-semibold tracking-tight text-foreground"
            >
              {t(styleKey("motivation.quests.monthlyHeading", style))}
            </h2>
            {deckId !== null && (
              <span className="rounded-md border border-border/70 bg-secondary/45 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {t("progress.hub.allDecksCaption")}
              </span>
            )}
          </div>

          <MonthlyBadgeCard
            badge={motivation.monthly_badge}
            earnedBadges={motivation.earned_monthly_badges}
            style={style}
            reducedMotion={reducedMotion}
            behindSummary={
              monthBehindStats ? (
                <div
                  data-testid="month-milestone-behind"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tnum"
                >
                  <span>
                    {tn("progress.month.activeDays", monthBehindStats.activeDays, {
                      count: formatNumber(monthBehindStats.activeDays),
                    })}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t("progress.month.leftThisMonth", {
                      count: formatNumber(monthBehindStats.leftCount),
                    })}
                  </span>
                  {(monthBehindStats.monthXp > 0 || monthBehindStats.monthReviews > 0) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t("progress.month.monthlyTotals", {
                          xp: formatNumber(monthBehindStats.monthXp),
                          reviews: formatNumber(monthBehindStats.monthReviews),
                        })}
                      </span>
                    </>
                  )}
                  {monthBehindStats.monthMinutes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t("progress.month.monthlyStudyTime", {
                          time: formatStudyTime(monthBehindStats.monthMinutes),
                        })}
                      </span>
                    </>
                  )}
                </div>
              ) : undefined
            }
          />
        </section>
      )}

      {/* 30-day trends: Retention over time + 30-day Forecast */}
      {tauri && (
        <section
          data-testid="month-trends-section"
          aria-label={t("progress.month.trendsAria")}
          className="grid grid-cols-1 gap-6 md:grid-cols-2"
        >
          <div className="rounded-[14px] border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-medium text-foreground">
              {t("stats.panel.retention")}
            </h2>
            {!stats30 ? (
              <div className="h-[220px] rounded-lg bg-muted/40" />
            ) : isBrandNewEmpty || stats30.retention_weekly.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("progress.month.noTrendsYet")}</p>
            ) : (
              <RetentionChart
                weekly={stats30.retention_weekly.slice(-6)}
                goalPct={stats30.retention_goal_pct}
                day0Ms={stats30.day0_ms}
                dates={stats30.dates}
              />
            )}
          </div>

          <div className="rounded-[14px] border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-medium text-foreground">
              {t("stats.panel.forecast")}
            </h2>
            {!stats30 ? (
              <div className="h-[200px] rounded-lg bg-muted/40" />
            ) : isBrandNewEmpty ? (
              <p className="text-sm text-muted-foreground">{t("stats.noCards")}</p>
            ) : (
              <ForecastChart
                forecast={stats30.forecast}
                backlogCount={stats30.backlog_count}
                today={stats30.today}
                onDrill={onDrillToBrowse}
                deckName={selectedDeckName}
                days={30}
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
