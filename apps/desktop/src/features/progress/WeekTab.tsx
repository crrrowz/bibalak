import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DeckSummary, QuestMetric, WeekDayPointDto } from "@bibalak/ipc-types";
import { Button } from "@/components/ui/button";
import { GoldIcon, KnowledgePointsIcon } from "@/components/icons/progress";
import { AnswerButtonsChart } from "@/components/stats/AnswerButtonsChart";
import { ForecastChart } from "@/components/stats/ForecastChart";
import { HourlyChart } from "@/components/stats/HourlyChart";
import {
  axisProps,
  categorical,
  gridProps,
  tooltipCursor,
  tooltipItemStyle,
  tooltipLabelStyle,
  tooltipStyle,
} from "@/components/stats/chartTheme";
import { useMotivationState } from "@/features/motivation/useMotivation";
import { formatQuestGold, formatQuestTitle } from "@/features/quests/questFormatting";
import { QuestStyleIcon } from "@/features/quests/questIcons";
import { formatDate, formatNumber, t, tn } from "@/lib/i18n";
import { ipc, isTauri } from "@/lib/ipc";
import { useReducedMotion } from "@/lib/motion";
import { queryKeys } from "@/lib/queryKeys";
import { styleKey } from "@/lib/styles/styleKey";
import { cn } from "@/lib/utils";
import { useStyle } from "@/stores/style";
import { useProgressWindow } from "./useProgressWindow";

export interface WeekTabProps {
  deckId: number | null;
  decks: DeckSummary[];
  onClearDeck: () => void;
  onViewAllTime: () => void;
  onDrillToBrowse: (query: string) => void;
}

function isoToLocalDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function weekdayShortLabel(iso: string): string {
  return formatDate(isoToLocalDate(iso), { weekday: "short" });
}

function dayMetricValue(day: WeekDayPointDto, metric: QuestMetric): number {
  switch (metric) {
    case "reviews":
      return day.reviews;
    case "new_cards":
      return day.new_cards_learned;
    case "minutes":
      return Math.round(day.time_ms / 60_000);
    case "active_days":
      return day.reviews > 0 || day.tasks_completed > 0 || day.habits_completed > 0 ? 1 : 0;
    case "tasks_or_habits":
      return day.tasks_completed + day.habits_completed;
    case "tasks":
      return day.tasks_completed;
    case "habits":
      return day.habits_completed;
    case "xp":
      return day.xp;
  }
}

function countElapsedDays(days: WeekDayPointDto[], todayIdx: number | undefined): number {
  if (todayIdx === undefined) return 7;
  let count = 0;
  for (const d of days) {
    if (d.day_index - 1 < todayIdx) count += 1;
  }
  return Math.max(1, count || 7);
}

function formatWeekDuration(timeMs: number): string {
  const minutes = Math.round(timeMs / 60_000);
  if (minutes >= 60) {
    return t("stats.unit.hours", {
      n: formatNumber(minutes / 60, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    });
  }
  return t("stats.unit.minutes", { n: formatNumber(minutes) });
}

/**
 * Progress Hub `Week` tab (`PROG3-WEEK`):
 * current ISO week (`Mon–Sun`) KPI tiles, collection-wide weekly challenge
 * with 7 day bars and daily pace breakdown, daily activity chart, 7-day
 * forecast (`ForecastChart 0..=6`), and 7-day answer buttons + hourly pattern.
 */
export function WeekTab({
  deckId,
  decks,
  onClearDeck,
  onViewAllTime,
  onDrillToBrowse,
}: WeekTabProps) {
  const tauri = isTauri();
  const style = useStyle((s) => s.style);
  const reducedMotion = Boolean(useReducedMotion());

  const scopedWindowQuery = useProgressWindow(deckId);
  const allWindowQuery = useProgressWindow(null, deckId !== null);
  const motivationQuery = useMotivationState();
  const stats7dQuery = useQuery({
    queryKey: queryKeys.stats(deckId, 7),
    queryFn: () => ipc.getStats(deckId, 7),
    enabled: tauri,
  });
  const stats30dQuery = useQuery({
    queryKey: queryKeys.stats(deckId, 30),
    queryFn: () => ipc.getStats(deckId, 30),
    enabled: tauri,
  });

  const scopedWin = scopedWindowQuery.data ?? null;
  const collectionWin = deckId === null ? scopedWin : (allWindowQuery.data ?? null);
  const motivation = motivationQuery.data ?? null;
  const stats7d = stats7dQuery.data ?? null;
  const stats30d = stats30dQuery.data ?? null;

  const selectedDeckName = useMemo(
    () => (deckId !== null ? (decks.find((d) => d.id === deckId)?.name ?? null) : null),
    [deckId, decks],
  );

  const priorWeekDeltaPct = useMemo(() => {
    if (!scopedWin || !stats30d) return null;
    const prevStart = scopedWin.week_start_day - 7;
    const prevEnd = scopedWin.week_start_day - 1;
    const prevReviews = stats30d.reviews
      .filter((r) => r.day >= prevStart && r.day <= prevEnd)
      .reduce((sum, r) => sum + r.count, 0);
    if (prevReviews <= 0) return null;
    return Math.round(((scopedWin.week_reviews - prevReviews) / prevReviews) * 100);
  }, [scopedWin, stats30d]);

  const weeklyXp = useMemo(
    () => (scopedWin?.week_days ?? []).reduce((sum, d) => sum + d.xp, 0),
    [scopedWin],
  );

  const activityChartData = useMemo(() => {
    return (scopedWin?.week_days ?? []).map((d) => ({
      date: d.date,
      label: weekdayShortLabel(d.date),
      reviews: d.reviews,
      xp: d.xp,
    }));
  }, [scopedWin]);

  const dailyAvgReviews = useMemo(() => {
    if (!scopedWin) return 0;
    const elapsedDays = countElapsedDays(scopedWin.week_days, stats7d?.today);
    return Math.round(scopedWin.week_reviews / elapsedDays);
  }, [scopedWin, stats7d?.today]);

  if (scopedWindowQuery.isLoading && !scopedWin) {
    return (
      <div data-testid="week-tab-loading" className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl border border-border bg-card p-4" />
          ))}
        </div>
        <div className="h-44 rounded-xl border border-border bg-card p-4" />
      </div>
    );
  }

  const retentionPct = stats7d?.retention_pct ?? scopedWin?.week_accuracy_pct ?? null;
  const retentionGoal = stats7d?.retention_goal_pct ?? 90;
  const dailyAvgMin = scopedWin
    ? formatNumber(scopedWin.week_time_ms / 7 / 60_000, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
    : formatNumber(0);

  const deltaLabel =
    priorWeekDeltaPct === null
      ? t("progress.week.noPriorWeek")
      : t("progress.week.vsLastWeek", {
          delta: `${priorWeekDeltaPct > 0 ? "+" : ""}${formatNumber(priorWeekDeltaPct)}%`,
        });

  const weeklyQuest = motivation?.weekly_quest ?? null;
  const challengeDays = collectionWin?.week_days ?? [];
  const challengeBars = weeklyQuest
    ? challengeDays.map((d) => ({
        date: d.date,
        label: weekdayShortLabel(d.date),
        value: dayMetricValue(d, weeklyQuest.metric),
      }))
    : [];
  const maxChallengeBar = Math.max(1, ...challengeBars.map((b) => b.value));

  const CurrencyIcon = style === "scholar" ? KnowledgePointsIcon : GoldIcon;
  const showReward = style !== "default";
  const weeklyClamped = weeklyQuest
    ? Math.max(0, Math.min(weeklyQuest.progress, weeklyQuest.target))
    : 0;
  const weeklyPct =
    weeklyQuest && weeklyQuest.target > 0
      ? Math.min(100, Math.max(0, (weeklyClamped / weeklyQuest.target) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {deckId !== null && selectedDeckName && scopedWin && scopedWin.week_reviews === 0 && (
        <div
          data-testid="week-deck-empty-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card px-4 py-3"
        >
          <p className="text-sm text-muted-foreground">
            {t("progress.week.deckEmpty", { deck: selectedDeckName })}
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

      {/* 1. Weekly Snapshot Strip */}
      <section
        data-testid="week-snapshot"
        aria-label={t("progress.week.snapshotAria")}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
      >
        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.week.reviewsLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {formatNumber(scopedWin?.week_reviews ?? 0)}
          </span>
          <span className="tnum text-xs text-muted-foreground">{deltaLabel}</span>
        </div>

        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.week.retentionLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {retentionPct !== null
              ? `${formatNumber(retentionPct, { maximumFractionDigits: 0 })}%`
              : "—"}
          </span>
          <span className="tnum text-xs text-muted-foreground">
            {t("progress.week.retentionGoal", {
              goal: formatNumber(retentionGoal, { maximumFractionDigits: 0 }),
            })}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.week.timeLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {formatWeekDuration(scopedWin?.week_time_ms ?? 0)}
          </span>
          <span className="tnum text-xs text-muted-foreground">
            {t("progress.week.dailyAvg", { min: dailyAvgMin })}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.week.activeDaysLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {t("progress.week.activeDaysValue", {
              active: formatNumber(scopedWin?.week_active_days ?? 0),
              total: formatNumber(7),
            })}
          </span>
          <span className="text-xs text-muted-foreground">{t("progress.week.activeDaysSub")}</span>
        </div>

        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.week.xpLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {t("progress.week.xpUnit", { xp: formatNumber(weeklyXp) })}
          </span>
          <span className="tnum text-xs text-muted-foreground">
            {t("progress.week.newCardsSub", {
              count: formatNumber(scopedWin?.week_new_cards ?? 0),
            })}
          </span>
        </div>
      </section>

      {/* 2. Weekly Challenge Card (with 7 day bars + pace breakdown) */}
      {motivation && weeklyQuest && (
        <section aria-labelledby="week-challenge-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="week-challenge-heading"
              className="scholar-heading-rule pb-1 text-base font-semibold tracking-tight text-foreground"
            >
              {t(styleKey("motivation.quests.weeklyHeading", style))}
            </h2>
          </div>

          <article
            data-testid="weekly-challenge-card"
            data-completed={weeklyQuest.completed ? "true" : "false"}
            className={cn(
              "space-y-4 rounded-[14px] border border-border bg-card p-4 sm:p-5",
              weeklyQuest.completed && "border-primary/45 bg-primary/5",
            )}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-[140px] flex-1 items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                  <QuestStyleIcon style={style} className="size-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-sm font-semibold text-foreground">
                    {formatQuestTitle(weeklyQuest)}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {tn("motivation.quests.daysRemaining", motivation.days_remaining_in_week)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {deckId !== null && (
                  <span className="rounded-md border border-border/70 bg-secondary/45 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {t("progress.hub.allDecksCaption")}
                  </span>
                )}
                {showReward && (
                  <span
                    data-testid="quest-reward-chip"
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium tnum",
                      style === "game"
                        ? "border-[hsl(var(--game-gold)/0.35)] bg-[hsl(var(--game-gold)/0.1)] text-[hsl(var(--game-gold))]"
                        : "border-[hsl(var(--scholar-accent)/0.3)] bg-[hsl(var(--scholar-accent)/0.08)] text-[hsl(var(--scholar-accent))]",
                    )}
                  >
                    <CurrencyIcon className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{formatQuestGold(weeklyQuest.reward_gold_cents, style)}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div
                role="progressbar"
                aria-label={formatQuestTitle(weeklyQuest)}
                aria-valuenow={weeklyClamped}
                aria-valuemin={0}
                aria-valuemax={weeklyQuest.target}
                className="h-2.5 flex-1 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className={cn(
                    "h-full rounded-full bg-primary",
                    reducedMotion ? "transition-none" : "transition-[width] duration-300",
                  )}
                  style={{ width: `${weeklyPct}%` }}
                />
              </div>
              <span className="tnum shrink-0 text-xs font-semibold text-foreground">
                {t("motivation.quests.progress", {
                  done: formatNumber(weeklyClamped),
                  target: formatNumber(weeklyQuest.target),
                })}
              </span>
            </div>

            {/* 7 day contribution bars from ProgressWindowDto */}
            {challengeBars.length > 0 && (
              <div
                data-testid="weekly-challenge-bars"
                className="grid grid-cols-7 gap-2 border-t border-border/60 pt-3"
              >
                {challengeBars.map((bar) => {
                  const barHeightPct =
                    bar.value > 0
                      ? Math.max(12, Math.round((bar.value / maxChallengeBar) * 100))
                      : 0;
                  return (
                    <div
                      key={bar.date}
                      data-testid="weekly-challenge-day-bar"
                      data-value={bar.value}
                      className="flex flex-col items-center gap-1"
                    >
                      <span className="tnum text-[11px] font-medium text-muted-foreground">
                        {formatNumber(bar.value)}
                      </span>
                      <div className="flex h-12 w-full max-w-[28px] items-end rounded-md bg-secondary/70 p-0.5">
                        <div
                          className={cn(
                            "w-full rounded-sm bg-primary",
                            reducedMotion ? "transition-none" : "transition-[height] duration-300",
                          )}
                          style={{ height: `${barHeightPct}%` }}
                        />
                      </div>
                      <span className="text-[11px] text-muted-foreground">{bar.label}</span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs text-muted-foreground tnum">
              <span>
                {weeklyQuest.completed
                  ? t("progress.week.paceDone", {
                      avg: formatNumber(
                        Math.round(
                          weeklyQuest.progress / Math.max(1, collectionWin?.week_active_days ?? 1),
                        ),
                      ),
                    })
                  : t("progress.week.paceRemaining", {
                      remaining: formatNumber(
                        Math.max(0, weeklyQuest.target - weeklyQuest.progress),
                      ),
                      perDay: formatNumber(
                        Math.ceil(
                          Math.max(0, weeklyQuest.target - weeklyQuest.progress) /
                            Math.max(1, motivation.days_remaining_in_week),
                        ),
                      ),
                      days: formatNumber(Math.max(1, motivation.days_remaining_in_week)),
                    })}
              </span>
              <span>
                {collectionWin?.week_accuracy_pct != null
                  ? t("progress.today.accuracy", {
                      pct: formatNumber(collectionWin.week_accuracy_pct, {
                        maximumFractionDigits: 0,
                      }),
                    })
                  : t("progress.today.noAccuracy")}{" "}
                · {formatWeekDuration(collectionWin?.week_time_ms ?? 0)}
              </span>
            </div>
          </article>
        </section>
      )}

      {/* 3. Daily Activity + Next 7 Days Forecast */}
      <div className="grid gap-6 md:grid-cols-2">
        <section
          data-testid="week-daily-activity"
          className="rounded-[14px] border border-border bg-card p-5"
        >
          <h2 className="mb-4 text-sm font-medium text-foreground">
            {t("progress.week.dailyActivityTitle")}
          </h2>
          {!scopedWin || scopedWin.week_reviews === 0 || activityChartData.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("stats.noReviews")}</p>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart
                data={activityChartData}
                margin={{ top: 4, right: 4, bottom: 0, left: -20 }}
              >
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} interval={0} />
                <YAxis allowDecimals={false} {...axisProps} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  itemStyle={tooltipItemStyle}
                  labelStyle={tooltipLabelStyle}
                  cursor={tooltipCursor}
                />
                {dailyAvgReviews > 0 && (
                  <ReferenceLine
                    y={dailyAvgReviews}
                    stroke={categorical[1]}
                    strokeDasharray="4 4"
                    label={{
                      value: `${t("progress.week.avgLabel")} ${formatNumber(dailyAvgReviews)}`,
                      position: "insideTopRight",
                      fontSize: 11,
                      fill: "hsl(var(--muted-foreground))",
                    }}
                  />
                )}
                <Bar dataKey="reviews" fill={categorical[0]} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </section>

        <section
          data-testid="week-forecast-card"
          className="rounded-[14px] border border-border bg-card p-5"
        >
          <h2 className="mb-4 text-sm font-medium text-foreground">
            {t("progress.week.forecast7Title")}
          </h2>
          {stats7d ? (
            <ForecastChart
              forecast={stats7d.forecast}
              backlogCount={stats7d.backlog_count}
              today={stats7d.today}
              days={6}
              onDrill={onDrillToBrowse}
              deckName={selectedDeckName}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t("stats.noReviews")}</p>
          )}
        </section>
      </div>

      {/* 4. Weekly Answer Buttons + Hourly Pattern */}
      {stats7d && (
        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-[14px] border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-medium text-foreground">
              {t("progress.week.answers7Title")}
            </h2>
            <AnswerButtonsChart
              buttons={stats7d.answer_buttons}
              onDrill={onDrillToBrowse}
              deckName={selectedDeckName}
              rangeDays={7}
            />
          </section>
          <section className="rounded-[14px] border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-medium text-foreground">
              {t("progress.week.hourly7Title")}
            </h2>
            <HourlyChart hourly={stats7d.hourly} />
          </section>
        </div>
      )}
    </div>
  );
}
