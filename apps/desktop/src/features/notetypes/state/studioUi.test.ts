import { describe, expect, it } from "vitest";
import { createInitialStudioUiState, resolvePreviewNight, studioUiReducer } from "./studioUi";

describe("studioUiReducer (NTR2-UISTATE)", () => {
  it("initializes with card-first phone segment, front side, desktop preview, and closed sheets", () => {
    const state = createInitialStudioUiState();
    expect(state.activeTab).toBe("design");
    expect(state.phoneSegment).toBe("card");
    expect(state.phoneShowDetail).toBe(false);
    expect(state.searchQuery).toBe("");
    expect(state.listPinned).toBeNull();
    expect(state.cardSide).toBe("front");
    expect(state.cardOrd).toBe(0);
    expect(state.sampleIndex).toBe(0);
    expect(state.previewTheme).toBe("system");
    expect(state.previewDevice).toBe("desktop");
    expect(state.openSheet).toEqual({ kind: "none" });
  });

  it("handles tab, phone segment, detail toggle, and search query actions", () => {
    let state = createInitialStudioUiState();
    state = studioUiReducer(state, { type: "setActiveTab", tab: "code" });
    state = studioUiReducer(state, { type: "setPhoneSegment", segment: "design" });
    state = studioUiReducer(state, { type: "setPhoneShowDetail", show: true });
    state = studioUiReducer(state, { type: "setSearchQuery", query: "Cloze" });

    expect(state.activeTab).toBe("code");
    expect(state.phoneSegment).toBe("design");
    expect(state.phoneShowDetail).toBe(true);
    expect(state.searchQuery).toBe("Cloze");
  });

  it("toggles listPinned relative to responsive default and flips card/sample paging safely", () => {
    let state = createInitialStudioUiState();

    // Below 1440 px defaultCollapsed=true -> first toggle pins open (listPinned=true)
    state = studioUiReducer(state, { type: "toggleListPinned", defaultCollapsed: true });
    expect(state.listPinned).toBe(true);
    // Toggling again collapses (listPinned=false)
    state = studioUiReducer(state, { type: "toggleListPinned", defaultCollapsed: true });
    expect(state.listPinned).toBe(false);

    // Flipping & cardOrd
    state = studioUiReducer(state, { type: "flipCard" });
    expect(state.cardSide).toBe("back");
    state = studioUiReducer(state, { type: "setCardOrd", ord: 1 });
    expect(state.cardOrd).toBe(1);
    expect(state.cardSide).toBe("front");

    // Stepping sampleIndex wraps safely across total note count
    state = studioUiReducer(state, { type: "stepSampleIndex", delta: -1, total: 140 });
    expect(state.sampleIndex).toBe(139);
    state = studioUiReducer(state, { type: "stepSampleIndex", delta: 1, total: 140 });
    expect(state.sampleIndex).toBe(0);
    state = studioUiReducer(state, { type: "stepSampleIndex", delta: 1, total: 0 });
    expect(state.sampleIndex).toBe(0);
  });

  it("manages preview theme override, preview device, sheets, and selection resets", () => {
    let state = createInitialStudioUiState();
    expect(resolvePreviewNight(state.previewTheme, false)).toBe(false);
    expect(resolvePreviewNight(state.previewTheme, true)).toBe(true);

    state = studioUiReducer(state, { type: "togglePreviewTheme", appNight: false });
    expect(state.previewTheme).toBe("dark");
    expect(resolvePreviewNight(state.previewTheme, false)).toBe(true);

    state = studioUiReducer(state, { type: "setPreviewDevice", device: "phone" });
    expect(state.previewDevice).toBe("phone");

    state = studioUiReducer(state, { type: "openSheet", sheet: { kind: "new", mode: "create" } });
    expect(state.openSheet).toEqual({ kind: "new", mode: "create" });

    state = studioUiReducer(state, {
      type: "resetForNotetype",
      activeTab: "design",
      showDetailOnPhone: true,
    });
    expect(state.cardOrd).toBe(0);
    expect(state.sampleIndex).toBe(0);
    expect(state.cardSide).toBe("front");
    expect(state.previewTheme).toBe("system");
    expect(state.openSheet).toEqual({ kind: "none" });
    expect(state.phoneShowDetail).toBe(true);
    expect(state.activeTab).toBe("design");
  });
});
