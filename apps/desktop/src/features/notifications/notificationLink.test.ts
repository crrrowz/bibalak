import { describe, expect, it, vi } from "vitest";
import { navigateToNotificationLink } from "./notificationLink";

describe("PROG4-ROUTE: navigateToNotificationLink", () => {
  it("parses path, query params, and hash cleanly without polluting tab param", () => {
    const navigate = vi.fn();

    navigateToNotificationLink("/progress?tab=all#achievements", navigate);
    expect(navigate).toHaveBeenCalledWith("/progress", { tab: "all" }, "achievements");

    navigate.mockClear();
    navigateToNotificationLink("/progress?tab=wardrobe&sub=paths", navigate);
    expect(navigate).toHaveBeenCalledWith(
      "/progress",
      { tab: "wardrobe", sub: "paths" },
      undefined,
    );

    navigate.mockClear();
    navigateToNotificationLink("/progress?tab=transcript#portrait", navigate);
    expect(navigate).toHaveBeenCalledWith("/progress", { tab: "transcript" }, "portrait");
  });
});
