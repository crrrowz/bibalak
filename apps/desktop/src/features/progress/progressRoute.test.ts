import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { router } from "@/app/router";
import { useStyle } from "@/stores/style";
import { browseBackToProgressSearch, validateProgressSearch } from "./progressSearch";

vi.mock("@/lib/platform", () => ({
  platform: {
    isAvailable: () => false,
    invoke: vi.fn(),
    listen: vi.fn(() => () => {}),
  },
}));

async function navigateAndReadLocation(initialUrl: string) {
  const history = createMemoryHistory({ initialEntries: [initialUrl] });
  router.update({ history });
  await router.load();
  return router.state.location;
}

describe("PROG3-ROUTE & PROG4-ROUTE: /progress route and legacy redirects", () => {
  afterEach(() => {
    useStyle.getState().setStyle("default");
  });

  it("registers /progress, keeps /character style-gated in Default, and redirects /transcript", async () => {
    expect(router.routesByPath["/progress"]).toBeDefined();
    expect(router.routesByPath["/character"]).toBeDefined();
    expect(router.routesByPath["/transcript"]).toBeDefined();

    useStyle.getState().setStyle("default");
    const defaultCharLoc = await navigateAndReadLocation("/character");
    expect(defaultCharLoc.pathname).toBe("/character");

    const defaultTransLoc = await navigateAndReadLocation("/transcript");
    expect(defaultTransLoc.pathname).toBe("/progress");
    expect(defaultTransLoc.search).toMatchObject({ tab: "all" });

    useStyle.getState().setStyle("game");
    const gameTransLoc = await navigateAndReadLocation("/transcript");
    expect(gameTransLoc.pathname).toBe("/progress");
    expect(gameTransLoc.search).toMatchObject({ tab: "all" });

    useStyle.getState().setStyle("scholar");
    const scholarTransLoc = await navigateAndReadLocation("/transcript");
    expect(scholarTransLoc.pathname).toBe("/progress");
    expect(scholarTransLoc.search).toMatchObject({ tab: "transcript" });
  });

  it.each([
    ["/character", { tab: "wardrobe" }, ""],
    ["/character?tab=stable", { tab: "stable" }, ""],
    ["/character?tab=achievements", { tab: "all" }, "achievements"],
    ["/character?tab=appearance", { tab: "wardrobe", sub: "appearance" }, ""],
    ["/character?tab=wardrobe", { tab: "wardrobe" }, ""],
    ["/character?tab=paths", { tab: "wardrobe", sub: "paths" }, ""],
  ] as const)(
    "redirects Game %s -> /progress with %o and hash %s",
    async (fromUrl, expectedSearch, expectedHash) => {
      useStyle.getState().setStyle("game");
      const loc = await navigateAndReadLocation(fromUrl);
      expect(loc.pathname).toBe("/progress");
      expect(loc.search).toMatchObject(expectedSearch);
      expect(loc.hash.replace(/^#/, "")).toBe(expectedHash);
    },
  );

  it.each([
    ["/character", { tab: "transcript" }, "portrait"],
    ["/character?tab=achievements", { tab: "all" }, "achievements"],
    ["/character?tab=appearance", { tab: "transcript" }, "portrait"],
    ["/character?tab=wardrobe", { tab: "transcript" }, "portrait"],
    ["/character?tab=paths", { tab: "transcript" }, "portrait"],
    ["/character?tab=stable", { tab: "transcript" }, "portrait"],
  ] as const)(
    "redirects Scholar %s -> /progress with %o and hash %s",
    async (fromUrl, expectedSearch, expectedHash) => {
      useStyle.getState().setStyle("scholar");
      const loc = await navigateAndReadLocation(fromUrl);
      expect(loc.pathname).toBe("/progress");
      expect(loc.search).toMatchObject(expectedSearch);
      expect(loc.hash.replace(/^#/, "")).toBe(expectedHash);
    },
  );

  it("validates /progress search params (tab, horizon, deck)", async () => {
    const loc = await navigateAndReadLocation("/progress?tab=week&horizon=3m&deck=4");
    expect(loc.pathname).toBe("/progress");
    expect(loc.search).toEqual({ tab: "week", horizon: "3m", deck: 4 });

    await navigateAndReadLocation("/progress?tab=bogus&horizon=invalid");
    const match = router.state.matches.find((m) => m.routeId === "/progress");
    expect(match?.search).toEqual({ tab: undefined, horizon: undefined, deck: undefined });
    expect(validateProgressSearch({ tab: "bogus", horizon: "invalid" })).toEqual({
      tab: undefined,
      horizon: undefined,
      deck: undefined,
    });
  });

  it("redirects /quests -> /progress?tab=today and keeps deck", async () => {
    const loc = await navigateAndReadLocation("/quests");
    expect(loc.pathname).toBe("/progress");
    expect(loc.search).toMatchObject({ tab: "today" });

    const locWithDeck = await navigateAndReadLocation("/quests?deck=2");
    expect(locWithDeck.pathname).toBe("/progress");
    expect(locWithDeck.search).toMatchObject({ tab: "today", deck: 2 });
  });

  it("redirects /streak -> /progress?tab=month and keeps deck", async () => {
    const loc = await navigateAndReadLocation("/streak");
    expect(loc.pathname).toBe("/progress");
    expect(loc.search).toMatchObject({ tab: "month" });

    const locWithDeck = await navigateAndReadLocation("/streak?deck=2");
    expect(locWithDeck.pathname).toBe("/progress");
    expect(locWithDeck.search).toMatchObject({ tab: "month", deck: 2 });
  });

  it.each([
    ["/stats?range=7d&deck=2", { tab: "week", deck: 2 }],
    ["/stats?range=1m&deck=2", { tab: "month", deck: 2 }],
    ["/stats?range=3m&deck=2", { tab: "all", horizon: "3m", deck: 2 }],
    ["/stats?range=1y", { tab: "all", horizon: "1y" }],
    ["/stats?range=all", { tab: "all", horizon: "all" }],
    ["/stats", { tab: "all" }],
  ] as const)("redirects %s -> /progress with %o", async (fromUrl, expectedSearch) => {
    const loc = await navigateAndReadLocation(fromUrl);
    expect(loc.pathname).toBe("/progress");
    expect(loc.search).toMatchObject(expectedSearch);
  });

  it("maps Browse Back to Progress params preserving tab, horizon, and deck", () => {
    expect(
      browseBackToProgressSearch({
        backTab: "all",
        backHorizon: "3m",
        backDeck: 4,
      }),
    ).toEqual({ tab: "all", horizon: "3m", deck: 4 });

    expect(
      browseBackToProgressSearch({
        backTab: "today",
        backDeck: 2,
      }),
    ).toEqual({ tab: "today", deck: 2 });

    expect(
      browseBackToProgressSearch({
        backRange: "7d",
        backDeck: 5,
      }),
    ).toEqual({ tab: "week", deck: 5 });
  });
});
