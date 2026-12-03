import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * WCAG AA contrast and single-source preview palette invariants for globals.css
 * (NTR3-REV-1): `:root`/`.light`, `.dark`, `[data-style="scholar"]`, and
 * `[data-style="game"]` must each define one token block per theme shared by
 * both the app (`<html>`) and scoped previews (`.light` / `.dark`), with no
 * copied `.light` token blocks and `>= 4.5:1` contrast across all combinations.
 */
const css = readFileSync(resolve(process.cwd(), "src/styles/globals.css"), "utf8");

interface CssRuleBlock {
  selectors: string[];
  vars: Record<string, string>;
}

const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
const RULE_RE = /(?:^|\n) {2}([^{}\n@][^{}]*?)\s*\{([^}]*)\}/g;

function parseRuleBlocks(): CssRuleBlock[] {
  const rules: CssRuleBlock[] = [];
  for (const m of cssNoComments.matchAll(RULE_RE)) {
    const rawHeader = m[1].trim();
    const body = m[2];
    const vars: Record<string, string> = {};
    for (const vm of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
      vars[vm[1]] = vm[2].trim();
    }
    if (Object.keys(vars).length === 0) continue;
    const selectors = rawHeader
      .split(",")
      .map((s) => s.trim().replace(/\s+/g, " "))
      .filter(Boolean);
    rules.push({ selectors, vars });
  }
  return rules;
}

const ruleBlocks = parseRuleBlocks();

function blockForSelector(selector: string): Record<string, string> {
  const normalized = selector.trim().replace(/\s+/g, " ");
  const merged: Record<string, string> = {};
  for (const rule of ruleBlocks) {
    if (rule.selectors.includes(normalized)) {
      Object.assign(merged, rule.vars);
    }
  }
  return merged;
}

function ruleDefining(selector: string): CssRuleBlock | undefined {
  const normalized = selector.trim().replace(/\s+/g, " ");
  return ruleBlocks.find((r) => r.selectors.includes(normalized));
}

function block(selector: string): Record<string, string> {
  return blockForSelector(selector);
}

function hslToRgb(triplet: string): [number, number, number] {
  const [h, s, l] = triplet
    .split("/")[0]
    .trim()
    .split(/\s+/)
    .map((v) => parseFloat(v));
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

function luminance([r, g, b]: [number, number, number]) {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string) {
  const [l1, l2] = [luminance(hslToRgb(a)), luminance(hslToRgb(b))].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

const light = block(":root");
const dark = { ...light, ...block(".dark") };
const scholarLightRaw = block('[data-style="scholar"]');
const scholarDarkRaw = block('[data-style="scholar"].dark');
const scholarLight = { ...light, ...scholarLightRaw };
const scholarDark = { ...dark, ...scholarLightRaw, ...scholarDarkRaw };
const gameLightRaw = block('[data-style="game"]');
const gameDarkRaw = block('[data-style="game"].dark');
const gameLight = { ...light, ...gameLightRaw };
const gameDark = { ...dark, ...gameLightRaw, ...gameDarkRaw };
const WHITE = "0 0% 100%";

const textPairs: Array<[string, string]> = [
  ["foreground", "background"],
  ["muted-foreground", "background"],
  ["card-foreground", "card"],
  ["muted-foreground", "card"],
  ["primary-foreground", "primary"],
  ["secondary-foreground", "secondary"],
  ["sidebar-foreground", "sidebar"],
  ["destructive-foreground", "destructive"],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme", (_name, t) => {
  it.each(textPairs)("%s on %s meets 4.5:1", (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["again", "hard", "good", "easy"])("white label on %s meets 4.5:1", (k) => {
    expect(contrast(WHITE, t[k])).toBeGreaterThanOrEqual(4.5);
  });
});

describe("Scholar presentation style tokens", () => {
  it("defines [data-style='scholar'] and [data-style='scholar'].dark overrides", () => {
    expect(ruleDefining('[data-style="scholar"]')).toBeDefined();
    expect(ruleDefining('[data-style="scholar"].dark')).toBeDefined();
    expect(scholarLightRaw.background).toBeTruthy();
    expect(scholarLightRaw.foreground).toBeTruthy();
    expect(scholarLightRaw.primary).toBeTruthy();
    expect(scholarLightRaw["scholar-accent"]).toBeTruthy();
    expect(scholarLightRaw.border).toBeTruthy();
    expect(scholarLightRaw.radius).toBe("0.5rem");
    expect(scholarDarkRaw.background).toBeTruthy();
    expect(scholarDarkRaw.card).toBeTruthy();
    expect(scholarDarkRaw.foreground).toBeTruthy();
    expect(scholarDarkRaw.primary).toBeTruthy();
    expect(scholarDarkRaw["scholar-accent"]).toBeTruthy();
  });

  it("does not override rating, destructive, or focus ring tokens", () => {
    for (const raw of [scholarLightRaw, scholarDarkRaw]) {
      for (const forbidden of [
        "again",
        "hard",
        "good",
        "easy",
        "destructive",
        "destructive-foreground",
        "ring",
      ]) {
        expect(raw[forbidden]).toBeUndefined();
      }
    }
  });

  it("configures Literata and Amiri serif fonts for Scholar headings only", () => {
    expect(css).toMatch(/\[data-style="scholar"\]\s+h1/);
    expect(css).toContain("Literata Variable");
    expect(css).toContain("Amiri");
  });

  describe.each([
    ["scholar light", scholarLight],
    ["scholar dark", scholarDark],
  ])("%s theme", (_name, t) => {
    it.each([
      ...textPairs,
      ["accent-foreground", "accent"] as [string, string],
      ["scholar-accent", "background"] as [string, string],
      ["scholar-accent", "card"] as [string, string],
      ["scholar-accent-foreground", "scholar-accent"] as [string, string],
    ])("%s on %s meets 4.5:1", (fg, bg) => {
      expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
    });

    it.each(["again", "hard", "good", "easy"])("white label on %s meets 4.5:1", (k) => {
      expect(contrast(WHITE, t[k])).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe("Game presentation style tokens", () => {
  it("defines [data-style='game'] and [data-style='game'].dark overrides", () => {
    expect(ruleDefining('[data-style="game"]')).toBeDefined();
    expect(ruleDefining('[data-style="game"].dark')).toBeDefined();
    expect(gameLightRaw.background).toBeTruthy();
    expect(gameLightRaw.foreground).toBeTruthy();
    expect(gameLightRaw.primary).toBeTruthy();
    expect(gameLightRaw["game-gold"]).toBeTruthy();
    expect(gameLightRaw["game-xp"]).toBeTruthy();
    expect(gameLightRaw["game-freeze"]).toBeTruthy();
    expect(gameLightRaw.border).toBeTruthy();
    expect(gameLightRaw.radius).toBe("0.625rem");
    expect(gameDarkRaw.background).toBeTruthy();
    expect(gameDarkRaw.card).toBeTruthy();
    expect(gameDarkRaw.foreground).toBeTruthy();
    expect(gameDarkRaw.primary).toBeTruthy();
    expect(gameDarkRaw["game-gold"]).toBeTruthy();
    expect(gameDarkRaw["game-xp"]).toBeTruthy();
    expect(gameDarkRaw["game-freeze"]).toBeTruthy();
  });

  it("does not override rating, destructive, or focus ring tokens", () => {
    for (const raw of [gameLightRaw, gameDarkRaw]) {
      for (const forbidden of [
        "again",
        "hard",
        "good",
        "easy",
        "destructive",
        "destructive-foreground",
        "ring",
      ]) {
        expect(raw[forbidden]).toBeUndefined();
      }
    }
  });

  it("configures Handjet Variable font for Game headings and .game-hud-level only", () => {
    expect(css).toMatch(/\[data-style="game"\]\s+h1/);
    expect(css).toMatch(/\[data-style="game"\]\s+\.game-hud-level/);
    expect(css).toContain("Handjet Variable");
  });

  describe.each([
    ["game light", gameLight],
    ["game dark", gameDark],
  ])("%s theme", (_name, t) => {
    it.each([
      ...textPairs,
      ["accent-foreground", "accent"] as [string, string],
      ["game-gold", "card"] as [string, string],
      ["game-gold-foreground", "game-gold"] as [string, string],
      ["game-xp", "card"] as [string, string],
      ["game-freeze", "card"] as [string, string],
      ["game-freeze-foreground", "game-freeze"] as [string, string],
    ])("%s on %s meets 4.5:1", (fg, bg) => {
      expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
    });

    it.each(["again", "hard", "good", "easy"])("white label on %s meets 4.5:1", (k) => {
      expect(contrast(WHITE, t[k])).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe("NTR3-REV-1: single-source light/dark preview palettes for every look", () => {
  const PREVIEW_CHECK_KEYS = ["background", "card", "foreground", "primary", "border"] as const;

  it("shares the exact same token rule between :root and .light (no copied .light block)", () => {
    const rootRule = ruleDefining(":root");
    const lightRules = ruleBlocks.filter((r) => r.selectors.includes(".light"));
    expect(rootRule).toBeDefined();
    expect(lightRules).toHaveLength(1);
    expect(lightRules[0]).toBe(rootRule);
  });

  it.each(["scholar", "game"] as const)(
    "[data-style=%s] has matching .light and .dark preview selectors in the same rule blocks",
    (look) => {
      const appLight = `[data-style="${look}"]`;
      const previewLight = `[data-style="${look}"] .light`;
      const appDark = `[data-style="${look}"].dark`;
      const previewDark = `[data-style="${look}"] .dark`;

      const lightRule = ruleDefining(appLight);
      const darkRule = ruleDefining(appDark);
      expect(lightRule).toBeDefined();
      expect(darkRule).toBeDefined();
      expect(lightRule!.selectors).toContain(previewLight);
      expect(darkRule!.selectors).toContain(previewDark);
      // No standalone copied `.light` or `.dark` token blocks for this look
      expect(ruleBlocks.filter((r) => r.selectors.includes(previewLight))).toHaveLength(1);
      expect(ruleBlocks.filter((r) => r.selectors.includes(previewDark))).toHaveLength(1);
    },
  );

  function resolveAppTokens(look: "default" | "scholar" | "game", appTheme: "light" | "dark") {
    const base = appTheme === "dark" ? { ...light, ...dark } : { ...light };
    if (look === "default") return base;
    const lookLight = block(`[data-style="${look}"]`);
    const lookDark = appTheme === "dark" ? block(`[data-style="${look}"].dark`) : {};
    return { ...base, ...lookLight, ...lookDark };
  }

  function resolvePreviewTokens(
    look: "default" | "scholar" | "game",
    appTheme: "light" | "dark",
    previewTheme: "light" | "dark",
  ) {
    const inherited = resolveAppTokens(look, appTheme);
    const baseOverride = previewTheme === "light" ? block(".light") : block(".dark");
    const lookOverride =
      look === "default"
        ? {}
        : previewTheme === "light"
          ? block(`[data-style="${look}"] .light`)
          : block(`[data-style="${look}"] .dark`);
    return { ...inherited, ...baseOverride, ...lookOverride };
  }

  describe.each([
    ["default", "light", "light"],
    ["default", "light", "dark"],
    ["default", "dark", "light"],
    ["default", "dark", "dark"],
    ["scholar", "light", "light"],
    ["scholar", "light", "dark"],
    ["scholar", "dark", "light"],
    ["scholar", "dark", "dark"],
    ["game", "light", "light"],
    ["game", "light", "dark"],
    ["game", "dark", "light"],
    ["game", "dark", "dark"],
  ] as const)("look=%s app=%s preview=%s", (look, appTheme, previewTheme) => {
    it("preview tokens match app tokens for that look and preview theme and pass AA contrast", () => {
      const expected = resolveAppTokens(look, previewTheme);
      const actual = resolvePreviewTokens(look, appTheme, previewTheme);
      for (const k of PREVIEW_CHECK_KEYS) {
        expect(actual[k]).toBe(expected[k]);
      }
      for (const [fg, bg] of [
        ...textPairs,
        ["code-tag", "card"] as [string, string],
        ["code-attr", "card"] as [string, string],
        ["code-string", "card"] as [string, string],
        ["code-mustache", "card"] as [string, string],
      ]) {
        expect(contrast(actual[fg], actual[bg])).toBeGreaterThanOrEqual(4.5);
      }
      for (const ringBg of ["background", "card", "secondary"] as const) {
        expect(contrast(actual.ring, actual[ringBg])).toBeGreaterThanOrEqual(3.0);
      }
    });
  });
});
