import { describe, expect, it } from "vitest";
import type { TemplateLintHint, TemplateSummary } from "@bibalak/ipc-types";
import { mapLintHintsToProblems } from "./lintMapping";

describe("NTR5-LINT: Map Rust TemplateLintHint onto editor lines and Problems list", () => {
  const templates: TemplateSummary[] = [
    {
      ord: 0n,
      name: "Card 1",
      qfmt: '<div class="title">{{Word}}</div>\n{{#extra}}\n<span>{{MissingField}}</span>\n{{/Extra}}',
      afmt: "{{FrontSide}}\n<div>{{cloze:MissingCloze}}</div>",
    },
    {
      ord: 1n,
      name: "Card 2",
      qfmt: "{{Back}}\n{{}}\n{{unclosed",
      afmt: "{{Front}}\n{{/StrayClose}}\n{{#OpenOnly}}\n<div>hi</div>",
    },
  ];
  const css = ".card {\n  color: red;\n";

  it("maps case-insensitive unknown-field, unclosed-mustache, empty-tag, mismatched-section, unmatched-section-close, and unclosed-section hints to exact lines", () => {
    const hints: TemplateLintHint[] = [
      {
        severity: "warning",
        code: "unknown-field",
        message: '{{missingfield}} references unknown field "missingfield".',
        templateOrd: 0,
        fieldName: "missingfield",
      },
      {
        severity: "warning",
        code: "unknown-field",
        message: '{{cloze:missingcloze}} references unknown field "missingcloze".',
        templateOrd: 0,
        fieldName: "missingcloze",
      },
      {
        severity: "warning",
        code: "empty-tag",
        message: "Front template contains an empty `{{}}` tag.",
        templateOrd: 1,
        fieldName: null,
      },
      {
        severity: "warning",
        code: "unclosed-mustache",
        message: "Front template has an unclosed `{{` tag.",
        templateOrd: 1,
        fieldName: null,
      },
      {
        severity: "warning",
        code: "unmatched-section-close",
        message: "Closing tag {{/strayclose}} has no matching opening section.",
        templateOrd: 1,
        fieldName: null,
      },
      {
        severity: "warning",
        code: "unclosed-section",
        message: "Section {{#openonly}} is missing a closing {{/openonly}} tag.",
        templateOrd: 1,
        fieldName: null,
      },
    ];

    const problems = mapLintHintsToProblems(hints, templates, css);
    expect(problems).toHaveLength(6);

    expect(problems[0]).toMatchObject({
      cardIndex: 0,
      target: "front",
      line: 3,
      fieldName: "missingfield",
    });
    expect(problems[0]!.from).not.toBeNull();
    expect(problems[0]!.to).not.toBeNull();

    expect(problems[1]).toMatchObject({
      cardIndex: 0,
      target: "back",
      line: 2,
      fieldName: "missingcloze",
    });

    expect(problems[2]).toMatchObject({ cardIndex: 1, target: "front", line: 2 });
    expect(problems[3]).toMatchObject({ cardIndex: 1, target: "front", line: 3 });
    expect(problems[4]).toMatchObject({ cardIndex: 1, target: "back", line: 2 });
    expect(problems[5]).toMatchObject({ cardIndex: 1, target: "back", line: 3 });
  });

  it("maps mismatched-section closing tag to its line", () => {
    const hints: TemplateLintHint[] = [
      {
        severity: "warning",
        code: "mismatched-section",
        message: "Closing tag {{/Wrong}} does not match open section {{#Right}}.",
        templateOrd: 0,
        fieldName: null,
      },
    ];
    const tpls: TemplateSummary[] = [
      {
        ord: 0n,
        name: "Card 1",
        qfmt: "{{#Right}}\nhello\n{{/wrong}}",
        afmt: "{{FrontSide}}<hr id=answer>{{Back}}",
      },
    ];
    const problems = mapLintHintsToProblems(hints, tpls, "");
    expect(problems[0]).toMatchObject({
      cardIndex: 0,
      target: "front",
      line: 3,
    });
  });

  it("leaves omission and whole-CSS hints without source lines (line: null) for Problems list only", () => {
    const hints: TemplateLintHint[] = [
      {
        severity: "warning",
        code: "missing-cloze-marker",
        message:
          "Cloze note type front template has no {{cloze:...}} or {{cloze-only:...}} marker.",
        templateOrd: 0,
        fieldName: null,
      },
      {
        severity: "hint",
        code: "missing-answer-divider",
        message: 'Back template omits {{FrontSide}} and <hr id="answer">.',
        templateOrd: 0,
        fieldName: null,
      },
      {
        severity: "warning",
        code: "unbalanced-css-braces",
        message: "Card CSS has unbalanced `{` / `}` braces or an unclosed string/comment.",
        templateOrd: null,
        fieldName: null,
      },
    ];

    const problems = mapLintHintsToProblems(hints, templates, css);
    expect(problems[0]).toMatchObject({ target: "front", line: null, from: null, to: null });
    expect(problems[1]).toMatchObject({ target: "back", line: null, from: null, to: null });
    expect(problems[2]).toMatchObject({ target: "css", line: null, from: null, to: null });
  });
});
