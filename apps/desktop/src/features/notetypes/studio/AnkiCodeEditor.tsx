import { useEffect, useRef } from "react";
import { autocompletion } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
} from "@codemirror/commands";
import { css as cssLang } from "@codemirror/lang-css";
import { html as htmlLang } from "@codemirror/lang-html";
import {
  HighlightStyle,
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { cn } from "@/lib/utils";
import { createAnkiCompletionSource } from "./codeCompletion";

export interface EditorLineDiagnostic {
  line: number;
  from?: number | null;
  to?: number | null;
  severity: "error" | "warning";
  message: string;
}

export interface AnkiCodeEditorActions {
  insertSnippet: (snippet: string, wrapEnd?: string) => void;
  focusLine: (line: number) => void;
  openSearch: () => void;
}

export interface AnkiCodeEditorProps {
  value: string;
  language: "html" | "css";
  readOnly: boolean;
  wrapLines?: boolean;
  ariaLabel: string;
  className?: string;
  fields?: readonly string[];
  diagnostics?: readonly EditorLineDiagnostic[];
  onChange: (nextValue: string) => void;
  onRegisterActions?: (actions: AnkiCodeEditorActions | null) => void;
}

const appTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "hsl(var(--card))",
    color: "hsl(var(--foreground))",
    fontFamily: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)",
    fontSize: "13px",
  },
  ".cm-scroller": {
    overflow: "auto",
    lineHeight: "1.6",
    fontFamily: "inherit",
  },
  ".cm-content": {
    padding: "12px 0",
    caretColor: "hsl(var(--foreground))",
  },
  ".cm-line": {
    padding: "0 12px",
  },
  ".cm-gutters": {
    backgroundColor: "hsl(var(--card))",
    color: "hsl(var(--muted-foreground))",
    borderRight: "1px solid hsl(var(--border))",
    userSelect: "none",
  },
  ".cm-gutterElement": {
    padding: "0 8px",
  },
  ".cm-activeLine": {
    backgroundColor: "hsl(var(--muted) / 0.45)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "hsl(var(--muted) / 0.45)",
    color: "hsl(var(--foreground))",
  },
  "&.cm-focused .cm-cursor": {
    borderLeftColor: "hsl(var(--primary))",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "hsl(var(--primary) / 0.24)",
  },
  "&.cm-focused .cm-selectionBackground": {
    backgroundColor: "hsl(var(--primary) / 0.24)",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
    backgroundColor: "hsl(var(--primary) / 0.16)",
    outline: "1px solid hsl(var(--primary) / 0.45)",
    color: "hsl(var(--foreground))",
  },
  ".cm-tooltip": {
    backgroundColor: "hsl(var(--popover))",
    color: "hsl(var(--popover-foreground))",
    border: "1px solid hsl(var(--border))",
    borderRadius: "8px",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "hsl(var(--accent))",
    color: "hsl(var(--accent-foreground))",
  },
  ".cm-panels": {
    backgroundColor: "hsl(var(--muted) / 0.55)",
    color: "hsl(var(--foreground))",
    borderBottom: "1px solid hsl(var(--border))",
  },
  ".cm-panels input, .cm-panels button": {
    color: "hsl(var(--foreground))",
    backgroundColor: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    borderRadius: "6px",
  },
  ".cm-anki-mustache": {
    color: "hsl(var(--code-mustache))",
    backgroundColor: "hsl(var(--primary) / 0.1)",
    borderRadius: "4px",
    fontWeight: "600",
  },
  ".cm-anki-mustache-section": {
    textDecoration: "underline",
    textDecorationColor: "hsl(var(--code-mustache) / 0.55)",
    textUnderlineOffset: "2px",
  },
});

const appHighlightStyle = HighlightStyle.define(
  defaultHighlightStyle.specs.map((spec) => {
    const label = String(spec.tag);
    if (label.includes("comment")) {
      return { tag: spec.tag, color: "hsl(var(--muted-foreground))", fontStyle: "italic" };
    }
    if (label.includes("string") || label.includes("literal") || label.includes("atom")) {
      return { tag: spec.tag, color: "hsl(var(--code-string))" };
    }
    if (label.includes("keyword") || label.includes("invalid")) {
      return { tag: spec.tag, color: "hsl(var(--code-mustache))" };
    }
    if (label.includes("typeName") || label.includes("className") || label.includes("meta")) {
      return { tag: spec.tag, color: "hsl(var(--code-tag))" };
    }
    if (
      label.includes("propertyName") ||
      label.includes("variableName") ||
      label.includes("macroName")
    ) {
      return { tag: spec.tag, color: "hsl(var(--code-attr))" };
    }
    return {
      tag: spec.tag,
      ...(spec.fontWeight ? { fontWeight: spec.fontWeight } : {}),
      ...(spec.fontStyle ? { fontStyle: spec.fontStyle } : {}),
      ...(spec.textDecoration ? { textDecoration: spec.textDecoration } : {}),
      ...(spec.color ? { color: "hsl(var(--foreground))" } : {}),
    };
  }),
);

const MUSTACHE_DECORATOR = new MatchDecorator({
  regexp: /\{\{[^}]*\}\}/g,
  decoration: (match) => {
    const token = match[0] ?? "";
    const isSection = /^\{\{[#/^]/.test(token);
    return Decoration.mark({
      class: isSection ? "cm-anki-mustache cm-anki-mustache-section" : "cm-anki-mustache",
    });
  },
});

const ankiMustachePlugin = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = MUSTACHE_DECORATOR.createDeco(view);
    }
    update(update: Parameters<typeof MUSTACHE_DECORATOR.updateDeco>[0]) {
      this.decorations = MUSTACHE_DECORATOR.updateDeco(update, this.decorations);
    }
  },
  { decorations: (v) => v.decorations },
);

function languageExtension(language: "html" | "css", getFields: () => readonly string[]) {
  if (language === "css") return [cssLang(), autocompletion()];
  return [
    htmlLang(),
    ankiMustachePlugin,
    autocompletion({
      override: [createAnkiCompletionSource(getFields)],
    }),
  ];
}

/**
 * CodeMirror 6 editor host for Card Studio HTML templates and CSS styling.
 * Loaded lazily through `LazyAnkiCodeEditor` so routes and the Design tab stay slim.
 */
export default function AnkiCodeEditor({
  value,
  language,
  readOnly,
  wrapLines = false,
  ariaLabel,
  className,
  fields = [],
  diagnostics = [],
  onChange,
  onRegisterActions,
}: AnkiCodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const fieldsRef = useRef<readonly string[]>(fields);
  fieldsRef.current = fields;
  const escapeArmedRef = useRef(false);
  const suppressChangeRef = useRef(false);

  const compartmentsRef = useRef({
    language: new Compartment(),
    readOnly: new Compartment(),
    ariaLabel: new Compartment(),
    wrapping: new Compartment(),
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const comps = compartmentsRef.current;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        indentOnInput(),
        bracketMatching(),
        search({ top: true }),
        lintGutter(),
        syntaxHighlighting(appHighlightStyle),
        Prec.high(
          keymap.of([
            {
              key: "Escape",
              run: () => {
                if (!readOnlyRef.current) {
                  escapeArmedRef.current = true;
                }
                return false;
              },
            },
            {
              key: "Tab",
              run: (view) => {
                if (readOnlyRef.current || escapeArmedRef.current) {
                  escapeArmedRef.current = false;
                  return false;
                }
                return indentMore(view);
              },
              shift: (view) => {
                if (readOnlyRef.current || escapeArmedRef.current) {
                  escapeArmedRef.current = false;
                  return false;
                }
                return indentLess(view);
              },
            },
          ]),
        ),
        EditorView.domEventHandlers({
          keydown: (event) => {
            if (event.key !== "Escape" && event.key !== "Tab" && event.key !== "Shift") {
              escapeArmedRef.current = false;
            }
            return false;
          },
          mousedown: () => {
            escapeArmedRef.current = false;
            return false;
          },
          blur: () => {
            escapeArmedRef.current = false;
            return false;
          },
        }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        comps.language.of(languageExtension(language, () => fieldsRef.current)),
        comps.readOnly.of(EditorState.readOnly.of(readOnly)),
        comps.ariaLabel.of(
          EditorView.contentAttributes.of({
            "aria-label": ariaLabel,
            "aria-readonly": readOnly ? "true" : "false",
            ...(readOnly ? { tabIndex: "0" } : {}),
          }),
        ),
        comps.wrapping.of(wrapLines ? EditorView.lineWrapping : []),
        appTheme,
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !suppressChangeRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    onRegisterActions?.({
      insertSnippet(snippet: string, wrapEnd?: string) {
        if (readOnlyRef.current) return;
        const { from, to } = view.state.selection.main;
        const selected = view.state.sliceDoc(from, to);
        const insertText = wrapEnd ? `${snippet}${selected}${wrapEnd}` : snippet;
        const nextCursor = wrapEnd ? from + snippet.length : from + insertText.length;
        const anchor = wrapEnd && selected ? from + snippet.length : nextCursor;
        const head = wrapEnd && selected ? anchor + selected.length : nextCursor;
        view.dispatch({
          changes: { from, to, insert: insertText },
          selection: { anchor, head },
        });
        view.focus();
      },
      focusLine(lineNumber: number) {
        const clamped = Math.max(1, Math.min(lineNumber, view.state.doc.lines));
        const line = view.state.doc.line(clamped);
        view.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: "center" }),
        });
        view.focus();
      },
      openSearch() {
        openSearchPanel(view);
        view.focus();
      },
    });

    return () => {
      onRegisterActions?.(null);
      view.destroy();
      viewRef.current = null;
    };
    // Editor instance is created once per mount; value/compartments sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      suppressChangeRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
        });
      } finally {
        suppressChangeRef.current = false;
      }
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.language.reconfigure(
        languageExtension(language, () => fieldsRef.current),
      ),
    });
  }, [language]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.readOnly.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.ariaLabel.reconfigure(
        EditorView.contentAttributes.of({
          "aria-label": ariaLabel,
          "aria-readonly": readOnly ? "true" : "false",
          ...(readOnly ? { tabIndex: "0" } : {}),
        }),
      ),
    });
  }, [ariaLabel, readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.wrapping.reconfigure(
        wrapLines ? EditorView.lineWrapping : [],
      ),
    });
  }, [wrapLines]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const docLen = view.state.doc.length;
    const cmDiagnostics: Diagnostic[] = diagnostics.map((d) => {
      const clampedLine = Math.max(1, Math.min(d.line, view.state.doc.lines));
      const lineObj = view.state.doc.line(clampedLine);
      const from =
        typeof d.from === "number" ? Math.max(0, Math.min(d.from, docLen)) : lineObj.from;
      const to = typeof d.to === "number" ? Math.max(from, Math.min(d.to, docLen)) : lineObj.to;
      return {
        from,
        to,
        severity: d.severity === "error" ? "error" : "warning",
        message: d.message,
      };
    });
    view.dispatch(setDiagnostics(view.state, cmDiagnostics));
  }, [diagnostics, value]);

  return (
    <div
      ref={hostRef}
      dir="ltr"
      data-testid="studio-code-editor"
      data-readonly={readOnly ? "true" : "false"}
      data-wrapping={wrapLines ? "true" : "false"}
      className={cn(
        "min-h-[18rem] w-full flex-1 overflow-hidden bg-card font-mono text-[13px] text-foreground",
        className,
      )}
    />
  );
}
