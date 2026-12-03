import type { PostponeOutcome } from "@bibalak/ipc-types";
import { formatDate, t, type Locale } from "@/lib/i18n";

/** Format localized toast copy showing exact return time or date from `PostponeOutcome`. */
export function formatPostponeReturnToast(outcome: PostponeOutcome, locale: Locale): string {
  if (outcome.mode === "buried-tomorrow") {
    return t(
      "study.toast.backTomorrow",
      { time: formatDate(outcome.return_at_ms, { hour: "numeric", minute: "2-digit" }, locale) },
      locale,
    );
  }
  const now = new Date();
  const ret = new Date(outcome.return_at_ms);
  const sameDay =
    now.getFullYear() === ret.getFullYear() &&
    now.getMonth() === ret.getMonth() &&
    now.getDate() === ret.getDate();
  if (sameDay) {
    return t(
      "study.toast.backAt",
      {
        time: formatDate(
          outcome.return_at_ms,
          { hour: "2-digit", minute: "2-digit", hour12: false },
          locale,
        ),
      },
      locale,
    );
  }
  return t(
    "study.toast.backOn",
    {
      date: formatDate(
        outcome.return_at_ms,
        { weekday: "short", day: "numeric", month: "short" },
        locale,
      ),
    },
    locale,
  );
}
