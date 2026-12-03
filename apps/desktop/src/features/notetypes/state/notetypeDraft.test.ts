import { describe, expect, it } from "vitest";
import type { NotetypeDetail, NotetypePreset } from "@bibalak/ipc-types";
import {
  computeCompiledDigest,
  FALLBACK_LAYOUT_CATALOG,
} from "@/features/notetypes/simplePresetHelpers";
import {
  createInitialNotetypeDraftState,
  notetypeDraftReducer,
  selectIsCssDirty,
  selectIsDirty,
  selectIsPresetDirty,
  selectIsTemplateDirty,
} from "./notetypeDraft";

function makePreset(mode: "simple" | "advanced", compiledDigest: string | null): NotetypePreset {
  return {
    version: 1,
    mode,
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
    compiledDigest,
  };
}

function makeDetail(overrides: Partial<NotetypeDetail> = {}): NotetypeDetail {
  const templates = overrides.templates ?? [
    {
      ord: 0n,
      name: "Card 1",
      qfmt: "{{Front}}",
      afmt: '{{FrontSide}}<hr id="answer">{{Back}}',
    },
  ];
  const css = overrides.css ?? ".card { font-size: 1.25rem; }";
  const digest = computeCompiledDigest(templates, css);
  return {
    id: 1,
    name: "Basic",
    kind: 0n,
    sort_field: 0n,
    is_image_occlusion: false,
    fields: [
      {
        ord: 0n,
        name: "Front",
        options: { direction: "auto", font: "", size: 0, description: "", kind: "text" },
      },
      {
        ord: 1n,
        name: "Back",
        options: { direction: "auto", font: "", size: 0, description: "", kind: "text" },
      },
    ],
    templates,
    css,
    preset: makePreset("simple", digest),
    ...overrides,
  };
}

describe("NTR1-DRAFT: pure notetypeDraft reducer", () => {
  it("selectNotetype and hydrateDetail initialise clean saved vs draft state and derive dirty=false", () => {
    const nt = makeDetail();
    let state = createInitialNotetypeDraftState();
    expect(selectIsDirty(state)).toBe(false);

    state = notetypeDraftReducer(state, { type: "selectNotetype", id: nt.id });
    expect(state.selectedId).toBe(1);

    state = notetypeDraftReducer(state, {
      type: "hydrateDetail",
      detail: nt,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });
    expect(state.saved?.id).toBe(1);
    expect(state.draft?.editorMode).toBe("simple");
    expect(state.draft?.templates[0]?.qfmt).toBe("{{Front}}");
    expect(selectIsDirty(state)).toBe(false);
  });

  it("editPreset marks dirty until reverted or saved/discarded", () => {
    const nt = makeDetail();
    let state = notetypeDraftReducer(createInitialNotetypeDraftState(), {
      type: "selectNotetype",
      id: nt.id,
      detail: nt,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });

    state = notetypeDraftReducer(state, {
      type: "editPreset",
      updater: (p) => ({ ...p, style: { ...p.style, size: "lg" } }),
    });
    expect(selectIsPresetDirty(state)).toBe(true);
    expect(selectIsDirty(state)).toBe(true);
    expect(state.draft?.preset.style.size).toBe("lg");

    // Reverting back to saved value clears derived dirty without storing any flag
    state = notetypeDraftReducer(state, {
      type: "editPreset",
      updater: (p) => ({ ...p, style: { ...p.style, size: "md" } }),
    });
    expect(selectIsDirty(state)).toBe(false);
  });

  it("editTemplate and editCss track Advanced template/CSS changes and selectTemplate switches active ord", () => {
    const nt = makeDetail({
      preset: makePreset("advanced", "old"),
      templates: [
        { ord: 0n, name: "Card 1", qfmt: "{{Front}}", afmt: "{{Back}}" },
        { ord: 1n, name: "Card 2", qfmt: "{{Back}}", afmt: "{{Front}}" },
      ],
    });
    let state = notetypeDraftReducer(createInitialNotetypeDraftState(), {
      type: "selectNotetype",
      id: nt.id,
      detail: nt,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });

    state = notetypeDraftReducer(state, { type: "selectTemplate", ord: 1 });
    expect(state.selectedTemplateOrd).toBe(1);

    state = notetypeDraftReducer(state, {
      type: "editTemplate",
      ord: 1,
      qfmt: "<p>{{Back}}</p>",
    });
    expect(selectIsTemplateDirty(state, 1)).toBe(true);
    expect(selectIsTemplateDirty(state, 0)).toBe(false);
    expect(selectIsCssDirty(state)).toBe(false);
    expect(selectIsDirty(state)).toBe(true);

    state = notetypeDraftReducer(state, {
      type: "editCss",
      css: ".card { font-size: 1.5rem; }",
    });
    expect(selectIsCssDirty(state)).toBe(true);
    expect(selectIsDirty(state)).toBe(true);
  });

  it("editFields updates draft fields cleanly and marks dirty until discard", () => {
    const nt = makeDetail();
    let state = notetypeDraftReducer(createInitialNotetypeDraftState(), {
      type: "selectNotetype",
      id: nt.id,
      detail: nt,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });

    state = notetypeDraftReducer(state, {
      type: "editFields",
      fields: [
        ...nt.fields,
        {
          ord: 2n,
          name: "Hint",
          options: { direction: "auto", font: "", size: 0, description: "", kind: "text" },
        },
      ],
    });
    expect(state.draft?.fields).toHaveLength(3);
    expect(selectIsDirty(state)).toBe(true);

    state = notetypeDraftReducer(state, {
      type: "discard",
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });
    expect(state.draft?.fields).toHaveLength(2);
    expect(selectIsDirty(state)).toBe(false);
  });

  it("setMode switches Advanced -> Simple as an unsaved draft change and markSaved clears dirty", () => {
    const tmpls = [{ ord: 0n, name: "Card 1", qfmt: "{{Front}}", afmt: "{{Back}}" }];
    const css = ".card { font-size: 1.25rem; }";
    const digest = computeCompiledDigest(tmpls, css);
    const advNt = makeDetail({
      id: 7,
      templates: tmpls,
      css,
      preset: makePreset("advanced", digest),
    });

    let state = notetypeDraftReducer(createInitialNotetypeDraftState(), {
      type: "selectNotetype",
      id: advNt.id,
      detail: advNt,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });
    expect(state.savedMode).toBe("advanced");
    expect(selectIsDirty(state)).toBe(false);

    // Switch back to Simple: code didn't change, but mode changed -> MUST be dirty
    state = notetypeDraftReducer(state, {
      type: "setMode",
      mode: "simple",
      preset: makePreset("simple", digest),
    });
    expect(state.draft?.editorMode).toBe("simple");
    expect(state.draft?.preset.mode).toBe("simple");
    expect(selectIsPresetDirty(state)).toBe(true);
    expect(selectIsDirty(state)).toBe(true);

    // Saving persists saved snapshot and resets dirty to false
    const persisted = makeDetail({
      id: 7,
      templates: tmpls,
      css,
      preset: makePreset("simple", digest),
    });
    state = notetypeDraftReducer(state, {
      type: "markSaved",
      detail: persisted,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });
    expect(state.savedMode).toBe("simple");
    expect(state.draft?.editorMode).toBe("simple");
    expect(selectIsDirty(state)).toBe(false);
  });
});

describe("NTR4-DRAFT: draft field mutations and save reconciliation", () => {
  it("supports add, rename (rewriting templates & preset slots live), reorder (preserving sort field), options, sort field, remove, and discard", () => {
    const nt = makeDetail();
    let state = notetypeDraftReducer(createInitialNotetypeDraftState(), {
      type: "selectNotetype",
      id: nt.id,
      detail: nt,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });

    // Add a new field
    state = notetypeDraftReducer(state, { type: "addFieldDraft", name: "Hint", kind: "text" });
    expect(state.draft?.fields.map((f) => f.name)).toEqual(["Front", "Back", "Hint"]);
    expect(selectIsDirty(state)).toBe(true);

    // Rename "Front" -> "Prompt" updates template + preset slot + compiledDigest live
    state = notetypeDraftReducer(state, {
      type: "renameFieldDraft",
      key: "saved:0",
      newName: "Prompt",
    });
    expect(state.draft?.fields[0]?.name).toBe("Prompt");
    expect(state.draft?.templates[0]?.qfmt).toBe("{{Prompt}}");
    expect(state.draft?.preset.slots.front).toBe("Prompt");
    expect(state.saved?.fields[0]?.name).toBe("Front");

    // Reorder Hint (2) -> position 0 while Prompt ("saved:0") is sort field
    state = notetypeDraftReducer(state, {
      type: "reorderFieldsDraft",
      fromIndex: 2,
      toIndex: 0,
    });
    expect(state.draft?.fields.map((f) => f.name)).toEqual(["Hint", "Prompt", "Back"]);
    expect(state.draft?.sortFieldKey).toBe("saved:0");

    // Update options + switch sort field to Hint ("new-1")
    state = notetypeDraftReducer(state, {
      type: "updateFieldOptionsDraft",
      key: "new-1",
      patch: { direction: "rtl", font: "Amiri", size: 20, description: "Clue" },
    });
    state = notetypeDraftReducer(state, { type: "setSortFieldDraft", key: "new-1" });
    expect(state.draft?.sortFieldKey).toBe("new-1");
    expect(state.draft?.fields[0]?.options.direction).toBe("rtl");

    // Discard restores saved snapshot completely
    state = notetypeDraftReducer(state, {
      type: "discard",
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });
    expect(state.draft?.fields.map((f) => f.name)).toEqual(["Front", "Back"]);
    expect(state.draft?.templates[0]?.qfmt).toBe("{{Front}}");
    expect(state.draft?.sortFieldKey).toBe("saved:0");
    expect(selectIsDirty(state)).toBe(false);
  });

  it("refuses deleting the last field and falls back sortFieldKey when removing the current sort field", () => {
    const nt = makeDetail();
    let state = notetypeDraftReducer(createInitialNotetypeDraftState(), {
      type: "selectNotetype",
      id: nt.id,
      detail: nt,
      layoutCatalog: FALLBACK_LAYOUT_CATALOG,
    });

    state = notetypeDraftReducer(state, { type: "removeFieldDraft", key: "saved:0" });
    expect(state.draft?.fields.map((f) => f.name)).toEqual(["Back"]);
    expect(state.draft?.sortFieldKey).toBe("saved:1");
    expect(state.draft?.preset.slots.front).toBeUndefined();

    // Removing the only remaining field is ignored
    const afterSecondRemove = notetypeDraftReducer(state, {
      type: "removeFieldDraft",
      key: "saved:1",
    });
    expect(afterSecondRemove.draft?.fields.map((f) => f.name)).toEqual(["Back"]);
  });
});
