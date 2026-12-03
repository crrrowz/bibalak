import type { TemplateLintHint, TemplateSummary } from "@bibalak/ipc-types";
import type { StudioCodeProblem, StudioCodeTarget } from "./StudioCodeTab";

export interface MappedStudioCodeProblem extends StudioCodeProblem {
  cardIndex: number;
  from: number | null;
  to: number | null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function lineNumberAt(doc: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < doc.length; i++) {
    if (doc[i] === "\n") line += 1;
  }
  return line;
}

function findPattern(doc: string, re: RegExp): { line: number; from: number; to: number } | null {
  const match = re.exec(doc);
  if (!match || match.index === undefined) return null;
  const from = match.index;
  const to = from + match[0].length;
  return { line: lineNumberAt(doc, from), from, to };
}

function findUnclosedMustache(doc: string): { line: number; from: number; to: number } | null {
  let i = 0;
  let lastUnclosed = -1;
  while (i < doc.length) {
    const open = doc.indexOf("{{", i);
    if (open === -1) break;
    const close = doc.indexOf("}}", open + 2);
    if (close === -1) {
      lastUnclosed = open;
      break;
    }
    i = close + 2;
  }
  if (lastUnclosed === -1) return null;
  return {
    line: lineNumberAt(doc, lastUnclosed),
    from: lastUnclosed,
    to: Math.min(doc.length, lastUnclosed + 2),
  };
}

function extractDoubleBraceTokens(message: string): string[] {
  const out: string[] = [];
  for (const m of message.matchAll(/\{\{([^}]*)\}\}/g)) {
    out.push(m[1]!);
  }
  return out;
}

function resolveTemplateSideHint(
  hint: TemplateLintHint,
  qfmt: string,
  afmt: string,
): {
  target: "front" | "back";
  line: number | null;
  from: number | null;
  to: number | null;
} {
  const msg = hint.message;
  const tokens = extractDoubleBraceTokens(msg);
  const explicitlyFront = /^Front template\b/i.test(msg);
  const explicitlyBack = /^Back template\b/i.test(msg);

  // 1. Omission hints carry no source token/line; list only in Problems.
  if (hint.code === "missing-cloze-marker") {
    return { target: "front", line: null, from: null, to: null };
  }
  if (hint.code === "missing-answer-divider") {
    return { target: "back", line: null, from: null, to: null };
  }

  // 2. Build ordered candidate sides & search pattern by Rust lint code.
  const sidesToSearch: Array<["front" | "back", string]> = explicitlyBack
    ? [["back", afmt]]
    : explicitlyFront
      ? [["front", qfmt]]
      : [
          ["front", qfmt],
          ["back", afmt],
        ];

  if (hint.code === "unclosed-mustache") {
    for (const [side, doc] of sidesToSearch) {
      const hit = findUnclosedMustache(doc);
      if (hit) return { target: side, ...hit };
    }
    return { target: explicitlyBack ? "back" : "front", line: null, from: null, to: null };
  }

  if (hint.code === "empty-tag") {
    const emptyRe = /\{\{\s*\}\}/;
    for (const [side, doc] of sidesToSearch) {
      const hit = findPattern(doc, emptyRe);
      if (hit) return { target: side, ...hit };
    }
    return { target: explicitlyBack ? "back" : "front", line: null, from: null, to: null };
  }

  if (hint.code === "unknown-field") {
    const tokenInner = tokens[0];
    const searchPatterns: RegExp[] = [];
    if (tokenInner) {
      searchPatterns.push(new RegExp(`\\{\\{\\s*${escapeRegExp(tokenInner)}\\s*\\}\\}`, "i"));
    }
    if (hint.fieldName) {
      const escapedField = escapeRegExp(hint.fieldName);
      searchPatterns.push(
        new RegExp(`\\{\\{\\s*(?:[#^/]|[^}:\\n]+:)?\\s*${escapedField}\\s*\\}\\}`, "i"),
      );
    }
    for (const re of searchPatterns) {
      for (const [side, doc] of sidesToSearch) {
        const hit = findPattern(doc, re);
        if (hit) return { target: side, ...hit };
      }
    }
  }

  if (
    hint.code === "mismatched-section" ||
    hint.code === "unmatched-section-close" ||
    hint.code === "unclosed-section"
  ) {
    const tokenInner = tokens[0];
    if (tokenInner) {
      const prefix = tokenInner[0];
      const name = tokenInner.slice(1).trim();
      const re =
        prefix === "#" || prefix === "^" || prefix === "/"
          ? new RegExp(`\\{\\{\\s*\\${prefix}\\s*${escapeRegExp(name)}\\s*\\}\\}`, "i")
          : new RegExp(`\\{\\{\\s*${escapeRegExp(tokenInner)}\\s*\\}\\}`, "i");
      for (const [side, doc] of sidesToSearch) {
        const hit = findPattern(doc, re);
        if (hit) return { target: side, ...hit };
      }
    }
  }

  return { target: explicitlyBack ? "back" : "front", line: null, from: null, to: null };
}

/**
 * Resolves backend `TemplateLintHint` entries (which carry no line numbers)
 * onto exact editor targets and lines when unambiguous. Omission and whole-CSS
 * hints retain `line: null` so they show in Problems without fake marks.
 */
export function mapLintHintsToProblems(
  hints: readonly TemplateLintHint[],
  templates: readonly TemplateSummary[],
  _css: string,
): MappedStudioCodeProblem[] {
  return hints.map((hint, idx) => {
    const rawSeverity: string = hint.severity;
    const severity: "error" | "warning" = rawSeverity === "error" ? "error" : "warning";
    if (hint.templateOrd === null || hint.code === "unbalanced-css-braces") {
      return {
        id: `${hint.code}-css-${idx}`,
        cardIndex: 0,
        target: "css" as StudioCodeTarget,
        line: null,
        from: null,
        to: null,
        severity,
        message: hint.message,
        fieldName: hint.fieldName,
      };
    }

    const foundIdx = templates.findIndex((t) => Number(t.ord) === hint.templateOrd);
    const cardIndex = foundIdx >= 0 ? foundIdx : 0;
    const tmpl = templates[cardIndex];
    const resolved = resolveTemplateSideHint(hint, tmpl?.qfmt ?? "", tmpl?.afmt ?? "");

    return {
      id: `${hint.code}-${hint.templateOrd}-${idx}`,
      cardIndex,
      target: resolved.target,
      line: resolved.line,
      from: resolved.from,
      to: resolved.to,
      severity,
      message: hint.message,
      fieldName: hint.fieldName,
    };
  });
}
