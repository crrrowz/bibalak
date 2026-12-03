import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Compass, Pencil, Play } from "lucide-react";
import type { DeckSummary, QuestDto, TodayBreakdownDto } from "@bibalak/ipc-types";
import { HourlyChart } from "@/components/stats/HourlyChart";
import { forecastQuery, leechQuery } from "@/components/stats/statQuery";
import { Button } from "@/components/ui/button";
import { GoalRing } from "@/features/motivation/GoalRing";
import {
  DAILY_GOAL_XP_CHOICES,
  useMotivationState,
  useSetDailyGoal,
} from "@/features/motivation/useMotivation";
import { QuestCard } from "@/features/quests/QuestCard";
import { formatQuestTitle } from "@/features/quests/questFormatting";
import { formatNumber, t } from "@/lib/i18n";
import { ipc, isTauri } from "@/lib/ipc";
import { useReducedMotion } from "@/lib/motion";
import { queryKeys } from "@/lib/queryKeys";
import { styleKey } from "@/lib/styles/styleKey";
import { useOptionalNavigate } from "@/lib/useOptionalNavigate";
import { cn } from "@/lib/utils";
import { useStyle } from "@/stores/style";
import { computeSuggestedNext, type SuggestedNextItem } from "./suggestedNext";
import { useProgressSummary } from "./useProgressSummary";
import { useProgressWindow } from "./useProgressWindow";

export interface TodayTabProps {
  deckId: number | null;
  decks: DeckSummary[];
  onClearDeck: () => void;
  onDrillToBrowse: (query: string) => void;
}

function formatMinutesDecimal(timeMs: number): string {
  const mins = timeMs / 60_000;
  return formatNumber(mins, {
    minimumFractionDigits: mins > 0 && mins < 10 ? 1 : 0,
    maximumFractionDigits: 1,
  });
}

function buildBehindStats(
  quest: QuestDto,
  today: TodayBreakdownDto,
  newDueLeft: number,
  tasksRewarded: number,
  tasksCap: number,
): string[] {
  const accStr =
    today.accuracy_pct !== null
      ? `${formatNumber(today.accuracy_pct, { maximumFractionDigits: 0 })}%`
      : "—";
  const minsStr = t("stats.unit.minutes", { n: formatMinutesDecimal(today.time_ms) });
  const secStr =
    today.reviews > 0
      ? t("progress.today.secPerCard", {
          s: formatNumber(today.time_ms / 1000 / today.reviews, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          }),
        })
      : t("progress.today.noSecPerCard");

  switch (quest.metric) {
    case "reviews": {
      const [again, hard, good, easy] = today.answer_buttons;
      return [
        t("progress.today.behind.reviews", {
          reviews: formatNumber(today.reviews),
          acc: accStr,
          time: minsStr,
          sec: secStr,
        }),
        t("progress.today.behind.buttonsMini", {
          again: formatNumber(again),
          hard: formatNumber(hard),
          good: formatNumber(good),
          easy: formatNumber(easy),
        }),
      ];
    }
    case "new_cards":
      return [
        t("progress.today.behind.newCards", {
          learned: formatNumber(today.new_cards_learned),
          left: formatNumber(newDueLeft),
          acc: accStr,
        }),
      ];
    case "minutes": {
      const pace =
        today.time_ms > 0
          ? formatNumber(today.reviews / (today.time_ms / 60_000), {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })
          : formatNumber(0);
      return [
        t("progress.today.behind.minutes", {
          minutes: minsStr,
          reviews: formatNumber(today.reviews),
          pace,
        }),
      ];
    }
    case "xp":
      return [
        t("progress.today.behind.xp", {
          reviews: formatNumber(today.xp_reviews),
          tasks: formatNumber(today.xp_tasks),
          habits: formatNumber(today.xp_habits),
        }),
      ];
    case "tasks":
      return [
        t("progress.today.behind.tasks", {
          done: formatNumber(today.tasks_completed),
          rewarded: formatNumber(tasksRewarded),
          cap: formatNumber(tasksCap),
        }),
      ];
    case "habits":
      return [
        t("progress.today.behind.habits", {
          done: formatNumber(today.habits_completed),
          xp: formatNumber(today.xp_habits),
        }),
      ];
    default:
      return [];
  }
}

/**
 * Progress Hub `Today` tab (`PROG3-TODAY`):
 * today's KPI snapshot from `ProgressWindowDto.today`, 3 daily challenges
 * with behind-the-numbers telemetry and quick actions, deterministic offline
 * "Suggested next" cards, and today's answer buttons + hourly reviews.
 */
export function TodayTab({ deckId, decks, onClearDeck, onDrillToBrowse }: TodayTabProps) {
  const tauri = isTauri();
  const style = useStyle((s) => s.style);
  const reducedMotion = Boolean(useReducedMotion());
  const navigate = useOptionalNavigate();

  const windowQuery = useProgressWindow(deckId);
  const motivationQuery = useMotivationState();
  const summaryQuery = useProgressSummary();
  const statsQuery = useQuery({
    queryKey: queryKeys.stats(deckId, 1),
    queryFn: () => ipc.getStats(deckId, 1),
    enabled: tauri,
  });
  const setGoalMut = useSetDailyGoal();
  const [goalMenuOpen, setGoalMenuOpen] = useState(false);
  const goalPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!goalMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (goalPopoverRef.current && !goalPopoverRef.current.contains(e.target as Node)) {
        setGoalMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setGoalMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [goalMenuOpen]);

  const nonFilteredDecks = useMemo(() => decks.filter((d) => !d.is_filtered), [decks]);
  const selectedDeck = useMemo(
    () => (deckId !== null ? (nonFilteredDecks.find((d) => d.id === deckId) ?? null) : null),
    [deckId, nonFilteredDecks],
  );
  const scopedDecks = useMemo(() => {
    if (deckId === null) return nonFilteredDecks;
    if (!selectedDeck) return [];
    return nonFilteredDecks.filter(
      (d) => d.id === selectedDeck.id || d.name.startsWith(`${selectedDeck.name}::`),
    );
  }, [deckId, nonFilteredDecks, selectedDeck]);

  const newDueLeft = useMemo(() => {
    if (deckId !== null) return selectedDeck?.new_count ?? 0;
    const topLevel = nonFilteredDecks.filter((d) => d.parent_id === null);
    const source = topLevel.length > 0 ? topLevel : nonFilteredDecks;
    return source.reduce((s, d) => s + d.new_count, 0);
  }, [deckId, nonFilteredDecks, selectedDeck]);

  const nextDueDeck = useMemo(() => {
    return (
      scopedDecks
        .filter((d) => d.new_count + d.learning_count + d.review_count > 0)
        .sort(
          (a, b) =>
            b.new_count +
            b.learning_count +
            b.review_count -
            (a.new_count + a.learning_count + a.review_count),
        )[0] ?? null
    );
  }, [scopedDecks]);

  const today = windowQuery.data?.today ?? null;
  const motivation = motivationQuery.data ?? null;
  const summary = summaryQuery.data ?? null;
  const stats = statsQuery.data ?? null;

  const suggestions = useMemo(
    () =>
      computeSuggestedNext({
        decks,
        selectedDeckId: deckId,
        motivation,
        today,
        coach: stats?.coach ?? null,
      }),
    [decks, deckId, motivation, today, stats?.coach],
  );

  if (windowQuery.isLoading && !today) {
    return (
      <div data-testid="today-tab-loading" className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl border border-border bg-card p-4" />
          ))}
        </div>
        <div className="h-40 rounded-xl border border-border bg-card p-4" />
      </div>
    );
  }

  const goalLabelKey =
    style === "game"
      ? "motivation.goal.label.game"
      : style === "scholar"
        ? "motivation.goal.label.scholar"
        : "motivation.goal.label.default";

  const goalReachedKey =
    style === "game"
      ? "motivation.goal.reached.game"
      : style === "scholar"
        ? "motivation.goal.reached.scholar"
        : "motivation.goal.reached.default";

  const secPerCardText =
    today && today.reviews > 0
      ? t("progress.today.secPerCard", {
          s: formatNumber(today.time_ms / 1000 / today.reviews, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          }),
        })
      : t("progress.today.noSecPerCard");

  const accuracyText =
    today && today.accuracy_pct !== null
      ? t("progress.today.accuracy", {
          pct: formatNumber(today.accuracy_pct, { maximumFractionDigits: 0 }),
        })
      : t("progress.today.noAccuracy");

  const tasksRewarded = summary?.tasks_rewarded_today ?? today?.tasks_completed ?? 0;
  const tasksCap = summary?.task_reward_daily_cap ?? 10;

  const studyDeck = (target: DeckSummary | null) => {
    if (!target || !navigate) return;
    navigate("/study/$deckId" as never, { deckId: target.id } as never);
  };

  const quickActionFor = (quest: QuestDto): { label: string; onClick: () => void } | undefined => {
    if (quest.completed) return undefined;
    if (quest.metric === "tasks") {
      return {
        label: t("progress.today.action.openMatrix"),
        onClick: () => navigate?.("/plan/matrix" as never),
      };
    }
    if (quest.metric === "habits") {
      return {
        label: t("progress.today.action.openHabits"),
        onClick: () => navigate?.("/plan/habits"),
      };
    }
    if (nextDueDeck) {
      return {
        label: t("progress.today.action.study"),
        onClick: () => studyDeck(nextDueDeck),
      };
    }
    if (quest.metric === "xp") {
      return {
        label: t("progress.today.action.openMatrix"),
        onClick: () => navigate?.("/plan/matrix" as never),
      };
    }
    return undefined;
  };

  const renderSuggestionCard = (item: SuggestedNextItem, index: number) => {
    const deckScopeName = selectedDeck?.name ?? null;
    switch (item.kind) {
      case "new_user":
        return (
          <div
            key={`new-${index}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card p-4"
          >
            <p className="text-sm text-foreground">{t("progress.today.suggested.newUser")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                className="min-h-[44px]"
                onClick={() => navigate?.("/add")}
              >
                {t("progress.today.suggested.addNote")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => navigate?.("/")}
              >
                {t("progress.today.suggested.importDeck")}
              </Button>
            </div>
          </div>
        );

      case "closest_challenge": {
        const title = formatQuestTitle(item.quest);
        const text =
          item.targetDeck !== null
            ? t("progress.today.suggested.closestStudyDeck", {
                remaining: formatNumber(item.remaining),
                title,
                minutes: formatNumber(item.estimatedMinutes),
                deck: item.targetDeck.name,
                due: formatNumber(
                  item.targetDeck.new_count +
                    item.targetDeck.learning_count +
                    item.targetDeck.review_count,
                ),
              })
            : item.actionKind === "study"
              ? t("progress.today.suggested.closestStudy", {
                  remaining: formatNumber(item.remaining),
                  title,
                  minutes: formatNumber(item.estimatedMinutes),
                })
              : t("progress.today.suggested.closestPlan", {
                  remaining: formatNumber(item.remaining),
                  title,
                  minutes: formatNumber(item.estimatedMinutes),
                });

        return (
          <div
            key={`closest-${item.quest.id}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card p-4"
          >
            <p className="min-w-0 flex-1 text-sm text-foreground tnum">{text}</p>
            {item.actionKind === "study" && item.targetDeck ? (
              <Button
                type="button"
                size="sm"
                className="min-h-[44px]"
                onClick={() => studyDeck(item.targetDeck)}
              >
                <Play className="size-3.5" aria-hidden="true" />
                <span>
                  {t("progress.today.suggested.studyDeck", { deck: item.targetDeck.name })}
                </span>
              </Button>
            ) : item.actionKind === "matrix" ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => navigate?.("/plan/matrix" as never)}
              >
                {t("progress.today.action.openMatrix")}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => navigate?.("/plan/habits")}
              >
                {t("progress.today.action.openHabits")}
              </Button>
            )}
          </div>
        );
      }

      case "start_today":
        return (
          <div
            key={`start-${item.targetDeck.id}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card p-4"
          >
            <p className="min-w-0 flex-1 text-sm text-foreground tnum">
              {t("progress.today.suggested.startToday", {
                deck: item.targetDeck.name,
                due: formatNumber(item.dueCount),
              })}
            </p>
            <Button
              type="button"
              size="sm"
              className="min-h-[44px]"
              onClick={() => studyDeck(item.targetDeck)}
            >
              <Play className="size-3.5" aria-hidden="true" />
              <span>{t("progress.today.suggested.studyDeck", { deck: item.targetDeck.name })}</span>
            </Button>
          </div>
        );

      case "overdue":
        return (
          <div
            key={`overdue-${index}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card p-4"
          >
            <p className="min-w-0 flex-1 text-sm text-foreground tnum">
              {t("progress.today.suggested.overdue", {
                count: formatNumber(item.overdueCount),
                daily: formatNumber(item.suggestedDaily),
              })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {item.targetDeck && (
                <Button
                  type="button"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => studyDeck(item.targetDeck)}
                >
                  <Play className="size-3.5" aria-hidden="true" />
                  <span>
                    {t("progress.today.suggested.studyDeck", { deck: item.targetDeck.name })}
                  </span>
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-[44px]"
                onClick={() =>
                  onDrillToBrowse(
                    forecastQuery(null, stats?.today ?? today?.day_index ?? 0, deckScopeName),
                  )
                }
              >
                {t("progress.today.suggested.viewOverdue")}
              </Button>
            </div>
          </div>
        );

      case "leeches":
        return (
          <div
            key={`leeches-${index}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card p-4"
          >
            <p className="min-w-0 flex-1 text-sm text-foreground tnum">
              {t("progress.today.suggested.leeches", {
                count: formatNumber(item.leechCount),
                minutes: formatNumber(item.weeklyMinutes),
              })}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[44px]"
              onClick={() => onDrillToBrowse(leechQuery(deckScopeName))}
            >
              {t("progress.today.suggested.inspectLeeches")}
            </Button>
          </div>
        );

      case "caught_up_goal":
        return (
          <div
            key={`goal-${index}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card p-4"
          >
            <p className="min-w-0 flex-1 text-sm text-foreground tnum">
              {t("progress.today.suggested.caughtUpGoal", {
                xp: formatNumber(item.remainingXp),
              })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => navigate?.("/plan/matrix" as never)}
              >
                {t("progress.today.action.openMatrix")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-[44px]"
                onClick={() => navigate?.("/plan/habits")}
              >
                {t("progress.today.action.openHabits")}
              </Button>
            </div>
          </div>
        );

      case "all_done":
        return (
          <div
            key={`done-${index}`}
            className="rounded-[14px] border border-border bg-card p-4 text-sm text-muted-foreground"
          >
            {t("progress.today.suggested.allDone")}
          </div>
        );
    }
  };

  const buttons = today?.answer_buttons ?? [0, 0, 0, 0];
  const totalButtons = buttons[0] + buttons[1] + buttons[2] + buttons[3];
  const buttonEntries = [
    {
      key: "again",
      label: t("rating.again"),
      count: buttons[0],
      colorClass: "bg-[hsl(var(--again))]",
    },
    {
      key: "hard",
      label: t("rating.hard"),
      count: buttons[1],
      colorClass: "bg-[hsl(var(--hard))]",
    },
    {
      key: "good",
      label: t("rating.good"),
      count: buttons[2],
      colorClass: "bg-[hsl(var(--good))]",
    },
    {
      key: "easy",
      label: t("rating.easy"),
      count: buttons[3],
      colorClass: "bg-[hsl(var(--easy))]",
    },
  ];

  return (
    <div className="space-y-6">
      {deckId !== null && selectedDeck && today && today.reviews === 0 && (
        <div
          data-testid="today-deck-empty-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card px-4 py-3"
        >
          <p className="text-sm text-muted-foreground">
            {t("progress.today.deckEmpty", { deck: selectedDeck.name })}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-[44px]"
            onClick={onClearDeck}
          >
            {t("progress.today.switchAllDecks")}
          </Button>
        </div>
      )}

      {/* 1. Today's Snapshot Strip */}
      <section
        data-testid="today-snapshot"
        aria-label={t("progress.today.snapshotAria")}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
      >
        {/* Daily Goal tile */}
        <div className="flex flex-col justify-between gap-2 rounded-[14px] border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3">
              <GoalRing
                earned={motivation?.today_xp ?? 0}
                goal={motivation?.daily_goal_xp ?? 10}
                size={48}
              />
              <div className="min-w-0 space-y-1">
                <div className="relative" ref={goalPopoverRef}>
                  <button
                    type="button"
                    aria-label={t("motivation.goal.change")}
                    aria-expanded={goalMenuOpen}
                    onClick={() => setGoalMenuOpen((open) => !open)}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-border/70 bg-secondary/40 px-2 py-0.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="tnum">
                      {t("motivation.goal.progress", {
                        earned: formatNumber(motivation?.today_xp ?? 0),
                        goal: formatNumber(motivation?.daily_goal_xp ?? 10),
                      })}
                    </span>
                    <Pencil className="size-3 text-muted-foreground" aria-hidden="true" />
                  </button>
                  {goalMenuOpen && (
                    <div
                      role="dialog"
                      aria-label={t(goalLabelKey)}
                      className="glass-panel absolute start-0 top-full z-30 mt-1.5 min-w-[168px] rounded-lg border border-border p-1.5 shadow-md"
                    >
                      <p className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                        {t(goalLabelKey)}
                      </p>
                      <div className="space-y-0.5">
                        {DAILY_GOAL_XP_CHOICES.map((choice) => {
                          const active = motivation?.daily_goal_xp === choice;
                          return (
                            <button
                              key={choice}
                              type="button"
                              disabled={setGoalMut.isPending}
                              onClick={() => {
                                setGoalMut.mutate(choice);
                                setGoalMenuOpen(false);
                              }}
                              className={cn(
                                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                active
                                  ? "bg-accent font-semibold text-foreground"
                                  : "text-foreground",
                              )}
                            >
                              <span className="tnum">
                                {t("motivation.goal.option", { xp: formatNumber(choice) })}
                              </span>
                              {active && (
                                <Check className="size-3.5 text-primary" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                <p
                  className={cn(
                    "text-xs tnum",
                    motivation?.goal_met_today
                      ? style === "game"
                        ? "font-medium text-[hsl(var(--game-xp))]"
                        : "font-medium text-primary"
                      : "text-muted-foreground",
                  )}
                >
                  {motivation?.goal_met_today
                    ? t(goalReachedKey)
                    : t("motivation.goal.remaining", {
                        xp: formatNumber(
                          Math.max(
                            0,
                            (motivation?.daily_goal_xp ?? 10) - (motivation?.today_xp ?? 0),
                          ),
                        ),
                      })}
                </p>
              </div>
            </div>
            {deckId !== null && (
              <span className="rounded-md border border-border/70 bg-secondary/45 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {t("progress.hub.allDecksCaption")}
              </span>
            )}
          </div>
        </div>

        {/* Reviews today */}
        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.today.reviewsLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {formatNumber(today?.reviews ?? 0)}
          </span>
          <span className="tnum text-xs text-muted-foreground">{accuracyText}</span>
        </div>

        {/* Study time today */}
        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.today.timeLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {t("stats.unit.minutes", { n: formatMinutesDecimal(today?.time_ms ?? 0) })}
          </span>
          <span className="tnum text-xs text-muted-foreground">{secPerCardText}</span>
        </div>

        {/* New cards today */}
        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("progress.today.newCardsLabel")}
          </span>
          <span className="tnum text-2xl font-semibold text-foreground">
            {formatNumber(today?.new_cards_learned ?? 0)}
          </span>
          <span className="tnum text-xs text-muted-foreground">
            {t("progress.today.newDueLeft", { count: formatNumber(newDueLeft) })}
          </span>
        </div>

        {/* XP split */}
        <div className="flex flex-col justify-between gap-1 rounded-[14px] border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t("progress.today.xpSplitLabel")}
            </span>
            {deckId !== null && (
              <span className="rounded-md border border-border/70 bg-secondary/45 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {t("progress.hub.allDecksCaption")}
              </span>
            )}
          </div>
          <p className="tnum text-xs font-medium text-foreground">
            {t("progress.today.xpSplitDetail", {
              reviews: formatNumber(today?.xp_reviews ?? 0),
              tasks: formatNumber(today?.xp_tasks ?? 0),
              habits: formatNumber(today?.xp_habits ?? 0),
            })}
          </p>
          <span className="tnum text-xs text-muted-foreground">
            {t("progress.today.tasksCap", {
              done: formatNumber(tasksRewarded),
              cap: formatNumber(tasksCap),
            })}
          </span>
        </div>
      </section>

      {/* 2. Daily Challenges (with numbers behind) */}
      {motivation && (
        <section aria-labelledby="today-challenges-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="today-challenges-heading"
              className="scholar-heading-rule pb-1 text-base font-semibold tracking-tight text-foreground"
            >
              {t(styleKey("motivation.quests.dailyHeading", style))}
            </h2>
            {deckId !== null && (
              <span className="rounded-md border border-border/70 bg-secondary/45 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {t("progress.hub.allDecksCaption")}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {motivation.daily_quests.map((quest) => (
              <QuestCard
                key={quest.id}
                quest={quest}
                style={style}
                reducedMotion={reducedMotion}
                behindStats={
                  today
                    ? buildBehindStats(quest, today, newDueLeft, tasksRewarded, tasksCap)
                    : undefined
                }
                quickAction={quickActionFor(quest)}
              />
            ))}
          </div>
        </section>
      )}

      {/* 3. Suggested next (deterministic offline rules) */}
      <section
        data-testid="suggested-next-section"
        aria-labelledby="today-suggested-heading"
        className="space-y-3"
      >
        <div className="flex items-center gap-2">
          <Compass className="size-4 text-primary" aria-hidden="true" />
          <h2
            id="today-suggested-heading"
            className="text-base font-semibold tracking-tight text-foreground"
          >
            {t("progress.today.suggestedHeading")}
          </h2>
        </div>
        <div className="space-y-2.5">
          {suggestions.map((item, idx) => renderSuggestionCard(item, idx))}
        </div>
      </section>

      {/* 4. Today's Study Breakdown */}
      <div className="grid gap-6 md:grid-cols-2">
        <section
          data-testid="today-answer-buttons"
          className="rounded-[14px] border border-border bg-card p-5"
        >
          <h2 className="mb-4 text-sm font-medium text-foreground">
            {t("progress.today.answerButtonsTitle")}
          </h2>
          {totalButtons === 0 ? (
            <p className="text-sm text-muted-foreground">{t("progress.today.noReviewsYet")}</p>
          ) : (
            <div className="space-y-3">
              {buttonEntries.map((entry) => {
                const pct = totalButtons > 0 ? Math.round((entry.count / totalButtons) * 100) : 0;
                return (
                  <div key={entry.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">{entry.label}</span>
                      <span className="tnum text-muted-foreground">
                        {formatNumber(entry.count)} ({formatNumber(pct)}%)
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={entry.label}
                      aria-valuemin={0}
                      aria-valuemax={totalButtons}
                      aria-valuenow={entry.count}
                      className="h-2 overflow-hidden rounded-full bg-secondary"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full",
                          entry.colorClass,
                          reducedMotion ? "transition-none" : "transition-[width] duration-300",
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-[14px] border border-border bg-card p-5">
          <h2 className="mb-4 text-sm font-medium text-foreground">
            {t("progress.today.hourlyTitle")}
          </h2>
          {!today || today.reviews === 0 ? (
            <p className="text-sm text-muted-foreground">{t("progress.today.noReviewsYet")}</p>
          ) : (
            <HourlyChart hourly={stats?.hourly ?? []} />
          )}
        </section>
      </div>
    </div>
  );
}
