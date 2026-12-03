import { Suspense, lazy } from "react";
import type { AnkiCodeEditorProps } from "./AnkiCodeEditor";
import { cn } from "@/lib/utils";

const AnkiCodeEditor = lazy(() => import("./AnkiCodeEditor"));

function CodeEditorSkeleton({ ariaLabel, className }: { ariaLabel: string; className?: string }) {
  return (
    <div
      dir="ltr"
      role="status"
      aria-label={ariaLabel}
      data-testid="studio-code-skeleton"
      className={cn(
        "flex min-h-[18rem] w-full flex-1 flex-col gap-2 bg-card p-4 font-mono text-xs text-muted-foreground",
        className,
      )}
    >
      <div className="h-3.5 w-3/5 animate-pulse rounded bg-muted" />
      <div className="h-3.5 w-4/5 animate-pulse rounded bg-muted" />
      <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted" />
    </div>
  );
}

/**
 * Lazy-loaded CodeMirror boundary (`NTR5-LAZY`): defers `@codemirror/*` and
 * `@lezer/*` until a user actually opens the Studio Code editor.
 */
export function LazyAnkiCodeEditor(props: AnkiCodeEditorProps) {
  return (
    <Suspense
      fallback={<CodeEditorSkeleton ariaLabel={props.ariaLabel} className={props.className} />}
    >
      <AnkiCodeEditor {...props} />
    </Suspense>
  );
}
