import { describe, expect, it } from "vitest";
import type { FieldSummary, LayoutId } from "@bibalak/ipc-types";
import {
  compilePresetClient,
  computeCompiledDigest,
  createPresetForLayout,
  defaultFieldsForNewLayout,
  detectStockPresetClient,
  FALLBACK_LAYOUT_CATALOG,
} from "./simplePresetHelpers";

function field(ord: number, name: string): FieldSummary {
  return {
    ord: BigInt(ord),
    name,
    options: { direction: "auto", font: "", size: 0, description: "" },
  };
}

const ANKI_STOCK_CSS =
  ".card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }";

describe("NTR1-PARITY: Rust <-> TypeScript compiledDigest and stock detection parity", () => {
  it("matches Rust compute_compiled_digest SHA-256 hex on stock Basic and two-template Language card", () => {
    const stockBasicTemplates = [
      {
        name: "Card 1",
        qfmt: "{{Front}}",
        afmt: '{{FrontSide}}\n\n<hr id="answer">\n\n{{Back}}',
      },
    ];
    expect(computeCompiledDigest(stockBasicTemplates, ANKI_STOCK_CSS)).toBe(
      "06fe26460283c319da3d604a5d67ffcc400839efc53a99805d11d56467e23359",
    );

    const languageTemplates = [
      {
        name: "Recognition",
        qfmt: '<div dir="auto">{{Word}}</div>\n{{#Reading}}<div class="reading">{{Reading}}</div>{{/Reading}}',
        afmt: '{{FrontSide}}\n<hr id="answer">\n<div dir="auto">{{Meaning}}</div>',
      },
      {
        name: "Recall",
        qfmt: '<div dir="auto">{{Meaning}}</div>',
        afmt: '{{FrontSide}}\n<hr id="answer">\n<div dir="auto">{{Word}}</div>',
      },
    ];
    const languageCss =
      ".card { font-family: sans-serif; font-size: 1.15rem; text-align: start; }\n.reading { color: hsl(var(--primary)); }";
    expect(computeCompiledDigest(languageTemplates, languageCss)).toBe(
      "e004b4dbdee34e6a4036284fb36bec98023430da7b009a589ee4b13826c9d6ab",
    );
  });

  it("matches Rust strict stock detector for exact stock, whitespace-only change, and one-character change", () => {
    const fields = [field(0, "Front"), field(1, "Back")];

    // 1. Exact stock
    const exact = detectStockPresetClient(
      0,
      fields,
      [{ qfmt: "{{Front}}", afmt: '{{FrontSide}}<hr id="answer">{{Back}}' }],
      ANKI_STOCK_CSS,
    );
    expect(exact?.layout).toBe("basic");
    expect(exact?.style.align).toBe("center");

    // 2. Whitespace-only change (extra spaces/newlines + unquoted hr attribute)
    const wsVariant = detectStockPresetClient(
      0,
      fields,
      [{ qfmt: "  {{Front}} \n", afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}" }],
      "  .card  {  font-family: arial;   font-size: 20px; text-align: center; color: black; background-color: white; }\n",
    );
    expect(wsVariant?.layout).toBe("basic");
    expect(wsVariant?.style.align).toBe("center");

    // 3. One-character change in template rejects stock classification -> null (Advanced mode)
    expect(
      detectStockPresetClient(
        0,
        fields,
        [{ qfmt: "{{Front}}.", afmt: '{{FrontSide}}<hr id="answer">{{Back}}' }],
        ANKI_STOCK_CSS,
      ),
    ).toBeNull();

    // 4. One-character change in CSS rejects stock classification -> null (Advanced mode)
    const oneCharCss = ANKI_STOCK_CSS.replace("20px", "21px");
    expect(
      detectStockPresetClient(
        0,
        fields,
        [{ qfmt: "{{Front}}", afmt: '{{FrontSide}}<hr id="answer">{{Back}}' }],
        oneCharCss,
      ),
    ).toBeNull();
  });

  it("compiles Basic, Basic (and reversed card), and non-default Style options cleanly", () => {
    const fields = [field(0, "Front"), field(1, "Back")];
    const basicPreset = createPresetForLayout("basic", FALLBACK_LAYOUT_CATALOG, fields);
    const basicCompiled = compilePresetClient(basicPreset, fields, FALLBACK_LAYOUT_CATALOG);
    expect(basicCompiled.templates).toEqual([
      {
        name: "Card 1",
        qfmt: '<div dir="auto" class="keepsake-front">{{Front}}</div>',
        afmt: '{{FrontSide}}<hr id="answer"><div dir="auto" class="keepsake-back">{{Back}}</div>',
      },
    ]);
    expect(basicCompiled.css).toContain(
      'font-family: ui-serif, Georgia, Cambria, "Times New Roman"',
    );
    expect(basicCompiled.css).toContain("text-align: start;");
    expect(basicCompiled.compiledDigest).toMatch(/^[0-9a-f]{64}$/);

    const reversedPreset = createPresetForLayout("basic-reversed", FALLBACK_LAYOUT_CATALOG, fields);
    const reversedCompiled = compilePresetClient(reversedPreset, fields, FALLBACK_LAYOUT_CATALOG);
    expect(reversedCompiled.templates).toHaveLength(2);
    expect(reversedCompiled.templates[1]!.name).toBe("Card 2");
    expect(reversedCompiled.templates[1]!.qfmt).toBe(
      '<div dir="auto" class="keepsake-front">{{Back}}</div>',
    );

    const styledPreset = {
      ...basicPreset,
      style: {
        preset: "clean-sans" as const,
        font: "clean-sans" as const,
        size: "lg" as const,
        align: "center" as const,
        accent: "forest" as const,
        surface: "soft-paper" as const,
        divider: "accent-bar" as const,
      },
    };
    const styledCompiled = compilePresetClient(styledPreset, fields, FALLBACK_LAYOUT_CATALOG);
    expect(styledCompiled.css).toContain("--card-accent: #2d6a4f;");
    expect(styledCompiled.css).toContain("font-size: 1.5rem;");
    expect(styledCompiled.css).toContain("text-align: center;");
    expect(styledCompiled.css).toContain("background: #faf7f2;");
  });

  it("NTR6b-PARITY: pins identical compiledDigest SHA-256 hex across all 7 catalog presets and 2 non-default styles", () => {
    const compileDefault = (layout: LayoutId): string => {
      const entry = FALLBACK_LAYOUT_CATALOG.find((c) => c.layout === layout)!;
      const fields = defaultFieldsForNewLayout(entry).map((f, idx) => field(idx, f.name));
      const preset = createPresetForLayout(layout, FALLBACK_LAYOUT_CATALOG);
      return compilePresetClient(preset, fields, FALLBACK_LAYOUT_CATALOG).compiledDigest;
    };

    const basicFields = [field(0, "Front"), field(1, "Back")];
    const cleanForestDigest = compilePresetClient(
      {
        ...createPresetForLayout("basic", FALLBACK_LAYOUT_CATALOG),
        style: {
          preset: "clean-sans",
          font: "clean-sans",
          size: "lg",
          align: "center",
          accent: "forest",
          surface: "soft-paper",
          divider: "accent-bar",
        },
      },
      basicFields,
      FALLBACK_LAYOUT_CATALOG,
    ).compiledDigest;

    const darkScholarDigest = compilePresetClient(
      {
        ...createPresetForLayout("basic", FALLBACK_LAYOUT_CATALOG),
        style: {
          preset: "library-scholar",
          font: "classic-serif",
          size: "xl",
          align: "auto",
          accent: "high-contrast",
          surface: "bordered",
          divider: "none",
        },
      },
      basicFields,
      FALLBACK_LAYOUT_CATALOG,
    ).compiledDigest;

    const actual = {
      basic: compileDefault("basic"),
      "basic-reversed": compileDefault("basic-reversed"),
      cloze: compileDefault("cloze"),
      "type-in": compileDefault("type-in"),
      "audio-text": compileDefault("audio-text"),
      "image-text": compileDefault("image-text"),
      "language-card": compileDefault("language-card"),
      "clean-sans-forest-paper": cleanForestDigest,
      "dark-scholar-bordered": darkScholarDigest,
    };

    // Keep identical to crates/bibalak-core/src/notetype_preset.rs `ntr6b_catalog_and_styled_presets_match_ts_digests`
    const expected: Record<keyof typeof actual, string> = {
      basic: "b85d3c9722073ad50348ffe7f6af26439fe8589b487d9fe1c1dd0ae010c7b23d",
      "basic-reversed": "22fb7f39f0321803d2ccef0103de2ca2812a920665d4951f59defab1f95cf625",
      cloze: "c1be5624dfe5f35a694b98639f8099b85aded0d8cd19b275036497934d286183",
      "type-in": "05ebb11f25db68f281adc90ac0edb3c1cc0408f2423ce3fd061c2eb11350d13a",
      "audio-text": "17ed44cf52dc687760350d0d49a51b44f73aa19a21f3f32dfd09e1648b1e196c",
      "image-text": "085413d1b836ef80de0729ab29d1f409e72679262b9e7c4a0e48f7a30b8456cb",
      "language-card": "73459f53ca56eff62fd1d71dc23b1cc95ae392e21b6c46a4f9a04d1592966a94",
      "clean-sans-forest-paper": "7b39a29555486caa7f1e0f0b4f37436bb3e4607d3b05e8fe5de37b47fcd70462",
      "dark-scholar-bordered": "f8e689bc1ea2798cf1c0bf0c77e43612e50f4d3df66c10398e309a6a345c3aea",
    };

    expect(Object.keys(actual).length).toBeGreaterThanOrEqual(9);
    expect(actual).toEqual(expected);
  });
});
