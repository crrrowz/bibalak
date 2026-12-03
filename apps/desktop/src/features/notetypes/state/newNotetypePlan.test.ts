import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LayoutCatalogEntry, NotetypeDetail, NotetypePreset } from "@bibalak/ipc-types";
import { MOCK_LAYOUT_CATALOG } from "@/dev/mocks/notetypes";
import {
  buildNewNotetypePlan,
  executeNewNotetypePlan,
  suggestUniqueNotetypeName,
  validateNotetypeName,
} from "./newNotetypePlan";

function makeDetail(overrides: Partial<NotetypeDetail> = {}): NotetypeDetail {
  return {
    id: 42,
    name: "New Card",
    kind: 0n,
    sort_field: 0n,
    fields: [
      {
        ord: 0n,
        name: "Front",
        options: { direction: "auto", font: "", size: 0, description: "" },
      },
      { ord: 1n, name: "Back", options: { direction: "auto", font: "", size: 0, description: "" } },
    ],
    templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Front}}", afmt: "{{Back}}" }],
    css: ".card {}",
    preset: null,
    ...overrides,
  };
}

function makeFakeApi() {
  const details = new Map<number, NotetypeDetail>();
  return {
    details,
    api: {
      createNotetype: vi.fn(async (name: string, kind: number) => {
        const d = makeDetail({
          id: 50,
          name,
          kind: BigInt(kind),
          fields:
            kind === 1
              ? [
                  {
                    ord: 0n,
                    name: "Text",
                    options: { direction: "auto", font: "", size: 0, description: "" },
                  },
                ]
              : [
                  {
                    ord: 0n,
                    name: "Front",
                    options: { direction: "auto", font: "", size: 0, description: "" },
                  },
                  {
                    ord: 1n,
                    name: "Back",
                    options: { direction: "auto", font: "", size: 0, description: "" },
                  },
                ],
        });
        details.set(d.id, d);
        return structuredClone(d);
      }),
      listStockNotetypes: vi.fn(async () => [
        "Basic",
        "Basic (and reversed card)",
        "Basic (optional reversed card)",
        "Basic (type in the answer)",
        "Cloze",
        "Image Occlusion",
      ]),
      addStockNotetype: vi.fn(async (index: number) => {
        const d = makeDetail({
          id: 60 + index,
          name: "Image Occlusion",
          kind: 1n,
          fields: [
            {
              ord: 0n,
              name: "Occlusion",
              options: { direction: "auto", font: "", size: 0, description: "" },
            },
            {
              ord: 1n,
              name: "Image",
              options: { direction: "auto", font: "", size: 0, description: "", kind: "image" },
            },
          ],
          templates: [
            { ord: 0n, name: "Image Occlusion", qfmt: "{{Occlusion}}", afmt: "{{Image}}" },
          ],
        });
        details.set(d.id, d);
        return structuredClone(d);
      }),
      duplicateNotetype: vi.fn(async (_sourceId: number, copyNameBase: string) => {
        const d = makeDetail({
          id: 70,
          name: `${copyNameBase} copy`,
          preset: {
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
              size: "md",
              align: "center",
              accent: "theme",
              surface: "theme",
              divider: "hairline",
              font: "default",
            },
            compiledDigest: null,
          },
        });
        details.set(d.id, d);
        return structuredClone(d);
      }),
      renameNotetype: vi.fn(async (id: number, name: string) => {
        const d = details.get(id);
        if (d) d.name = name;
      }),
      renameField: vi.fn(async (id: number, ord: number, name: string) => {
        const d = details.get(id);
        const f = d?.fields.find((x) => Number(x.ord) === ord);
        if (f) f.name = name;
      }),
      addField: vi.fn(async (id: number, name: string) => {
        const d = details.get(id);
        if (d) {
          d.fields.push({
            ord: BigInt(d.fields.length),
            name,
            options: { direction: "auto", font: "", size: 0, description: "" },
          });
        }
      }),
      removeField: vi.fn(async (id: number, ord: number) => {
        const d = details.get(id);
        if (d) {
          d.fields.splice(ord, 1);
          d.fields.forEach((f, idx) => {
            f.ord = BigInt(idx);
          });
        }
      }),
      reorderFields: vi.fn(async (id: number, order: number[]) => {
        const d = details.get(id);
        if (d) {
          d.fields = order.map((oldIdx, idx) => ({
            ...d.fields[oldIdx]!,
            ord: BigInt(idx),
          }));
        }
      }),
      saveFieldOptions: vi.fn(async (id: number, ord: number, options) => {
        const d = details.get(id);
        const f = d?.fields.find((x) => Number(x.ord) === ord);
        if (f) f.options = { ...options };
      }),
      saveNotetypePreset: vi.fn(async (id: number, preset: NotetypePreset) => {
        const d = details.get(id)!;
        d.preset = preset;
        return structuredClone(d);
      }),
      deleteNotetype: vi.fn(async (id: number) => {
        details.delete(id);
      }),
      getNotetype: vi.fn(async (id: number) => {
        const d = details.get(id);
        return d ? structuredClone(d) : null;
      }),
    },
  };
}

describe("NTR6-CREATE: buildNewNotetypePlan & executeNewNotetypePlan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates empty and duplicate note type names case-insensitively and suggests unique defaults", () => {
    expect(validateNotetypeName("   ", ["Basic"])).toBe("empty");
    expect(validateNotetypeName("basic", ["Basic", "Cloze"])).toBe("duplicate");
    expect(validateNotetypeName("  Medical Anatomy  ", ["Basic"])).toBeNull();
    expect(suggestUniqueNotetypeName("Basic", ["Basic"])).toBe("Basic 2");
    expect(suggestUniqueNotetypeName("Basic", ["Basic", "Basic 2"])).toBe("Basic 3");
  });

  it("executes a layout plan with renamed & added fields, updates preset slots to renamed fields, and targets Design tab", async () => {
    const langEntry = MOCK_LAYOUT_CATALOG.find(
      (c) => c.layout === "language-card",
    ) as LayoutCatalogEntry;
    const plan = buildNewNotetypePlan({
      source: { kind: "layout", entry: langEntry },
      name: "Japanese Vocab",
      fields: [
        { originOrd: 0, originalName: "Word", name: "Term", kind: "text" },
        { originOrd: 1, originalName: "Meaning", name: "Translation", kind: "text" },
        { originOrd: null, originalName: "Reading", name: "Kana", kind: "text" },
        { originOrd: null, name: "Pitch", kind: "text" },
        { originOrd: null, originalName: "Audio", name: "Pronunciation", kind: "audio" },
      ],
    });

    expect(plan.initialTab).toBe("design");
    const { api } = makeFakeApi();
    const res = await executeNewNotetypePlan(plan, api);

    expect(api.createNotetype).toHaveBeenCalledWith("Japanese Vocab", 0);
    expect(api.renameField).toHaveBeenCalledWith(50, 0, "Term");
    expect(api.renameField).toHaveBeenCalledWith(50, 1, "Translation");
    expect(api.addField).toHaveBeenCalledWith(50, "Kana");
    expect(api.addField).toHaveBeenCalledWith(50, "Pitch");
    expect(api.addField).toHaveBeenCalledWith(50, "Pronunciation");
    expect(api.saveFieldOptions).toHaveBeenCalledWith(
      50,
      4,
      expect.objectContaining({ kind: "audio" }),
    );
    expect(api.saveNotetypePreset).toHaveBeenCalledWith(
      50,
      expect.objectContaining({
        layout: "language-card",
        slots: expect.objectContaining({
          word: "Term",
          meaning: "Translation",
          reading: "Kana",
          audio: "Pronunciation",
        }),
      }),
      false,
    );
    expect(res.initialTab).toBe("design");
    expect(res.detail.name).toBe("Japanese Vocab");
  });

  it("finds Image Occlusion dynamically from listStockNotetypes, renames it, and targets Code tab", async () => {
    const { api } = makeFakeApi();
    (api.listStockNotetypes as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      "Basic",
      "Cloze",
      "Image Occlusion",
    ]);
    const plan = buildNewNotetypePlan({
      source: { kind: "io" },
      name: "Anatomy Diagrams",
      fields: [
        { originalName: "Occlusion", name: "Occlusion", kind: "text" },
        { originalName: "Image", name: "Image", kind: "image" },
      ],
    });

    const res = await executeNewNotetypePlan(plan, api);
    expect(api.listStockNotetypes).toHaveBeenCalledTimes(1);
    expect(api.addStockNotetype).toHaveBeenCalledWith(2);
    expect(api.renameNotetype).toHaveBeenCalledWith(62, "Anatomy Diagrams");
    expect(res.initialTab).toBe("code");
    expect(res.detail.name).toBe("Anatomy Diagrams");
  });

  it("duplicates and renames copy source without field mutations, and sets blank to Code tab", async () => {
    const { api } = makeFakeApi();
    const copyPlan = buildNewNotetypePlan({
      source: { kind: "copy", sourceId: 1 },
      name: "Exam Cards",
      fields: [
        { originOrd: 0, originalName: "Front", name: "Front", kind: "text" },
        { originOrd: 1, originalName: "Back", name: "Back", kind: "text" },
      ],
    });
    const copyRes = await executeNewNotetypePlan(copyPlan, api);
    expect(api.duplicateNotetype).toHaveBeenCalledWith(1, "Exam Cards");
    expect(api.renameNotetype).toHaveBeenCalledWith(70, "Exam Cards");
    expect(api.renameField).not.toHaveBeenCalled();
    expect(api.addField).not.toHaveBeenCalled();
    expect(api.removeField).not.toHaveBeenCalled();
    expect(api.reorderFields).not.toHaveBeenCalled();
    expect(api.saveFieldOptions).not.toHaveBeenCalled();
    expect(copyRes.detail.fields.map((f) => f.name)).toEqual(["Front", "Back"]);
    expect(copyRes.initialTab).toBe("design");

    const blankPlan = buildNewNotetypePlan({
      source: { kind: "blank", cardKind: 0 },
      name: "Custom Deck Type",
      fields: [
        { originOrd: 0, originalName: "Front", name: "Cue", kind: "text" },
        { originOrd: 1, originalName: "Back", name: "Response", kind: "text" },
      ],
    });
    const blankRes = await executeNewNotetypePlan(blankPlan, api);
    expect(api.createNotetype).toHaveBeenCalledWith("Custom Deck Type", 0);
    expect(api.saveNotetypePreset).not.toHaveBeenCalled();
    expect(blankRes.initialTab).toBe("code");
  });

  it("NTR6b-FIELDS: removes deleted fields, handles Front deletion + Back->Front rename, keeps 5 kept Language fields in order, and appends added fields", async () => {
    const basicEntry = MOCK_LAYOUT_CATALOG.find((c) => c.layout === "basic") as LayoutCatalogEntry;
    const langEntry = MOCK_LAYOUT_CATALOG.find(
      (c) => c.layout === "language-card",
    ) as LayoutCatalogEntry;

    // 1. Basic Q/A with Back deleted -> created fields == ["Front"]
    {
      const { api } = makeFakeApi();
      const plan = buildNewNotetypePlan({
        source: { kind: "layout", entry: basicEntry },
        name: "Only Front",
        fields: [{ originOrd: 0, originalName: "Front", name: "Front", kind: "text" }],
      });
      const res = await executeNewNotetypePlan(plan, api);
      expect(api.removeField).toHaveBeenCalledWith(50, 1);
      expect(res.detail.fields.map((f) => f.name)).toEqual(["Front"]);
    }

    // 2. Basic Q/A with Front renamed "Question" and "Extra" added -> ["Question","Back","Extra"]
    {
      const { api } = makeFakeApi();
      const plan = buildNewNotetypePlan({
        source: { kind: "layout", entry: basicEntry },
        name: "With Extra",
        fields: [
          { originOrd: 0, originalName: "Front", name: "Question", kind: "text" },
          { originOrd: 1, originalName: "Back", name: "Back", kind: "text" },
          { originOrd: null, name: "Extra", kind: "text" },
        ],
      });
      const res = await executeNewNotetypePlan(plan, api);
      expect(res.detail.fields.map((f) => f.name)).toEqual(["Question", "Back", "Extra"]);
    }

    // 3. Delete Front and rename Back -> "Front" -> ["Front"] without temp rename or rollback
    {
      const { api } = makeFakeApi();
      const plan = buildNewNotetypePlan({
        source: { kind: "layout", entry: basicEntry },
        name: "Single Renamed Back",
        fields: [{ originOrd: 1, originalName: "Back", name: "Front", kind: "text" }],
      });
      const res = await executeNewNotetypePlan(plan, api);
      expect(api.removeField).toHaveBeenCalledWith(50, 0);
      expect(api.renameField).toHaveBeenCalledTimes(1);
      expect(api.renameField).toHaveBeenCalledWith(50, 0, "Front");
      expect(api.deleteNotetype).not.toHaveBeenCalled();
      expect(res.detail.fields.map((f) => f.name)).toEqual(["Front"]);
    }

    // 4. Language card with 2 fields deleted (Meaning & IPA) -> exact 5 kept fields in order
    {
      const { api } = makeFakeApi();
      const plan = buildNewNotetypePlan({
        source: { kind: "layout", entry: langEntry },
        name: "Five Field Lang",
        fields: [
          { originOrd: 0, originalName: "Word", name: "Word", kind: "text" },
          { originOrd: null, originalName: "Reading", name: "Reading", kind: "text" },
          { originOrd: null, originalName: "Audio", name: "Audio", kind: "audio" },
          { originOrd: null, originalName: "Example", name: "Example", kind: "text" },
          { originOrd: null, originalName: "Notes", name: "Notes", kind: "text" },
        ],
      });
      const res = await executeNewNotetypePlan(plan, api);
      expect(res.detail.fields.map((f) => f.name)).toEqual([
        "Word",
        "Reading",
        "Audio",
        "Example",
        "Notes",
      ]);
      expect(res.detail.fields.map((f) => f.options.kind ?? "text")).toEqual([
        "text",
        "text",
        "audio",
        "text",
        "text",
      ]);
    }
  });

  it("rolls back by deleting the created note type when a subsequent field step fails", async () => {
    const langEntry = MOCK_LAYOUT_CATALOG.find((c) => c.layout === "basic") as LayoutCatalogEntry;
    const plan = buildNewNotetypePlan({
      source: { kind: "layout", entry: langEntry },
      name: "Broken Card",
      fields: [
        { originOrd: 0, originalName: "Front", name: "Question", kind: "text" },
        { originOrd: 1, originalName: "Back", name: "Answer", kind: "text" },
      ],
    });
    const { api } = makeFakeApi();
    (api.renameField as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("rename failed"));

    await expect(executeNewNotetypePlan(plan, api)).rejects.toThrow("rename failed");
    expect(api.deleteNotetype).toHaveBeenCalledWith(50);
  });

  it("NTR6-REV-1: never silently maps two layout slots to one field when a required field is omitted", () => {
    const basicEntry = MOCK_LAYOUT_CATALOG.find((c) => c.layout === "basic") as LayoutCatalogEntry;
    const plan = buildNewNotetypePlan({
      source: { kind: "layout", entry: basicEntry },
      name: "Front Only Basic",
      fields: [{ originOrd: 0, originalName: "Front", name: "Front", kind: "text" }],
    });
    const values = Object.values(plan.preset?.slots ?? {});
    expect(new Set(values).size).toBe(values.length);
    expect(plan.preset?.slots).toEqual({ front: "Front" });
  });
});
