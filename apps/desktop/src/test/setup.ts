// Registers jest-dom matchers (toBeInTheDocument, …) on Vitest's `expect`,
// and augments the matcher types globally for the whole test compilation.
import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";
import { ensureLocaleLoaded } from "@/lib/i18n";

// Seed static iframe CSS synchronously in Vitest so real code in cardFrame.ts
// does not need environment sniffing for jsdom.
vi.mock("@/lib/cardFrame", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cardFrame")>();
  return {
    ...actual,
    peekStaticCss: () => "/* card static css */",
    frameStaticCss: () => Promise.resolve("/* card static css */"),
  };
});

await Promise.all([ensureLocaleLoaded("en"), ensureLocaleLoaded("ar")]);

if (typeof Range !== "undefined") {
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  }
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
}
