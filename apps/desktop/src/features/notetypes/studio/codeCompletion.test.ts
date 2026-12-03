import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { buildAnkiCompletions } from "./codeCompletion";

function applyCompletionOption(
  doc: string,
  pos: number,
  fields: string[],
  label: string,
): { doc: string; cursor: number } {
  const res = buildAnkiCompletions({ doc, pos, fields, explicit: true });
  if (!res) throw new Error("Expected completion result");
  const opt = res.options.find((o) => o.label === label);
  if (!opt) {
    throw new Error(
      `Option "${label}" not found in [${res.options.map((o) => o.label).join(", ")}]`,
    );
  }
  let state = EditorState.create({ doc });
  if (typeof opt.apply === "function") {
    const mockView = {
      state,
      dispatch(spec: Parameters<typeof state.update>[0]) {
        state = state.update(spec).state;
      },
    };
    opt.apply(mockView as never, opt, res.from, res.to ?? pos);
  } else {
    const insert = typeof opt.apply === "string" ? opt.apply : opt.label;
    state = state.update({
      changes: { from: res.from, to: res.to, insert },
      selection: { anchor: res.from + insert.length },
    }).state;
  }
  return { doc: state.doc.toString(), cursor: state.selection.main.head };
}

describe("NTR5-COMPLETE: Pure Anki Mustache completion source", () => {
  const fields = ["Word", "Reading", "Audio"];

  it("suggests live draft fields, special Anki fields, and filters after {{", () => {
    const res = buildAnkiCompletions({ doc: "<div>{{", pos: 7, fields, explicit: false });
    expect(res).not.toBeNull();
    const labels = res!.options.map((o) => o.label);

    for (const f of fields) expect(labels).toContain(f);
    for (const special of ["FrontSide", "Tags", "Type", "Deck", "Subdeck", "Card", "CardFlag"]) {
      expect(labels).toContain(special);
    }
    for (const filter of [
      "cloze:",
      "hint:",
      "type:",
      "text:",
      "furigana:",
      "kana:",
      "kanji:",
      "tts:",
    ]) {
      expect(labels).toContain(filter);
    }
  });

  it("NTR5-REV-4a: lists own fields first with highest boost, then special fields, then filters", () => {
    const customFields = ["Zebra", "Word", "Reading"];
    const res = buildAnkiCompletions({
      doc: "<div>{{",
      pos: 7,
      fields: customFields,
      explicit: false,
    });
    expect(res).not.toBeNull();
    const opts = res!.options;
    expect(opts.slice(0, 3).map((o) => o.label)).toEqual(customFields);
    expect(opts.slice(3, 10).map((o) => o.label)).toEqual([
      "FrontSide",
      "Tags",
      "Type",
      "Deck",
      "Subdeck",
      "Card",
      "CardFlag",
    ]);
    expect(opts.slice(10).map((o) => o.label)).toEqual([
      "cloze:",
      "hint:",
      "type:",
      "text:",
      "furigana:",
      "kana:",
      "kanji:",
      "tts:",
    ]);
    const fieldBoost = opts[0]!.boost ?? 0;
    const specialBoost = opts[3]!.boost ?? 0;
    const filterBoost = opts[10]!.boost ?? 0;
    expect(fieldBoost).toBeGreaterThan(specialBoost);
    expect(specialBoost).toBeGreaterThanOrEqual(filterBoost);
  });

  it("inserts field with closing }} without duplicating existing }}", () => {
    const inserted = applyCompletionOption("<div>{{Wo", 9, fields, "Word");
    expect(inserted.doc).toBe("<div>{{Word}}");
    expect(inserted.cursor).toBe("<div>{{Word}}".length);

    const withExistingBraces = applyCompletionOption("<div>{{Wo}}", 9, fields, "Word");
    expect(withExistingBraces.doc).toBe("<div>{{Word}}");
  });

  it("completes fields after filter prefixes like {{cloze: or {{hint:", () => {
    const res = buildAnkiCompletions({ doc: "{{cloze:", pos: 8, fields, explicit: false });
    expect(res).not.toBeNull();
    const labels = res!.options.map((o) => o.label);
    expect(labels).toContain("Word");
    expect(labels).not.toContain("cloze:");

    const applied = applyCompletionOption("{{cloze:", 8, fields, "Word");
    expect(applied.doc).toBe("{{cloze:Word}}");
  });

  it("completes section openers {{# and {{^ with matching closing {{/Field}} and places cursor inside", () => {
    const posApplied = applyCompletionOption("{{#Re", 5, fields, "Reading");
    expect(posApplied.doc).toBe("{{#Reading}}{{/Reading}}");
    expect(posApplied.cursor).toBe("{{#Reading}}".length);

    const negApplied = applyCompletionOption("{{^Au", 5, fields, "Audio");
    expect(negApplied.doc).toBe("{{^Audio}}{{/Audio}}");
    expect(negApplied.cursor).toBe("{{^Audio}}".length);
  });

  it("returns null outside {{...}} unless explicitly requested inside an open tag", () => {
    expect(
      buildAnkiCompletions({ doc: "<div>hello", pos: 10, fields, explicit: false }),
    ).toBeNull();
    expect(
      buildAnkiCompletions({ doc: "{{Word}} hello", pos: 14, fields, explicit: false }),
    ).toBeNull();
  });
});
