import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";

const SPECIAL_ANKI_FIELDS = [
  "FrontSide",
  "Tags",
  "Type",
  "Deck",
  "Subdeck",
  "Card",
  "CardFlag",
] as const;

const ANKI_FILTERS = [
  "cloze:",
  "hint:",
  "type:",
  "text:",
  "furigana:",
  "kana:",
  "kanji:",
  "tts:",
] as const;

interface DispatchViewLike {
  state: { doc: { sliceString(from: number, to: number): string } };
  dispatch(spec: {
    changes: { from: number; to: number; insert: string };
    selection?: { anchor: number; head?: number };
  }): void;
}

export interface BuildAnkiCompletionsArgs {
  doc: string;
  pos: number;
  fields: readonly string[];
  explicit?: boolean;
}

function makeFieldCompletion(
  name: string,
  detail: string,
  hasClosingBracesAfter: boolean,
  sectionOpener: "#" | "^" | null,
  boost?: number,
): Completion {
  return {
    label: name,
    type: sectionOpener ? "keyword" : "variable",
    detail,
    ...(boost !== undefined ? { boost } : {}),
    apply(view, _completion, from, to) {
      const dispatchView = view as unknown as DispatchViewLike;
      const closeBraces = hasClosingBracesAfter ? "" : "}}";
      if (sectionOpener) {
        const opening = `${name}${closeBraces}`;
        const closing = `{{/${name}}}`;
        const insert = `${opening}${closing}`;
        const cursor = from + opening.length;
        dispatchView.dispatch({
          changes: { from, to, insert },
          selection: { anchor: cursor },
        });
        return;
      }
      const insert = `${name}${closeBraces}`;
      dispatchView.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
      });
    },
  };
}

/**
 * Pure CodeMirror completion source for Anki Mustache template syntax (`{{...}}`).
 * Supports live draft fields, built-in special fields, filters (`cloze:`, `hint:`, …),
 * and section openers (`{{#Field}}...{{/Field}}` / `{{^Field}}...{{/Field}}`).
 */
export function buildAnkiCompletions({
  doc,
  pos,
  fields,
}: BuildAnkiCompletionsArgs): CompletionResult | null {
  const lineStart = doc.lastIndexOf("\n", Math.max(0, pos - 1)) + 1;
  const linePrefix = doc.slice(lineStart, pos);
  const openIdx = linePrefix.lastIndexOf("{{");
  if (openIdx === -1) return null;

  const afterOpen = linePrefix.slice(openIdx + 2);
  if (afterOpen.includes("}}")) return null;

  // Closing tag `{{/Field}}`: complete only existing field names
  if (afterOpen.startsWith("/")) {
    const query = afterOpen.slice(1);
    if (!/^[^\s}:]*$/.test(query)) return null;
    const from = lineStart + openIdx + 3;
    const hasClosingBraces = doc.slice(pos, pos + 2) === "}}";
    return {
      from,
      to: pos,
      validFor: /^[^\s}:]*$/,
      options: fields.map((f) => makeFieldCompletion(f, "Section end", hasClosingBraces, null)),
    };
  }

  // Section opener `{{#Field}}` or `{{^Field}}`
  const sectionOpener =
    afterOpen.startsWith("#") || afterOpen.startsWith("^") ? (afterOpen[0] as "#" | "^") : null;

  if (sectionOpener) {
    const query = afterOpen.slice(1);
    if (!/^[^\s}:]*$/.test(query)) return null;
    const from = lineStart + openIdx + 3;
    const hasClosingBraces = doc.slice(pos, pos + 2) === "}}";
    return {
      from,
      to: pos,
      validFor: /^[^\s}:]*$/,
      options: fields.map((f) =>
        makeFieldCompletion(
          f,
          sectionOpener === "#" ? "Show section" : "Empty section",
          hasClosingBraces,
          sectionOpener,
        ),
      ),
    };
  }

  // Filter syntax `{{cloze:Field}}`, `{{hint:Field}}`, `{{type:Field}}`, etc.
  const colonIdx = afterOpen.indexOf(":");
  if (colonIdx !== -1) {
    const afterColon = afterOpen.slice(colonIdx + 1);
    if (!/^[^\s}]*$/.test(afterColon)) return null;
    const from = lineStart + openIdx + 2 + colonIdx + 1;
    const hasClosingBraces = doc.slice(pos, pos + 2) === "}}";
    return {
      from,
      to: pos,
      validFor: /^[^\s}]*$/,
      options: fields.map((f) => makeFieldCompletion(f, "Field", hasClosingBraces, null)),
    };
  }

  if (!/^[^\s}:]*$/.test(afterOpen)) return null;

  const from = lineStart + openIdx + 2;
  const hasClosingBraces = doc.slice(pos, pos + 2) === "}}";

  const fieldOptions = fields.map((f) =>
    makeFieldCompletion(f, "Field", hasClosingBraces, null, 20),
  );
  const specialOptions = SPECIAL_ANKI_FIELDS.map((name) =>
    makeFieldCompletion(name, "Special", hasClosingBraces, null, 10),
  );
  const filterOptions: Completion[] = ANKI_FILTERS.map((filter) => ({
    label: filter,
    type: "keyword",
    detail: "Filter",
    boost: 0,
    apply: filter,
  }));

  return {
    from,
    to: pos,
    validFor: /^[^\s}:]*$/,
    options: [...fieldOptions, ...specialOptions, ...filterOptions],
  };
}

/** Builds a CodeMirror `@codemirror/autocomplete` extension source using a live field getter. */
export function createAnkiCompletionSource(getFields: () => readonly string[]) {
  return (context: CompletionContext): CompletionResult | null => {
    const res = buildAnkiCompletions({
      doc: context.state.doc.toString(),
      pos: context.pos,
      fields: getFields(),
      explicit: context.explicit,
    });
    return res;
  };
}
