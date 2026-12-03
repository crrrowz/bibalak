import { useState, type FormEvent } from "react";
import type { PostponeTarget } from "@bibalak/ipc-types";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

function defaultCustomLocalValue(): string {
  const d = new Date(Date.now() + 2 * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Shared quick-presets + In N days + Custom date-time postpone choices (Study & Browse). */
export function PostponeChoices({
  rolloverTime,
  busy = false,
  menuSemantics = false,
  autoFocusTomorrow = false,
  onSelect,
}: {
  rolloverTime: string;
  busy?: boolean;
  menuSemantics?: boolean;
  autoFocusTomorrow?: boolean;
  onSelect: (target: PostponeTarget) => void;
}) {
  const [daysValue, setDaysValue] = useState("3");
  const [customValue, setCustomValue] = useState(defaultCustomLocalValue);
  const [customError, setCustomError] = useState<string | null>(null);

  const itemRole = menuSemantics ? "menuitem" : undefined;

  const submitDays = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Math.round(Number(daysValue));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 36_500) return;
    onSelect({ kind: "days", days: parsed });
  };

  const submitCustom = (e: FormEvent) => {
    e.preventDefault();
    const ms = new Date(customValue).getTime();
    if (!Number.isFinite(ms) || ms <= Date.now()) {
      setCustomError(t("study.postpone.customMustBeFuture"));
      return;
    }
    setCustomError(null);
    onSelect({ kind: "until-ms", until_ms: ms });
  };

  return (
    <div className="space-y-2 text-xs">
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          role={itemRole}
          autoFocus={autoFocusTomorrow}
          disabled={busy}
          onClick={() => onSelect({ kind: "tomorrow" })}
          className="col-span-2 flex items-center justify-between rounded-md bg-accent/60 px-2.5 py-1.5 text-start font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <span>{t("study.postpone.tomorrow", { time: rolloverTime })}</span>
          <span className="text-[10px] text-muted-foreground">Enter</span>
        </button>
        <button
          type="button"
          role={itemRole}
          disabled={busy}
          onClick={() => onSelect({ kind: "minutes", minutes: 1 })}
          className="rounded-md px-2.5 py-1.5 text-start transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {t("study.postpone.1m")}
        </button>
        <button
          type="button"
          role={itemRole}
          disabled={busy}
          onClick={() => onSelect({ kind: "minutes", minutes: 10 })}
          className="rounded-md px-2.5 py-1.5 text-start transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {t("study.postpone.10m")}
        </button>
        <button
          type="button"
          role={itemRole}
          disabled={busy}
          onClick={() => onSelect({ kind: "hours", hours: 1 })}
          className="col-span-2 rounded-md px-2.5 py-1.5 text-start transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {t("study.postpone.1h")}
        </button>
      </div>

      <div className="space-y-1.5 border-t border-border/60 pt-2">
        <form onSubmit={submitDays} className="flex items-center gap-1.5">
          <span className="min-w-16 shrink-0 text-[11px] text-muted-foreground">
            {t("study.postpone.inDays")}
          </span>
          <input
            type="number"
            min={1}
            max={36500}
            value={daysValue}
            onChange={(e) => setDaysValue(e.target.value)}
            aria-label={t("study.postpone.daysLabel")}
            className="h-7 min-w-0 flex-1 rounded border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <Button
            data-testid="postpone-days-apply"
            type="submit"
            size="sm"
            variant="secondary"
            disabled={busy}
            className="h-7 px-2 text-xs"
          >
            {t("study.postpone.apply")}
          </Button>
        </form>

        <form onSubmit={submitCustom} className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="min-w-16 shrink-0 text-[11px] text-muted-foreground">
              {t("study.postpone.custom")}
            </span>
            <input
              type="datetime-local"
              value={customValue}
              onChange={(e) => {
                setCustomValue(e.target.value);
                setCustomError(null);
              }}
              aria-label={t("study.postpone.customLabel")}
              className="h-7 min-w-0 flex-1 rounded border border-input bg-background px-1.5 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            <Button
              data-testid="postpone-custom-apply"
              type="submit"
              size="sm"
              variant="secondary"
              disabled={busy}
              className="h-7 px-2 text-xs"
            >
              {t("study.postpone.apply")}
            </Button>
          </div>
          {customError && (
            <p role="alert" className="text-[11px] text-destructive">
              {customError}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
