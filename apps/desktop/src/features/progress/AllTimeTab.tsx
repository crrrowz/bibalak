import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertCircle, BarChart3, RefreshCw, Sparkles } from "lucide-react";
import { motion } from "framer-motion";
import type {
  CoachInput,
  CoachReport,
  DeckSummary,
  MotivationStateDto,
  StatsDto,
} from "@bibalak/ipc-types";
import { EmptyState } from "@/components/EmptyState";
import { AnswerButtonsChart } from "@/components/stats/AnswerButtonsChart";
import { CoachCards } from "@/components/stats/CoachCards";
import { CoachConsentDialog } from "@/components/stats/CoachConsentDialog";
import { CoachPanel } from "@/components/stats/CoachPanel";
import { DeckTable } from "@/components/stats/DeckTable";
import { ForecastChart } from "@/components/stats/ForecastChart";
import { FsrsPanels } from "@/components/stats/FsrsPanels";
import { HourlyChart } from "@/components/stats/HourlyChart";
import { InsightsRow } from "@/components/stats/InsightsRow";
import { MaturityDonut } from "@/components/stats/MaturityDonut";
import { PanelSkeleton } from "@/components/stats/PanelSkeleton";
import { RetentionChart } from "@/components/stats/RetentionChart";
import { StatCards } from "@/components/stats/StatCards";
import { YearHeatmap } from "@/components/stats/YearHeatmap";
import { computeStreaks } from "@/components/stats/heatmapUtils";
import { RANGE_DAYS } from "@/components/stats/statsFilterUtils";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AchievementsPanel } from "@/features/game/depth/AchievementsPanel";
import { useMotivationState } from "@/features/motivation/useMotivation";
import { t } from "@/lib/i18n";
import { errorMessage, ipc, isTauri } from "@/lib/ipc";
import { listItem, staggerList, useReducedMotion } from "@/lib/motion";
import { queryKeys } from "@/lib/queryKeys";
import { useOptionalNavigate } from "@/lib/useOptionalNavigate";
import { cn } from "@/lib/utils";
import type { LocaleKey } from "@/locales/en";
import { useStyle } from "@/stores/style";
import { toast } from "@/stores/toast";
import { PROGRESS_HORIZONS, type ProgressHorizon } from "./progressSearch";

const HORIZON_LABELS: Record<ProgressHorizon, LocaleKey> = {
  "3m": "stats.range.3m",
  "1y": "stats.range.1y",
  all: "stats.range.all",
};

export interface AllTimeTabProps {
  deckId: number | null;
  decks: DeckSummary[];
  horizon: ProgressHorizon;
  onHorizonChange: (horizon: ProgressHorizon) => void;
  onDeckChange: (deckId: number | null) => void;
  onDrillToBrowse: (query: string) => void;
}

/**
 * Progress Hub `All time` tab (`PROG4-ALL`):
 * local `3M · 1Y · All` horizon toggle, lifetime KPI strip and insights,
 * deterministic CoachCards + opt-in AI "Ask the coach", full charts (RTL flex
 * legends), `YearHeatmap` ("Last 52 weeks"), `DeckTable` (`overflow-x-auto`),
 * and style-aware `#achievements` (`Achievements` / `Academic Milestones` /
 * quiet collapsible `Milestones (X / 25)`).
 */
export function AllTimeTab({
  deckId,
  decks,
  horizon,
  onHorizonChange,
  onDeckChange,
  onDrillToBrowse,
}: AllTimeTabProps) {
  const tauri = isTauri();
  const style = useStyle((s) => s.style);
  const reducedMotion = Boolean(useReducedMotion());
  const navigate = useOptionalNavigate();
  const days = RANGE_DAYS[horizon];

  const deckName = useMemo(
    () => (deckId !== null ? (decks.find((d) => d.id === deckId)?.name ?? null) : null),
    [deckId, decks],
  );

  const scopedDecks = useMemo(() => {
    const nonFiltered = decks.filter((d) => !d.is_filtered);
    if (deckId === null) return nonFiltered;
    const selected = nonFiltered.find((d) => d.id === deckId);
    if (!selected) return [];
    return nonFiltered.filter((d) => d.id === deckId || d.name.startsWith(`${selected.name}::`));
  }, [decks, deckId]);

  const fsrsDecksQuery = useQuery({
    queryKey: queryKeys.statsFsrsDecks(
      deckId,
      scopedDecks.map((d) => d.id),
    ),
    enabled: tauri && scopedDecks.length > 0,
    queryFn: async () => {
      const algos = await ipc.listDeckAlgorithms();
      const fsrsIds = new Set(algos.filter((a) => a.algorithm === "fsrs").map((a) => a.deck_id));
      return scopedDecks.filter((d) => fsrsIds.has(d.id)).map((d) => d.name);
    },
  });
  const fsrsDeckNames = fsrsDecksQuery.data ?? [];
  const fsrsConfigLoaded = scopedDecks.length === 0 || fsrsDecksQuery.isSuccess;

  const statsQuery = useQuery({
    queryKey: queryKeys.stats(deckId, days),
    queryFn: () => ipc.getStats(deckId, days),
    enabled: tauri,
    placeholderData: keepPreviousData,
  });

  const motivationQuery = useMotivationState(tauri && deckId === null);

  const aiConfigQuery = useQuery({
    queryKey: queryKeys.aiConfig,
    queryFn: async () => {
      try {
        return (await ipc.aiGetConfig()) ?? null;
      } catch {
        return null;
      }
    },
    enabled: tauri,
  });

  const [coachReport, setCoachReport] = useState<CoachReport | null>(null);
  const [coachInput, setCoachInput] = useState<CoachInput | null>(null);
  const [isCoachDialogOpen, setIsCoachDialogOpen] = useState(false);
  const [isCoachLoading, setIsCoachLoading] = useState(false);

  const handleAskCoach = useCallback(async () => {
    setIsCoachLoading(true);
    try {
      const input = await ipc.getCoachInput(deckId);
      setCoachInput(input);
      setIsCoachDialogOpen(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setIsCoachLoading(false);
    }
  }, [deckId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#achievements") return;
    const el = document.getElementById("achievements");
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    }
  }, [reducedMotion, statsQuery.isSuccess]);

  if (!tauri) {
    return (
      <EmptyState
        icon={BarChart3}
        title={t("decks.noTauri.title")}
        description={t("stats.noTauri.description")}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Local 3M · 1Y · All horizon pill toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label={t("progress.all.horizonAria")}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/50 p-1"
        >
          {PROGRESS_HORIZONS.map((value) => {
            const active = horizon === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => onHorizonChange(value)}
                className={cn(
                  "min-h-[36px] rounded-md px-3 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  reducedMotion ? "transition-none" : "transition-colors",
                  active
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(HORIZON_LABELS[value])}
              </button>
            );
          })}
        </div>
      </div>

      {statsQuery.isError ? (
        <div className="rounded-xl border border-destructive/20 bg-destructive/5 py-12">
          <EmptyState
            icon={AlertCircle}
            title={t("stats.error.title")}
            description={t("stats.error.description")}
            detail={
              errorMessage(statsQuery.error).trim()
                ? t("stats.error.reason", {
                    reason: errorMessage(statsQuery.error).trim(),
                  })
                : undefined
            }
            action={
              <Button variant="outline" size="sm" onClick={() => statsQuery.refetch()}>
                <RefreshCw className="me-2 size-3.5" />
                {t("common.retry")}
              </Button>
            }
          />
        </div>
      ) : statsQuery.data ? (
        <AllTimeDashboard
          stats={statsQuery.data}
          decks={decks}
          deckId={deckId}
          deckName={deckName}
          fsrsDeckNames={fsrsDeckNames}
          fsrsConfigLoaded={fsrsConfigLoaded}
          rangeDays={days}
          onSelectDeck={(id) => onDeckChange(id)}
          onClearDeck={() => onDeckChange(null)}
          onGoToDecks={() => navigate?.("/")}
          onDrill={onDrillToBrowse}
          onAskCoach={handleAskCoach}
          isCoachLoading={isCoachLoading}
          coachReport={coachReport}
          onClearCoachReport={() => setCoachReport(null)}
          motivationStreak={deckId === null ? (motivationQuery.data ?? null) : null}
          reducedMotion={reducedMotion}
        />
      ) : (
        <div className="space-y-6">
          <PanelSkeleton height={88} />
          <PanelSkeleton height={140} />
          <PanelSkeleton height={220} />
        </div>
      )}

      {/* Lifetime Milestones / Achievements (#achievements) */}
      <section id="achievements" data-testid="alltime-achievements" className="scroll-mt-4">
        <AchievementsPanel skinId={style} />
      </section>

      <CoachConsentDialog
        open={isCoachDialogOpen}
        input={coachInput}
        configured={aiConfigQuery.data?.enabled}
        onSuccess={(report) => setCoachReport(report)}
        onClose={() => setIsCoachDialogOpen(false)}
      />
    </div>
  );
}

function AllTimeDashboard({
  stats,
  decks,
  deckId,
  deckName,
  fsrsDeckNames,
  fsrsConfigLoaded,
  rangeDays,
  onSelectDeck,
  onClearDeck,
  onGoToDecks,
  onDrill,
  onAskCoach,
  isCoachLoading,
  coachReport,
  onClearCoachReport,
  motivationStreak,
  reducedMotion,
}: {
  stats: StatsDto;
  decks: DeckSummary[];
  deckId: number | null;
  deckName: string | null;
  fsrsDeckNames: string[];
  fsrsConfigLoaded: boolean;
  rangeDays: number | null;
  onSelectDeck: (deckId: number) => void;
  onClearDeck: () => void;
  onGoToDecks: () => void;
  onDrill: (query: string) => void;
  onAskCoach: () => void;
  isCoachLoading: boolean;
  coachReport: CoachReport | null;
  onClearCoachReport: () => void;
  motivationStreak: MotivationStateDto | null;
  reducedMotion: boolean;
}) {
  const today = stats.today;
  const streaks = useMemo(() => computeStreaks(stats.reviews, today), [stats.reviews, today]);
  const currentStreak = motivationStreak ? motivationStreak.current_streak : streaks.current;
  const longestStreak = motivationStreak ? motivationStreak.best_streak : streaks.longest;
  const containerVariants = reducedMotion ? undefined : staggerList;
  const itemVariants = reducedMotion ? undefined : listItem;

  const filteredDeckIds = useMemo(
    () => decks.filter((d) => d.is_filtered).map((d) => d.id),
    [decks],
  );
  const totalCardsInScope =
    stats.new_count +
    stats.learning_count +
    stats.young_count +
    stats.mature_count +
    stats.suspended_count;

  const isBrandNewEmpty =
    deckId === null &&
    decks.length === 0 &&
    totalCardsInScope === 0 &&
    stats.total_reviews === 0 &&
    stats.deck_stats.length === 0;

  if (isBrandNewEmpty) {
    return (
      <div className="rounded-xl border border-border bg-card py-10">
        <EmptyState
          icon={BarChart3}
          title={t("progress.all.emptyTitle")}
          description={t("progress.all.emptyDescription")}
          action={
            <Button type="button" size="sm" onClick={onGoToDecks}>
              {t("progress.all.goDecks")}
            </Button>
          }
        />
      </div>
    );
  }

  if (deckId !== null && totalCardsInScope === 0 && stats.total_reviews === 0) {
    return (
      <div className="rounded-xl border border-border bg-card py-10">
        <EmptyState
          icon={BarChart3}
          title={t("progress.all.deckNoCards")}
          description={t("progress.all.emptyDescription")}
          action={
            <Button type="button" size="sm" variant="outline" onClick={onClearDeck}>
              {t("progress.today.switchAllDecks")}
            </Button>
          }
        />
      </div>
    );
  }

  const deckCardsOnlyNoReviews =
    deckId !== null && totalCardsInScope > 0 && stats.total_reviews === 0;

  return (
    <motion.div
      variants={containerVariants}
      initial={reducedMotion ? false : "hidden"}
      animate="show"
      className="space-y-6"
    >
      <motion.div variants={itemVariants}>
        <StatCards stats={stats} streak={currentStreak} />
      </motion.div>

      <motion.div variants={itemVariants}>
        <InsightsRow
          reviews={stats.reviews}
          hourly={stats.hourly}
          day0Ms={stats.day0_ms}
          dates={stats.dates}
          longestStreak={longestStreak}
        />
      </motion.div>

      {deckCardsOnlyNoReviews ? (
        <>
          <div className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
            {t("progress.all.deckNoReviews", { deck: deckName ?? "" })}
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <Panel title={t("stats.panel.forecast")}>
              <ForecastChart
                forecast={stats.forecast}
                backlogCount={stats.backlog_count}
                today={today}
                onDrill={onDrill}
                deckName={deckName}
              />
            </Panel>
            <Panel title={t("stats.panel.maturity")}>
              <MaturityDonut stats={stats} onDrill={onDrill} deckName={deckName} />
            </Panel>
          </div>
        </>
      ) : (
        <>
          <motion.div variants={itemVariants} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" aria-hidden />
                <h2 className="text-sm font-semibold text-foreground">{t("ai.coach.hubTitle")}</h2>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={isCoachLoading}
                onClick={onAskCoach}
                className="gap-2 text-xs"
              >
                {isCoachLoading ? (
                  <Spinner />
                ) : (
                  <Sparkles className="size-3.5 text-primary" aria-hidden />
                )}
                <span>{t("ai.coach.askButton")}</span>
              </Button>
            </div>

            {coachReport && (
              <CoachPanel
                report={coachReport}
                onSelectDeck={onSelectDeck}
                onClose={onClearCoachReport}
                onRefresh={onAskCoach}
                deckStats={stats.deck_stats}
              />
            )}

            <CoachCards coach={stats.coach} today={today} deckName={deckName} onDrill={onDrill} />
          </motion.div>

          <motion.div variants={itemVariants}>
            <Panel title={t("stats.panel.activity")} badge={t("progress.all.last52Weeks")}>
              <YearHeatmap
                reviews={stats.reviews}
                today={today}
                day0Ms={stats.day0_ms}
                dates={stats.dates}
              />
            </Panel>
          </motion.div>

          <motion.div variants={itemVariants}>
            <Panel title={t("stats.panel.retention")}>
              <RetentionChart
                weekly={stats.retention_weekly}
                goalPct={stats.retention_goal_pct}
                day0Ms={stats.day0_ms}
                dates={stats.dates}
              />
            </Panel>
          </motion.div>

          <div className="grid gap-6 md:grid-cols-2">
            <motion.div variants={itemVariants}>
              <Panel title={t("stats.panel.answers")}>
                <AnswerButtonsChart
                  buttons={stats.answer_buttons}
                  onDrill={onDrill}
                  deckName={deckName}
                  rangeDays={rangeDays}
                />
              </Panel>
            </motion.div>
            <motion.div variants={itemVariants}>
              <Panel title={t("stats.panel.hourly")}>
                <HourlyChart hourly={stats.hourly} />
              </Panel>
            </motion.div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <motion.div variants={itemVariants}>
              <Panel title={t("stats.panel.forecast")}>
                <ForecastChart
                  forecast={stats.forecast}
                  backlogCount={stats.backlog_count}
                  today={today}
                  onDrill={onDrill}
                  deckName={deckName}
                />
              </Panel>
            </motion.div>
            <motion.div variants={itemVariants}>
              <Panel title={t("stats.panel.maturity")}>
                <MaturityDonut stats={stats} onDrill={onDrill} deckName={deckName} />
              </Panel>
            </motion.div>
          </div>

          <motion.div variants={itemVariants}>
            <Panel title={t("stats.panel.fsrs")}>
              <FsrsPanels
                fsrs={stats.fsrs}
                onDrill={onDrill}
                deckName={deckName}
                fsrsDeckNames={fsrsDeckNames}
                fsrsConfigLoaded={fsrsConfigLoaded}
              />
            </Panel>
          </motion.div>

          {stats.deck_stats.length > 0 && (
            <motion.div variants={itemVariants}>
              <Panel title={t("nav.decks")}>
                <DeckTable
                  deckStats={stats.deck_stats}
                  filteredDeckIds={filteredDeckIds}
                  onSelectDeck={onSelectDeck}
                />
              </Panel>
            </motion.div>
          )}
        </>
      )}
    </motion.div>
  );
}

function Panel({ title, badge, children }: { title: string; badge?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">{title}</h2>
        {badge && (
          <span className="rounded-md border border-border/70 bg-secondary/45 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {badge}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}
