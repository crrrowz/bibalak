import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface RemoteImagesBannerProps {
  onAllow: () => void;
  onKeepBlocked: () => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Quiet inline banner shown once per unasked deck when a card or note contains
 * remote `https:` images (`SRI-ASK`). Never a modal dialog.
 */
export function RemoteImagesBanner({
  onAllow,
  onKeepBlocked,
  disabled = false,
  className,
}: RemoteImagesBannerProps) {
  return (
    <div
      role="status"
      data-testid="remote-images-banner"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0 leading-relaxed text-foreground/90">{t("remoteImages.bannerText")}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={onAllow}
          className="h-7 px-2.5 text-xs"
        >
          {t("remoteImages.allowForDeck")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={onKeepBlocked}
          className="h-7 px-2.5 text-xs"
        >
          {t("remoteImages.keepBlocked")}
        </Button>
      </div>
    </div>
  );
}
