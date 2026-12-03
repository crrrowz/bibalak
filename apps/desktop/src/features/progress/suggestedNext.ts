import type {
  DeckSummary,
  MotivationStateDto,
  QuestDto,
  QuestMetric,
  StatsCoachDto,
  TodayBreakdownDto,
} from "@bibalak/ipc-types";

export type SuggestedNextItem =
  | {
      kind: "new_user";
      primaryAction: "add";
      secondaryAction: "import";
    }
  | {
      kind: "closest_challenge";
      quest: QuestDto;
      remaining: number;
      estimatedMinutes: number;
      targetDeck: DeckSummary | null;
      actionKind: "study" | "matrix" | "habits";
    }
  | {
      kind: "start_today";
      targetDeck: DeckSummary;
      dueCount: number;
    }
  | {
      kind: "overdue";
      overdueCount: number;
      suggestedDaily: number;
      targetDeck: DeckSummary | null;
    }
  | {
      kind: "leeches";
      leechCount: number;
      weeklyMinutes: number;
    }
  | {
      kind: "caught_up_goal";
      remainingXp: number;
    }
  | {
      kind: "all_done";
    };

export interface ComputeSuggestedNextInput {
  decks: DeckSummary[];
  selectedDeckId: number | null;
  motivation: MotivationStateDto | null;
  today: TodayBreakdownDto | null;
  coach: StatsCoachDto | null;
}

const STUDY_METRICS = new Set<QuestMetric>(["reviews", "new_cards", "minutes", "xp"]);

function deckDueCount(d: DeckSummary): number {
  return d.new_count + d.learning_count + d.review_count;
}

function estimateRemainingMinutes(quest: QuestDto, remaining: number, secsPerCard: number): number {
  switch (quest.metric) {
    case "minutes":
      return Math.max(1, remaining);
    case "tasks":
    case "habits":
    case "tasks_or_habits":
      return Math.max(1, remaining * 2);
    case "reviews":
    case "new_cards":
    case "xp":
    case "active_days":
    default:
      return Math.max(1, Math.round((remaining * secsPerCard) / 60));
  }
}

/**
 * Pure, offline, deterministic rule engine for the Progress Hub `Today`
 * "Suggested next" section. Zero AI, zero network.
 */
export function computeSuggestedNext({
  decks,
  selectedDeckId,
  motivation,
  today,
  coach,
}: ComputeSuggestedNextInput): SuggestedNextItem[] {
  const nonFiltered = decks.filter((d) => !d.is_filtered);

  if (nonFiltered.length === 0 && (today?.reviews ?? 0) === 0) {
    return [{ kind: "new_user", primaryAction: "add", secondaryAction: "import" }];
  }

  const scopedDecks = (() => {
    if (selectedDeckId === null) return nonFiltered;
    const selected = nonFiltered.find((d) => d.id === selectedDeckId);
    if (!selected) return [];
    return nonFiltered.filter(
      (d) => d.id === selected.id || d.name.startsWith(`${selected.name}::`),
    );
  })();

  const highestDueDeck =
    scopedDecks
      .filter((d) => deckDueCount(d) > 0)
      .sort((a, b) => deckDueCount(b) - deckDueCount(a))[0] ?? null;

  const totalDue = (() => {
    if (selectedDeckId !== null) {
      const selected = nonFiltered.find((d) => d.id === selectedDeckId);
      return selected ? deckDueCount(selected) : 0;
    }
    const topLevel = nonFiltered.filter((d) => d.parent_id === null);
    const source = topLevel.length > 0 ? topLevel : nonFiltered;
    return source.reduce((sum, d) => sum + deckDueCount(d), 0);
  })();

  const secsPerCard =
    today && today.reviews > 0 && today.time_ms > 0
      ? Math.max(2, Math.min(60, today.time_ms / 1000 / today.reviews))
      : 8;

  const incompleteChallenges = (motivation?.daily_quests ?? []).filter(
    (q) => !q.completed && q.target > 0 && q.progress < q.target,
  );

  // Pick closest incomplete challenge; tie-break study metrics first, then started progress.
  const actionableChallenges = incompleteChallenges
    .filter((q) => {
      if (q.metric === "tasks" || q.metric === "habits") return true;
      return highestDueDeck !== null;
    })
    .sort((a, b) => {
      const ratioDiff = b.progress / b.target - a.progress / a.target;
      if (Math.abs(ratioDiff) > 1e-6) return ratioDiff;
      const aStudy = STUDY_METRICS.has(a.metric) ? 1 : 0;
      const bStudy = STUDY_METRICS.has(b.metric) ? 1 : 0;
      if (bStudy !== aStudy) return bStudy - aStudy;
      return b.progress - a.progress;
    });

  const results: SuggestedNextItem[] = [];

  if (today && today.reviews === 0 && highestDueDeck !== null) {
    const anyProgressOnStudy = incompleteChallenges.some(
      (q) => STUDY_METRICS.has(q.metric) && q.progress > 0,
    );
    if (!anyProgressOnStudy) {
      results.push({
        kind: "start_today",
        targetDeck: highestDueDeck,
        dueCount: deckDueCount(highestDueDeck),
      });
    }
  }

  if (results.length === 0 && actionableChallenges.length > 0) {
    const best = actionableChallenges[0]!;
    const remaining = Math.max(1, best.target - best.progress);
    const actionKind =
      best.metric === "tasks" ? "matrix" : best.metric === "habits" ? "habits" : "study";
    results.push({
      kind: "closest_challenge",
      quest: best,
      remaining,
      estimatedMinutes: estimateRemainingMinutes(best, remaining, secsPerCard),
      targetDeck: actionKind === "study" ? highestDueDeck : null,
      actionKind,
    });
  }

  // Secondary or fallback cleanup/stretch suggestions from coach & goal state
  if (coach && coach.overdue_count > 0) {
    results.push({
      kind: "overdue",
      overdueCount: coach.overdue_count,
      suggestedDaily: coach.suggested_daily_reviews,
      targetDeck: highestDueDeck,
    });
  } else if (coach && coach.leech_count > 0) {
    results.push({
      kind: "leeches",
      leechCount: coach.leech_count,
      weeklyMinutes: coach.leech_weekly_minutes,
    });
  } else if (totalDue === 0 && motivation && !motivation.goal_met_today) {
    results.push({
      kind: "caught_up_goal",
      remainingXp: Math.max(1, motivation.daily_goal_xp - motivation.today_xp),
    });
  }

  if (results.length === 0) {
    return [{ kind: "all_done" }];
  }

  return results.slice(0, 2);
}
