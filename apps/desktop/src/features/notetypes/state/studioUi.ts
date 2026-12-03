export type StudioTab = "design" | "code";
export type StudioPhoneSegment = "card" | "design" | "fields" | "code";
export type StudioCardSide = "front" | "back";
export type StudioPreviewTheme = "system" | "light" | "dark";
export type StudioPreviewDevice = "desktop" | "phone";

export type StudioOpenSheet =
  | { kind: "none" }
  | { kind: "new"; mode: "create" | "replace" }
  | { kind: "replaceWarning" };

export interface StudioUiState {
  activeTab: StudioTab;
  phoneSegment: StudioPhoneSegment;
  phoneShowDetail: boolean;
  searchQuery: string;
  /** Manual list pin override (`null` uses responsive >= 1440 px default). */
  listPinned: boolean | null;
  cardSide: StudioCardSide;
  cardOrd: number;
  sampleIndex: number;
  previewTheme: StudioPreviewTheme;
  previewDevice: StudioPreviewDevice;
  openSheet: StudioOpenSheet;
}

export type StudioUiAction =
  | { type: "setActiveTab"; tab: StudioTab }
  | { type: "setPhoneSegment"; segment: StudioPhoneSegment }
  | { type: "setPhoneShowDetail"; show: boolean }
  | { type: "setSearchQuery"; query: string }
  | { type: "toggleListPinned"; defaultCollapsed: boolean }
  | { type: "setListPinned"; pinned: boolean | null }
  | { type: "setCardSide"; side: StudioCardSide }
  | { type: "flipCard" }
  | { type: "setCardOrd"; ord: number }
  | { type: "setSampleIndex"; index: number }
  | { type: "stepSampleIndex"; delta: -1 | 1; total: number }
  | { type: "togglePreviewTheme"; appNight: boolean }
  | { type: "setPreviewTheme"; theme: StudioPreviewTheme }
  | { type: "setPreviewDevice"; device: StudioPreviewDevice }
  | { type: "openSheet"; sheet: StudioOpenSheet }
  | { type: "closeSheet" }
  | {
      type: "resetForNotetype";
      activeTab?: StudioTab;
      phoneSegment?: StudioPhoneSegment;
      showDetailOnPhone?: boolean;
    };

export function createInitialStudioUiState(): StudioUiState {
  return {
    activeTab: "design",
    phoneSegment: "card",
    phoneShowDetail: false,
    searchQuery: "",
    listPinned: null,
    cardSide: "front",
    cardOrd: 0,
    sampleIndex: 0,
    previewTheme: "system",
    previewDevice: "desktop",
    openSheet: { kind: "none" },
  };
}

export function resolvePreviewNight(theme: StudioPreviewTheme, appNight: boolean): boolean {
  if (theme === "system") return appNight;
  return theme === "dark";
}

/**
 * Pure Card Studio view-state reducer (`NTR2-UISTATE`). Keeps only UI chrome
 * and preview controls beside `notetypeDraft` (which owns all note-type data).
 */
export function studioUiReducer(state: StudioUiState, action: StudioUiAction): StudioUiState {
  switch (action.type) {
    case "setActiveTab":
      return { ...state, activeTab: action.tab };

    case "setPhoneSegment":
      return { ...state, phoneSegment: action.segment };

    case "setPhoneShowDetail":
      return { ...state, phoneShowDetail: action.show };

    case "setSearchQuery":
      return { ...state, searchQuery: action.query };

    case "toggleListPinned": {
      const currentlyCollapsed =
        state.listPinned === null ? action.defaultCollapsed : !state.listPinned;
      return { ...state, listPinned: currentlyCollapsed };
    }

    case "setListPinned":
      return { ...state, listPinned: action.pinned };

    case "setCardSide":
      return { ...state, cardSide: action.side };

    case "flipCard":
      return { ...state, cardSide: state.cardSide === "front" ? "back" : "front" };

    case "setCardOrd":
      return { ...state, cardOrd: Math.max(0, action.ord), cardSide: "front" };

    case "setSampleIndex":
      return { ...state, sampleIndex: Math.max(0, action.index) };

    case "stepSampleIndex": {
      if (action.total <= 0) {
        return { ...state, sampleIndex: 0 };
      }
      const next =
        (((state.sampleIndex + action.delta) % action.total) + action.total) % action.total;
      return { ...state, sampleIndex: next };
    }

    case "togglePreviewTheme": {
      const currentlyNight = resolvePreviewNight(state.previewTheme, action.appNight);
      return { ...state, previewTheme: currentlyNight ? "light" : "dark" };
    }

    case "setPreviewTheme":
      return { ...state, previewTheme: action.theme };

    case "setPreviewDevice":
      return { ...state, previewDevice: action.device };

    case "openSheet":
      return { ...state, openSheet: action.sheet };

    case "closeSheet":
      return { ...state, openSheet: { kind: "none" } };

    case "resetForNotetype":
      return {
        ...state,
        activeTab: action.activeTab ?? state.activeTab,
        phoneSegment: action.phoneSegment ?? "card",
        phoneShowDetail: action.showDetailOnPhone ?? state.phoneShowDetail,
        cardOrd: 0,
        sampleIndex: 0,
        cardSide: "front",
        previewTheme: "system",
        openSheet: { kind: "none" },
      };
  }
}
