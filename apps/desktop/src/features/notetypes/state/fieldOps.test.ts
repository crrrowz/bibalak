import { describe, expect, it } from "vitest";
import type { NotetypePreset, TemplateSummary } from "@bibalak/ipc-types";
import { computeCompiledDigest } from "../simplePresetHelpers";
import {
  planFieldSaveOps,
  reconcilePartialFieldSave,
  renameFieldInDraft,
  renameFieldInPreset,
  rewriteTemplateField,
  validateFieldName,
  type DraftFieldRecord,
} from "./fieldOps";

/**
 * TypeScript <-> Rust parity tests mirroring `crates/bibalak-db/src/notetype/fields.rs`:
 * - `rename_field_rejects_duplicate_and_template_syntax`
 * - `rename_field_updates_name_and_all_template_syntax`
 * - `rename_field_rewrites_template_refs_case_insensitively`
 * - `rename_field_updates_keepsake_preset_slots_and_digest`
 *
 * Remember to keep the Rust test comments in sync when editing `rewriteTemplateField`
 * or `renameFieldInPreset`.
 */
describe("NTR4-RENAME: Rust rename_field parity and validation", () => {
  it("mirrors Rust rename_field_rejects_duplicate_and_template_syntax", () => {
    // Fields are "Front" (0) and "Back" (1); renaming field 1 ("Back"):
    expect(validateFieldName("Front", ["Front"])).toBe("duplicate");
    expect(validateFieldName("front", ["Front"])).toBe("duplicate");
    for (const bad of ["A:B", "A{B", "A}B", 'A"B', "#A", "^A", "/A", "   "]) {
      const problem = validateFieldName(bad, ["Front"]);
      expect(problem, `${JSON.stringify(bad)} must be rejected`).not.toBeNull();
    }
    // Renaming a field to its own name with different case is allowed (otherNames excludes self).
    expect(validateFieldName("BACK", ["Front"])).toBeNull();
  });

  it("mirrors Rust rename_field_updates_name_and_all_template_syntax", () => {
    const q1 = "{{Front}}";
    const a1 = "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}";
    const q2 = "{{#Front}}{{text:Front}}{{/Front}}";
    const a2 = "{{FrontSide}}\n\n{{^Front}}No front{{/Front}}";

    expect(rewriteTemplateField(q1, "Front", "Question")).toBe("{{Question}}");
    expect(rewriteTemplateField(a1, "Front", "Question")).toBe(a1);
    expect(rewriteTemplateField(q2, "Front", "Question")).toBe(
      "{{#Question}}{{text:Question}}{{/Question}}",
    );
    expect(rewriteTemplateField(a2, "Front", "Question")).toBe(
      "{{FrontSide}}\n\n{{^Question}}No front{{/Question}}",
    );
  });

  it("mirrors Rust rename_field_rewrites_template_refs_case_insensitively", () => {
    expect(rewriteTemplateField("{{front}}", "Front", "Prompt")).toBe("{{Prompt}}");
    expect(rewriteTemplateField("{{ Front }}", "Front", "Prompt")).toBe("{{ Prompt }}");
    expect(rewriteTemplateField("{{cloze:front}}", "Front", "Prompt")).toBe("{{cloze:Prompt}}");
    expect(rewriteTemplateField("{{FrontSide}}", "Front", "Prompt")).toBe("{{FrontSide}}");
  });

  it("mirrors Rust rename_field_updates_keepsake_preset_slots_and_digest", () => {
    const oldTemplates: TemplateSummary[] = [
      {
        ord: 0n,
        name: "Card 1",
        qfmt: '<div dir="auto" class="keepsake-front">{{Front}}</div>',
        afmt: '{{FrontSide}}\n<hr id="answer">\n<div dir="auto" class="keepsake-back">{{Back}}</div>',
      },
    ];
    const css = ".card { font-family: serif; }";
    const prevDigest = computeCompiledDigest(oldTemplates, css);
    const preset: NotetypePreset = {
      version: 1,
      mode: "simple",
      layout: "basic",
      slots: { front: "Front", back: "Back" },
      options: {
        includeReverse: false,
        useFurigana: false,
        showTranscriptOnFront: false,
        ttsFallback: false,
        ttsLang: null,
      },
      style: {
        preset: "paper-editorial",
        font: "default",
        size: "md",
        align: "auto",
        accent: "theme",
        surface: "theme",
        divider: "hairline",
      },
      compiledDigest: prevDigest,
    };

    const result = renameFieldInDraft({
      templates: oldTemplates,
      preset,
      css,
      oldName: "Front",
      newName: "Prompt",
    });

    expect(result.preset.slots.front).toBe("Prompt");
    expect(result.preset.slots.back).toBe("Back");
    expect(result.templates[0]!.qfmt).toBe(
      '<div dir="auto" class="keepsake-front">{{Prompt}}</div>',
    );
    const expectedDigest = computeCompiledDigest(result.templates, css);
    expect(result.preset.compiledDigest).toBe(expectedDigest);
    expect(result.preset.compiledDigest).not.toBe(prevDigest);

    // If preset had no compiledDigest or did not match oldTemplates, slots update without inventing a digest.
    const customPreset = { ...preset, compiledDigest: null };
    const noDigest = renameFieldInPreset(
      customPreset,
      "Front",
      "Prompt",
      oldTemplates,
      result.templates,
      css,
    );
    expect(noDigest.slots.front).toBe("Prompt");
    expect(noDigest.compiledDigest).toBeNull();
  });
});

function makeFieldSummary(
  ord: number,
  name: string,
  kind: "text" | "image" | "audio" | "video" = "text",
) {
  return {
    ord: BigInt(ord),
    name,
    options: { direction: "auto" as const, font: "", size: 0, description: "", kind },
  };
}

function makeDraftRecord(
  savedOrd: number | null,
  name: string,
  key = savedOrd !== null ? `saved:${savedOrd}` : `new-${name}`,
  kind: "text" | "image" | "audio" | "video" = "text",
): DraftFieldRecord {
  return {
    key,
    savedOrd,
    name,
    options: { direction: "auto", font: "", size: 0, description: "", kind },
  };
}

describe("NTR4-DRAFT: planFieldSaveOps & partial failure reconciliation", () => {
  it("orders ops as remove (desc) -> rename -> add -> reorder -> options -> setSortField", () => {
    const saved = [
      makeFieldSummary(0, "Front"),
      makeFieldSummary(1, "Back"),
      makeFieldSummary(2, "Extra"),
    ];
    const draft: DraftFieldRecord[] = [
      makeDraftRecord(1, "Answer"),
      makeDraftRecord(null, "Hint", "new-1"),
      {
        ...makeDraftRecord(0, "Front"),
        options: { direction: "rtl", font: "Amiri", size: 22, description: "Term", kind: "text" },
      },
    ];

    const ops = planFieldSaveOps({
      savedFields: saved,
      savedSortOrd: 0,
      draftFields: draft,
      draftSortKey: "new-1",
    });

    expect(ops.map((o) => o.type)).toEqual([
      "remove",
      "rename",
      "add",
      "reorder",
      "saveOptions",
      "setSortField",
    ]);
    expect(ops[0]).toMatchObject({ type: "remove", ord: 2 });
    expect(ops[1]).toMatchObject({ type: "rename", ord: 1, name: "Answer" });
    expect(ops[2]).toMatchObject({ type: "add", name: "Hint", fieldKey: "new-1" });
    expect(ops[3]).toMatchObject({ type: "reorder", newOrder: [1, 2, 0] });
    expect(ops[4]).toMatchObject({
      type: "saveOptions",
      ord: 2,
      options: expect.objectContaining({ direction: "rtl", size: 22 }),
    });
    expect(ops[5]).toMatchObject({ type: "setSortField", ord: 1 });
  });

  it("removes highest savedOrd first when deleting multiple fields", () => {
    const saved = [
      makeFieldSummary(0, "A"),
      makeFieldSummary(1, "B"),
      makeFieldSummary(2, "C"),
      makeFieldSummary(3, "D"),
    ];
    const draft: DraftFieldRecord[] = [makeDraftRecord(1, "B"), makeDraftRecord(3, "D")];
    const ops = planFieldSaveOps({
      savedFields: saved,
      savedSortOrd: 0,
      draftFields: draft,
      draftSortKey: "saved:1",
    });
    const removes = ops.filter((o) => o.type === "remove");
    expect(removes.map((o) => (o.type === "remove" ? o.ord : -1))).toEqual([2, 0]);
  });

  it("supports removing a field and adding a new field with the same name", () => {
    const saved = [makeFieldSummary(0, "Front"), makeFieldSummary(1, "Extra")];
    const draft: DraftFieldRecord[] = [
      makeDraftRecord(0, "Front"),
      makeDraftRecord(null, "Extra", "new-1", "audio"),
    ];
    const ops = planFieldSaveOps({
      savedFields: saved,
      savedSortOrd: 0,
      draftFields: draft,
      draftSortKey: "saved:0",
    });
    expect(ops.map((o) => o.type)).toEqual(["remove", "add", "saveOptions"]);
    expect(ops[0]).toMatchObject({ type: "remove", ord: 1 });
    expect(ops[1]).toMatchObject({ type: "add", name: "Extra" });
    expect(ops[2]).toMatchObject({ type: "saveOptions", ord: 1 });
  });

  it("handles rename chains (A->B, B->C) and mutual swaps (A<->B) without duplicate collisions", () => {
    const saved = [makeFieldSummary(0, "A"), makeFieldSummary(1, "B")];
    const chainDraft = [makeDraftRecord(0, "B"), makeDraftRecord(1, "C")];
    const chainOps = planFieldSaveOps({
      savedFields: saved,
      savedSortOrd: 0,
      draftFields: chainDraft,
      draftSortKey: "saved:0",
    });
    expect(chainOps.map((o) => (o.type === "rename" ? `${o.ord}:${o.name}` : o.type))).toEqual([
      "1:C",
      "0:B",
    ]);

    const swapDraft = [makeDraftRecord(0, "B"), makeDraftRecord(1, "A")];
    const swapOps = planFieldSaveOps({
      savedFields: saved,
      savedSortOrd: 0,
      draftFields: swapDraft,
      draftSortKey: "saved:0",
    });
    const renames = swapOps.filter((o) => o.type === "rename");
    expect(renames).toHaveLength(3);
    expect(renames[1]).toMatchObject({ ord: 1, name: "A" });
    expect(renames[2]).toMatchObject({ ord: 0, name: "B" });
  });

  it("replaces all saved fields without violating server last-field guard", () => {
    const saved = [makeFieldSummary(0, "Front"), makeFieldSummary(1, "Back")];
    const draft = [makeDraftRecord(null, "Term", "new-1"), makeDraftRecord(null, "Front", "new-2")];
    const ops = planFieldSaveOps({
      savedFields: saved,
      savedSortOrd: 0,
      draftFields: draft,
      draftSortKey: "new-1",
    });
    // One saved field stays alive (with temporary name if colliding with a new field),
    // new fields are added, then final saved field is removed.
    const types = ops.map((o) => o.type);
    expect(types.filter((t) => t === "remove")).toHaveLength(2);
    expect(types.filter((t) => t === "add")).toHaveLength(2);
    expect(types.lastIndexOf("remove")).toBeGreaterThan(types.lastIndexOf("add"));
  });

  it("reconciles partial save failure so completed adds/renames don't repeat and pending reorder/sort stays queued", () => {
    const saved = [makeFieldSummary(0, "Front"), makeFieldSummary(1, "Back")];
    const draftFields: DraftFieldRecord[] = [
      makeDraftRecord(1, "Answer"),
      makeDraftRecord(null, "Hint", "new-1"),
      makeDraftRecord(0, "Front"),
    ];
    const ops = planFieldSaveOps({
      savedFields: saved,
      savedSortOrd: 0,
      draftFields,
      draftSortKey: "new-1",
    });
    // Simulate first 2 ops (rename Back->Answer, add Hint) succeeding on server, then reorder failed:
    const refreshedServerFields = [
      makeFieldSummary(0, "Front"),
      makeFieldSummary(1, "Answer"),
      makeFieldSummary(2, "Hint"),
    ];
    const reconciled = reconcilePartialFieldSave({
      plannedOps: ops,
      completedCount: 2,
      savedFieldsBefore: saved,
      refreshedFields: refreshedServerFields,
      draftFields,
      draftSortKey: "new-1",
    });
    expect(reconciled.draftFields.map((f) => `${f.key}:${f.savedOrd}:${f.name}`)).toEqual([
      "saved:1:1:Answer",
      "saved:2:2:Hint",
      "saved:0:0:Front",
    ]);
    expect(reconciled.draftSortKey).toBe("saved:2");

    // Re-planning on top of refreshed server state emits ONLY reorder + setSortField (never repeats add!)
    const retryOps = planFieldSaveOps({
      savedFields: refreshedServerFields,
      savedSortOrd: 0,
      draftFields: reconciled.draftFields,
      draftSortKey: reconciled.draftSortKey,
    });
    expect(retryOps).toEqual([
      { type: "reorder", newOrder: [1, 2, 0] },
      { type: "setSortField", ord: 1, fieldKey: "saved:2" },
    ]);
  });
});
