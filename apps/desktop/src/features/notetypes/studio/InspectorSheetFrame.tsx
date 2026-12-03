import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import { StudioSectionTitle } from "./StudioSectionTitle";

export interface InspectorSheetFrameProps {
  open: boolean;
  docked: boolean;
  title: string;
  testId: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}

/**
 * Shared sheet frame: at >= 1024px (`docked = true`) replaces the Inspector
 * column in-place with its own scroll, pinned footer, Escape close, and focus
 * restoration so the card stage stays visible; below 1024px opens as a centred modal Dialog.
 */
export function InspectorSheetFrame({
  open,
  docked,
  title,
  testId,
  onClose,
  footer,
  children,
}: InspectorSheetFrameProps) {
  const dockedRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const isDockedActiveRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Capture trigger before React commits `hidden` on the sibling Inspector (display:none blurs activeElement in Chromium).
  if (open && docked && !previousFocusRef.current && typeof document !== "undefined") {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !dockedRef.current?.contains(active)
    ) {
      previousFocusRef.current = active;
    }
  }

  useEffect(() => {
    if (!open || !docked || !dockedRef.current) return;
    isDockedActiveRef.current = true;
    if (!previousFocusRef.current && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    const focusSelector =
      'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const firstFocusable =
      bodyRef.current?.querySelector<HTMLElement>(focusSelector) ??
      dockedRef.current.querySelector<HTMLElement>(focusSelector);
    firstFocusable?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      isDockedActiveRef.current = false;
      const prev = previousFocusRef.current;
      // Defer past React StrictMode's synchronous cleanup+remount cycle and hidden attribute removal.
      queueMicrotask(() => {
        if (isDockedActiveRef.current) return;
        previousFocusRef.current = null;
        if (prev && document.contains(prev)) {
          prev.focus();
        }
      });
    };
  }, [open, docked]);

  if (!open) return null;

  const content = (
    <div
      ref={docked ? dockedRef : undefined}
      data-testid={testId}
      className="flex h-full min-h-0 flex-col bg-card text-card-foreground"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
        <StudioSectionTitle as="h2" className="truncate">
          {title}
        </StudioSectionTitle>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:min-h-8 lg:min-w-8"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div ref={bodyRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
        {children}
      </div>

      <div className="shrink-0 border-t border-border bg-card px-3.5 py-2.5">{footer}</div>
    </div>
  );

  if (docked) {
    return content;
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      ariaLabel={title}
      className="flex max-h-[85dvh] w-full max-w-full flex-col overflow-hidden rounded-[16px] border border-border bg-card p-0 sm:max-w-lg"
    >
      {content}
    </Dialog>
  );
}
