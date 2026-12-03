import type { ReactNode } from "react";

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold text-foreground">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  );
}

/**
 * Renders simple release-note Markdown (`###` headings, `- ` bullets, `**bold**`)
 * strictly as React text/element nodes — never HTML injection (UPD-12).
 */
export function ReleaseNotes({ notes, className = "" }: { notes: string; className?: string }) {
  const lines = notes.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`list-${keyPrefix}`} className="list-disc ps-5 space-y-1 text-foreground/90">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(index);
      return;
    }
    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      return;
    }
    flushList(index);
    const headingMatch = line.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${index}`} className="font-semibold text-foreground pt-1 first:pt-0">
          {renderInlineBold(headingMatch[1])}
        </p>,
      );
      return;
    }
    blocks.push(
      <p key={`p-${index}`} className="text-foreground/90">
        {renderInlineBold(line)}
      </p>,
    );
  });
  flushList(lines.length);

  if (blocks.length === 0) return null;

  return (
    <div
      dir="auto"
      className={`max-h-[40vh] overflow-y-auto thin-scrollbar rounded-lg border border-border bg-muted/35 p-3 text-xs leading-relaxed space-y-1.5 select-text ${className}`.trim()}
    >
      {blocks}
    </div>
  );
}
