import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DESKTOP_ROOT = path.resolve(__dirname, "../..");

const LAZY_SCREEN_NAMES = [
  "AddScreen",
  "BrowseScreen",
  "StatsScreen",
  "SettingsScreen",
  "NotetypeScreen",
  "MediaLibraryScreen",
  "QuickAddScreen",
  "AssistantScreen",
  "GenerateCardsScreen",
  "QualityReviewScreen",
  "TranscriptScreen",
  "ShopScreen",
  "StreakScreen",
  "QuestsScreen",
  "EisenhowerMatrixScreen",
  "HabitTrackerScreen",
  "CalendarScreen",
];

describe("JS code splitting guard (H3)", () => {
  it("lazy-loads secondary routes in src/app/router.tsx instead of eager static imports", () => {
    const routerSrc = fs.readFileSync(path.join(DESKTOP_ROOT, "src/app/router.tsx"), "utf8");

    for (const screen of LAZY_SCREEN_NAMES) {
      const staticImport = new RegExp(
        `^import\\s+\\{[^}]*\\b${screen}\\b[^}]*\\}\\s+from\\s+`,
        "m",
      );
      expect(
        staticImport.test(routerSrc),
        `${screen} must be lazy-loaded in router.tsx, not statically imported`,
      ).toBe(false);
    }

    expect(routerSrc).toContain("lazy(");
  });

  it("configures manualChunks in vite.config.ts", () => {
    const viteSrc = fs.readFileSync(path.join(DESKTOP_ROOT, "vite.config.ts"), "utf8");
    expect(viteSrc).toContain("manualChunks");
    expect(viteSrc).toContain("@codemirror");
    expect(viteSrc).toContain("@lezer");
    expect(viteSrc).toContain('"codemirror"');
  });

  it("lazy-loads CodeMirror in LazyAnkiCodeEditor instead of static imports in main, App, router, or NotetypeScreen", () => {
    for (const relPath of [
      "src/main.tsx",
      "src/App.tsx",
      "src/app/router.tsx",
      "src/features/notetypes/NotetypeScreen.tsx",
    ]) {
      const src = fs.readFileSync(path.join(DESKTOP_ROOT, relPath), "utf8");
      expect(
        /^\s*import\s+(?!type\b)[^;]*from\s+["']@(?:codemirror|lezer)\//m.test(src),
        `${relPath} must not statically import @codemirror or @lezer`,
      ).toBe(false);
      expect(
        /^\s*import\s+(?!type\b)[^;]*AnkiCodeEditor/m.test(src),
        `${relPath} must not statically import AnkiCodeEditor`,
      ).toBe(false);
    }

    const lazyWrapper = fs.readFileSync(
      path.join(DESKTOP_ROOT, "src/features/notetypes/studio/LazyAnkiCodeEditor.tsx"),
      "utf8",
    );
    expect(lazyWrapper).toContain('lazy(() => import("./AnkiCodeEditor"))');
    expect(lazyWrapper).toContain("<Suspense");
  });
});
