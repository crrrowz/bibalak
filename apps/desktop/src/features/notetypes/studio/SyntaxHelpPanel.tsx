import { Code2 } from "lucide-react";
import { t } from "@/lib/i18n";
import { StudioSectionTitle } from "./StudioSectionTitle";
import type { StudioFieldDraft } from "./studioTypes";

export interface SyntaxSnippet {
  id: string;
  label: string;
  snippet: string;
  wrapEnd?: string;
  target: "html" | "css";
  clozeOnly?: boolean;
  descKey: Parameters<typeof t>[0];
}

interface SyntaxSection {
  id: string;
  titleKey: Parameters<typeof t>[0];
  items: SyntaxSnippet[];
}

const SYNTAX_SECTIONS: SyntaxSection[] = [
  {
    id: "templates",
    titleKey: "notetypes.cheat.section.templates",
    items: [
      {
        id: "frontSide",
        label: "{{FrontSide}}",
        snippet: "{{FrontSide}}",
        target: "html",
        descKey: "notetypes.cheat.desc.frontSide",
      },
      {
        id: "condShow",
        label: "{{#Field}}...{{/Field}}",
        snippet: "{{#Field}}",
        wrapEnd: "{{/Field}}",
        target: "html",
        descKey: "notetypes.cheat.desc.conditionalShow",
      },
      {
        id: "condHide",
        label: "{{^Field}}...{{/Field}}",
        snippet: "{{^Field}}",
        wrapEnd: "{{/Field}}",
        target: "html",
        descKey: "notetypes.cheat.desc.conditionalHide",
      },
      {
        id: "typeIn",
        label: "{{type:Back}}",
        snippet: "{{type:Back}}",
        target: "html",
        descKey: "notetypes.cheat.desc.typeIn",
      },
      {
        id: "hint",
        label: "{{hint:Field}}",
        snippet: "{{hint:Field}}",
        target: "html",
        descKey: "notetypes.cheat.desc.hint",
      },
    ],
  },
  {
    id: "cloze",
    titleKey: "notetypes.cheat.section.cloze",
    items: [
      {
        id: "cloze",
        label: "{{cloze:Text}}",
        snippet: "{{cloze:Text}}",
        target: "html",
        clozeOnly: true,
        descKey: "notetypes.cheat.desc.cloze",
      },
      {
        id: "clozeOnly",
        label: "{{cloze-only:Text}}",
        snippet: "{{cloze-only:Text}}",
        target: "html",
        clozeOnly: true,
        descKey: "notetypes.cheat.desc.clozeOnly",
      },
      {
        id: "typeCloze",
        label: "{{type:cloze:Text}}",
        snippet: "{{type:cloze:Text}}",
        target: "html",
        clozeOnly: true,
        descKey: "notetypes.cheat.desc.typeCloze",
      },
    ],
  },
  {
    id: "media",
    titleKey: "notetypes.cheat.section.media",
    items: [
      {
        id: "sound",
        label: "[sound:file.mp3]",
        snippet: "[sound:file.mp3]",
        target: "html",
        descKey: "notetypes.cheat.desc.sound",
      },
      {
        id: "tts",
        label: "{{tts en_US:Field}}",
        snippet: "{{tts en_US:Field}}",
        target: "html",
        descKey: "notetypes.cheat.desc.tts",
      },
      {
        id: "furigana",
        label: "{{furigana:Field}}",
        snippet: "{{furigana:Field}}",
        target: "html",
        descKey: "notetypes.cheat.desc.furigana",
      },
    ],
  },
  {
    id: "meta",
    titleKey: "notetypes.cheat.section.meta",
    items: [
      {
        id: "tags",
        label: "{{Tags}}",
        snippet: "{{Tags}}",
        target: "html",
        descKey: "notetypes.cheat.desc.tags",
      },
      {
        id: "deck",
        label: "{{Deck}}",
        snippet: "{{Deck}}",
        target: "html",
        descKey: "notetypes.cheat.desc.deck",
      },
      {
        id: "card",
        label: "{{Card}}",
        snippet: "{{Card}}",
        target: "html",
        descKey: "notetypes.cheat.desc.card",
      },
    ],
  },
  {
    id: "css",
    titleKey: "notetypes.cheat.section.css",
    items: [
      {
        id: "cssCard",
        label: ".card",
        snippet: "\n.card {\n  \n}\n",
        target: "css",
        descKey: "notetypes.cheat.desc.cssCard",
      },
      {
        id: "cssNight",
        label: ".card.night_mode",
        snippet: "\n.card.night_mode {\n  \n}\n",
        target: "css",
        descKey: "notetypes.cheat.desc.cssNight",
      },
      {
        id: "cssCloze",
        label: ".cloze",
        snippet: "\n.cloze {\n  \n}\n",
        target: "css",
        clozeOnly: true,
        descKey: "notetypes.cheat.desc.cssCloze",
      },
      {
        id: "cssAnswer",
        label: "hr#answer",
        snippet: "\nhr#answer {\n  \n}\n",
        target: "css",
        descKey: "notetypes.cheat.desc.cssAnswer",
      },
    ],
  },
];

export interface SyntaxHelpPanelProps {
  fields: readonly StudioFieldDraft[];
  isCloze: boolean;
  readOnly: boolean;
  hideTitle?: boolean;
  onInsertSnippet: (snippet: string, target: "html" | "css", wrapEnd?: string) => void;
}

/**
 * Grouped Anki template & CSS reference panel replacing legacy `FieldChipsBar`
 * and `CheatSheetDrawer`. Inserts live fields and snippets at the CodeMirror
 * cursor (wrapping selected text for section snippets) and disables while read-only.
 */
export function SyntaxHelpPanel({
  fields,
  isCloze,
  readOnly,
  hideTitle = false,
  onInsertSnippet,
}: SyntaxHelpPanelProps) {
  const visibleSections = SYNTAX_SECTIONS.map((sec) => ({
    ...sec,
    items: sec.items.filter((item) => !item.clozeOnly || isCloze),
  })).filter((sec) => sec.items.length > 0);

  return (
    <section
      data-testid="studio-code-syntax-help"
      className="shrink-0 space-y-3 rounded-[14px] border border-border bg-card p-3"
    >
      {!hideTitle && (
        <div className="flex items-center gap-1.5">
          <Code2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <StudioSectionTitle as="h3">{t("notetypes.studio.syntaxHelpTitle")}</StudioSectionTitle>
        </div>
      )}

      {readOnly && (
        <p className="text-[11px] text-muted-foreground">
          {t("notetypes.studio.syntaxReadOnlyHint")}
        </p>
      )}

      {fields.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">
            {t("notetypes.studio.tab.fields")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {fields.map((f) => (
              <button
                key={f.key ?? f.name}
                type="button"
                dir="ltr"
                disabled={readOnly}
                title={t("notetypes.studio.syntaxFieldTip")}
                onClick={() => onInsertSnippet(`{{${f.name}}}`, "html")}
                className="min-h-11 rounded-[8px] border border-border bg-background px-2.5 py-1 font-mono text-[11px] text-primary transition-colors hover:border-primary hover:bg-accent disabled:opacity-50 lg:min-h-7 lg:px-2"
              >
                {`{{${f.name}}}`}
              </button>
            ))}
          </div>
        </div>
      )}

      {visibleSections.map((sec) => (
        <div key={sec.id} className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">{t(sec.titleKey)}</p>
          <div className="flex flex-wrap gap-1.5">
            {sec.items.map((item) => (
              <button
                key={item.id}
                type="button"
                dir="ltr"
                disabled={readOnly}
                title={t(item.descKey)}
                onClick={() => onInsertSnippet(item.snippet, item.target, item.wrapEnd)}
                className="min-h-11 rounded-[8px] border border-border bg-background px-2.5 py-1 font-mono text-[11px] text-foreground transition-colors hover:border-primary hover:bg-accent disabled:opacity-50 lg:min-h-7 lg:px-2"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
