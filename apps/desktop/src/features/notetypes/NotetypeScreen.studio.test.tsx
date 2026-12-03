import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { clearMocks } from "@tauri-apps/api/mocks";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  NotetypeDetail,
  NotetypePreset,
  NotetypeSummary,
  TemplateLintHint,
} from "@bibalak/ipc-types";
import { MOCK_LAYOUT_CATALOG } from "@/dev/mocks/notetypes";
import { en } from "@/locales/en";
import { setLocale, useLocale } from "@/lib/i18n";
import { ipc } from "@/lib/ipc";
import { themeVariables } from "@/lib/cardFrame";
import { computeCompiledDigest } from "./simplePresetHelpers";
import { STUDIO_SECTION_TITLE_CLASS } from "./studio/StudioSectionTitle";
import { StudioListPane } from "./studio/StudioListPane";
import { NotetypeScreen } from "./NotetypeScreen";

vi.mock("@/lib/motion", async (orig) => ({
  ...(await orig<typeof import("@/lib/motion")>()),
  useReducedMotion: () => true,
}));

vi.mock("@/components/CardFace", () => ({
  CardFace: ({
    html,
    css,
    className,
    style,
    night,
  }: {
    html?: string;
    css?: string;
    className?: string;
    style?: React.CSSProperties;
    night?: boolean;
  }) => (
    <div
      className={`${night ? "dark" : "light"} ${className ?? ""}`}
      style={style}
      data-card-css={css ?? ""}
      data-card-html={html ?? ""}
    >
      <iframe title="Card preview" sandbox="allow-scripts" />
    </div>
  ),
}));

beforeAll(() => {
  document.elementFromPoint = () => null;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    writable: true,
    configurable: true,
    value: width,
  });
  window.dispatchEvent(new Event("resize"));
}

function makeSimplePreset(overrides?: Partial<NotetypePreset>): NotetypePreset {
  return {
    version: 1,
    mode: "simple",
    layout: "basic-reversed",
    slots: { front: "Front", back: "Back" },
    options: {
      includeReverse: false,
      useFurigana: false,
      showTranscriptOnFront: false,
      ttsFallback: false,
      ttsLang: null,
      ...overrides?.options,
    },
    style: {
      preset: "paper-editorial",
      font: "default",
      size: "md",
      align: "auto",
      accent: "theme",
      surface: "theme",
      divider: "hairline",
      ...overrides?.style,
    },
    compiledDigest: "digest-1",
    ...overrides,
  };
}

const SUMMARIES: NotetypeSummary[] = [
  {
    id: 1,
    name: "Basic",
    kind: 0n,
    field_names: ["Front", "Back"],
    note_count: 15,
    deck_count: 3,
    origin: "builtin",
  },
  {
    id: 2,
    name: "My Study",
    kind: 0n,
    field_names: ["Word", "Meaning"],
    note_count: 4,
    deck_count: 1,
    origin: "user",
  },
  {
    id: 3,
    name: "Sub2SRS",
    kind: 0n,
    field_names: ["Expr", "Audio"],
    note_count: 140,
    deck_count: 2,
    origin: "imported",
  },
];

const DETAILS: Record<number, NotetypeDetail> = {
  1: {
    id: 1,
    name: "Basic",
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
    templates: [
      { ord: 0n, name: "Card 1", qfmt: "{{Front}}", afmt: "{{FrontSide}}<hr id=answer>{{Back}}" },
      { ord: 1n, name: "Card 2", qfmt: "{{Back}}", afmt: "{{FrontSide}}<hr id=answer>{{Front}}" },
    ],
    css: ".card { font-size: 20px; }",
    preset: makeSimplePreset(),
  },
  2: {
    id: 2,
    name: "My Study",
    kind: 0n,
    sort_field: 0n,
    fields: [
      { ord: 0n, name: "Word", options: { direction: "auto", font: "", size: 0, description: "" } },
      {
        ord: 1n,
        name: "Meaning",
        options: { direction: "auto", font: "", size: 0, description: "" },
      },
    ],
    templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Word}}", afmt: "{{Meaning}}" }],
    css: ".card { color: teal; }",
    preset: null,
  },
  3: {
    id: 3,
    name: "Sub2SRS",
    kind: 0n,
    sort_field: 0n,
    fields: [
      { ord: 0n, name: "Expr", options: { direction: "auto", font: "", size: 0, description: "" } },
      {
        ord: 1n,
        name: "Audio",
        options: { direction: "auto", font: "", size: 0, description: "" },
      },
    ],
    templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Expr}}", afmt: "{{Audio}}" }],
    css: ".card { color: maroon; }",
    preset: null,
  },
};

vi.mock("@/lib/ipc", () => ({
  isTauri: () => true,
  ipc: {
    listNotetypes: vi.fn(),
    listNotetypeLayouts: vi.fn(),
    getNotetype: vi.fn(),
    renameNotetype: vi.fn().mockResolvedValue(undefined),
    createNotetype: vi.fn(),
    addStockNotetype: vi.fn(),
    deleteNotetype: vi.fn().mockResolvedValue(undefined),
    duplicateNotetype: vi.fn(),
    setSortField: vi.fn().mockResolvedValue(undefined),
    saveFieldOptions: vi.fn().mockResolvedValue(undefined),
    saveNotetypeCss: vi.fn().mockResolvedValue(undefined),
    addField: vi.fn().mockResolvedValue(undefined),
    removeField: vi.fn().mockResolvedValue(undefined),
    renameField: vi.fn().mockResolvedValue(undefined),
    reorderFields: vi.fn().mockResolvedValue(undefined),
    checkFieldRemove: vi.fn().mockResolvedValue({ notes_with_content: 0, using_templates: [] }),
    addTemplate: vi.fn().mockResolvedValue(undefined),
    checkTemplateRemove: vi.fn().mockResolvedValue(0),
    removeTemplate: vi.fn().mockResolvedValue(undefined),
    saveTemplate: vi.fn().mockResolvedValue(undefined),
    previewTemplate: vi
      .fn()
      .mockResolvedValue({ question: "<div>Front Q</div>", answer: "<div>Back A</div>" }),
    previewNotetypePreset: vi.fn().mockResolvedValue({
      question: "<div>Preset Q</div>",
      answer: "<div>Preset A</div>",
      css: ".card {}",
    }),
    saveNotetypePreset: vi.fn(),
    lintNotetype: vi.fn().mockResolvedValue([] as TemplateLintHint[]),
    searchNoteRows: vi.fn().mockResolvedValue([]),
    getNote: vi.fn().mockResolvedValue(null),
  },
}));

function setupMocks() {
  (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue(SUMMARIES);
  (ipc.listNotetypeLayouts as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_LAYOUT_CATALOG);
  (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(
    async (id: number) => DETAILS[id] ?? null,
  );
  (ipc.duplicateNotetype as ReturnType<typeof vi.fn>).mockResolvedValue({
    ...DETAILS[1],
    id: 9,
    name: "Basic copy",
  });
  (ipc.searchNoteRows as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (ipc.getNote as ReturnType<typeof vi.fn>).mockResolvedValue(null);
  (ipc.addField as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (ipc.lintNotetype as ReturnType<typeof vi.fn>).mockResolvedValue([]);
}

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NotetypeScreen />
    </QueryClientProvider>,
  );
}

describe("NTR2-SHELL: Card Studio shell on real data", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("renders grouped list at >= 1440 px, hides prototype badge, shows meta line and Design|Code tabs, and switches via popover below 1440 px", async () => {
    setupMocks();
    setViewportWidth(1440);
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    expect(within(list).getByText("Built-in")).toBeInTheDocument();
    expect(within(list).getByText("Mine")).toBeInTheDocument();
    expect(within(list).getByText("Imported")).toBeInTheDocument();
    expect(within(list).getByText("15 notes")).toBeInTheDocument();
    expect(within(list).getByText("140 notes")).toBeInTheDocument();

    // Header shows meta line with deck_count and no prototype sample badge
    const header = screen.getByTestId("studio-header");
    expect(within(header).getByRole("heading", { level: 1 })).toHaveTextContent("Basic");
    expect(within(header).getByText(/15 notes/)).toBeInTheDocument();
    expect(within(header).getByText(/2 cards per note/)).toBeInTheDocument();
    expect(within(header).getByText(/used in 3 decks/)).toBeInTheDocument();
    expect(within(header).queryByText(/Prototype/i)).toBeNull();

    // Both Design and Code tabs always exist
    expect(within(header).getByRole("tab", { name: "Design" })).toBeInTheDocument();
    expect(within(header).getByRole("tab", { name: "Code" })).toBeInTheDocument();

    // Search filters list cleanly
    const searchBox = within(list).getByRole("searchbox");
    fireEvent.change(searchBox, { target: { value: "Sub2SRS" } });
    expect(within(list).getByText("Sub2SRS")).toBeInTheDocument();
    expect(within(list).queryByText("My Study")).toBeNull();
    fireEvent.change(searchBox, { target: { value: "" } });

    // Resizing to 1280 collapses rail into header switcher popover
    setViewportWidth(1280);
    await waitFor(() => {
      expect(screen.queryByTestId("studio-notetype-list")).toBeNull();
      expect(screen.getByTestId("studio-switcher-trigger")).toBeInTheDocument();
    });

    // Pinning expands list again at 1280 px
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Expand list" }));
    expect(screen.getByTestId("studio-notetype-list")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Collapse list" }));
    expect(screen.queryByTestId("studio-notetype-list")).toBeNull();

    // Opening header switcher selects another note type and syncs URL search param
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    const popover = await screen.findByTestId("studio-switcher-popover");
    await user.click(within(popover).getByRole("button", { name: /Sub2SRS/i }));

    await waitFor(() => {
      expect(
        within(screen.getByTestId("studio-header")).getByRole("heading", { level: 1 }),
      ).toHaveTextContent("Sub2SRS");
    });
    expect(window.location.search).toContain("id=3");
  });

  it("restores selected note type from URL ?id= search param and renders Arabic plurals cleanly", async () => {
    setupMocks();
    setViewportWidth(1280);
    setLocale("ar");
    window.history.replaceState(null, "", "/notetypes?id=3");
    renderScreen();

    const header = await screen.findByTestId("studio-header");
    await waitFor(() => {
      expect(within(header).getByRole("heading", { level: 1 })).toHaveTextContent("Sub2SRS");
    });
    expect(within(header).getByText(/140 ملاحظة/)).toBeInTheDocument();
    expect(within(header).getByText(/بطاقة واحدة لكل ملاحظة/)).toBeInTheDocument();
    expect(within(header).getByText(/مستخدم في مجموعتين/)).toBeInTheDocument();
  });

  it("checks the router validates /notetypes ?id search param", () => {
    const routerSrc = readFileSync(resolve(process.cwd(), "src/app/router.tsx"), "utf8");
    expect(routerSrc).toMatch(
      /notetypesRoute\s*=\s*createRoute\(\{[\s\S]*?path:\s*"\/notetypes"[\s\S]*?validateSearch/,
    );
  });
});

describe("NTR2-STAGE: StudioCardStage real previews and note-row paging", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("drives Design stage via previewNotetypePreset, Code stage via previewTemplate, pages searchNoteRows by offset, and handles 0-note empty state", async () => {
    setupMocks();
    setViewportWidth(1280);
    (ipc.searchNoteRows as ReturnType<typeof vi.fn>).mockImplementation(
      async (_q: string, offset: number) => [
        {
          note_id: 1000 + offset,
          card_ids: [2000 + offset],
          sort_field: `Word ${offset + 1}`,
          notetype: "Sub2SRS",
          deck: "Default",
          card_count: 1,
          tags: [],
          mod_ms: 0,
          has_suspended: false,
          has_unsuspended: true,
          has_buried: false,
          has_unburied: true,
        },
      ],
    );
    (ipc.getNote as ReturnType<typeof vi.fn>).mockImplementation(async (noteId: number) => ({
      note_id: noteId,
      notetype_name: "Basic",
      tags: [],
      fields: [
        {
          name: "Front",
          value: `RealFront ${noteId}`,
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          name: "Back",
          value: `RealBack ${noteId}`,
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
    }));

    const user = userEvent.setup();
    renderScreen();

    const stage = await screen.findByTestId("studio-card-stage");
    // Renders Front/Back inside sandboxed CardFace iframes via previewNotetypePreset
    await waitFor(() => {
      expect(
        stage.querySelectorAll('iframe[sandbox="allow-scripts"]').length,
      ).toBeGreaterThanOrEqual(1);
      expect(ipc.previewNotetypePreset).toHaveBeenCalledWith(1, expect.any(Object), 0, 1000);
    });

    // Card 1 / Card 2, Front / Back, Flip, Light/Dark, Desktop/Phone width toggles work
    await user.click(within(stage).getByRole("button", { name: "Card 2" }));
    await waitFor(() => {
      expect(ipc.previewNotetypePreset).toHaveBeenCalledWith(1, expect.any(Object), 1, 1000);
    });
    await user.click(within(stage).getByRole("button", { name: "Back" }));
    expect(within(stage).getByRole("button", { name: "Back" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(stage).getByRole("button", { name: "Flip" }));
    expect(within(stage).getByRole("button", { name: "Front" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(within(stage).getByTestId("studio-stage-theme-toggle"));
    expect(within(stage).getByTestId("studio-stage-frame").className).toContain("dark");
    await user.click(within(stage).getByRole("button", { name: "Phone preview" }));
    expect(within(stage).getByTestId("studio-stage-frame").className).toContain("max-w-[375px]");

    // Switch to imported Sub2SRS (140 notes, custom code) -> paging backwards hits offset 120!
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    const popover = await screen.findByTestId("studio-switcher-popover");
    await user.click(within(popover).getByRole("button", { name: /Sub2SRS/i }));

    await waitFor(() => {
      expect(
        within(screen.getByTestId("studio-card-stage")).getByText("Note 1 of 140"),
      ).toBeInTheDocument();
      expect(ipc.previewTemplate).toHaveBeenCalled();
    });

    await user.click(
      within(screen.getByTestId("studio-card-stage")).getByRole("button", {
        name: "Previous sample note",
      }),
    );
    await waitFor(() => {
      expect(
        within(screen.getByTestId("studio-card-stage")).getByText("Note 140 of 140"),
      ).toBeInTheDocument();
      expect(ipc.searchNoteRows).toHaveBeenCalledWith(
        'note:"Sub2SRS"',
        120,
        "sort_field",
        true,
        20,
      );
    });

    // Empty state for note type with 0 notes shows Sample notice
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 1,
        name: "EmptyBasic",
        kind: 0n,
        field_names: ["Front", "Back"],
        note_count: 0,
        deck_count: 0,
        origin: "builtin",
      },
    ]);
    cleanup();
    renderScreen();
    const emptyStage = await screen.findByTestId("studio-card-stage");
    expect(within(emptyStage).getByText("Sample")).toBeInTheDocument();

    // NTR3-REV-3: even when note_count > 0, if no real sample note is loaded (falling back to placeholder fields),
    // the stage must show "Sample" instead of "Note 1 of N".
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setupMocks();
    (ipc.searchNoteRows as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (ipc.getNote as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    renderScreen();
    const fallbackStage = await screen.findByTestId("studio-card-stage");
    await waitFor(() => {
      expect(within(fallbackStage).getByText("Sample")).toBeInTheDocument();
      expect(within(fallbackStage).queryByText(/Note \d+ of \d+/i)).toBeNull();
    });
  });
});

describe("NTR2-SAVE: Sticky StudioSaveBar, ordered saves, and Save/Discard/Cancel prompt", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("keeps rename in draft without blur IPC, runs rename then preset save in order via StudioSaveBar, and supports Discard", async () => {
    setupMocks();
    setViewportWidth(1440);
    (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, preset: NotetypePreset) => ({
        ...DETAILS[id]!,
        name: "Renamed Basic",
        preset,
      }),
    );

    const user = userEvent.setup();
    renderScreen();

    await screen.findByTestId("studio-header");
    expect(screen.queryByTestId("studio-save-bar")).toBeNull();

    // Rename does NOT save immediately on Done/blur; it shows StudioSaveBar
    await user.click(screen.getByTestId("studio-inline-rename-trigger"));
    const renameInput = screen.getByTestId("studio-inline-rename-input");
    fireEvent.change(renameInput, { target: { value: "Renamed Basic" } });
    fireEvent.keyDown(renameInput, { key: "Enter" });
    expect(ipc.renameNotetype).not.toHaveBeenCalled();

    const saveBar = await screen.findByTestId("studio-save-bar");
    // Also change Style size to make both name + preset dirty
    await user.click(screen.getByRole("button", { name: "XL" }));

    await user.click(within(saveBar).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(ipc.renameNotetype).toHaveBeenCalledWith(1, "Renamed Basic");
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          style: expect.objectContaining({ size: "xl" }),
        }),
        false,
      );
    });

    // Order check: rename runs strictly before preset save
    const renameOrder = (ipc.renameNotetype as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0]!;
    const presetOrder = (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0]!;
    expect(renameOrder).toBeLessThan(presetOrder);

    await waitFor(() => {
      expect(screen.queryByTestId("studio-save-bar")).toBeNull();
    });

    // Make dirty again -> Discard restores saved name & hides bar
    await user.click(screen.getByTestId("studio-inline-rename-trigger"));
    const input2 = screen.getByTestId("studio-inline-rename-input");
    fireEvent.change(input2, { target: { value: "Scratch" } });
    fireEvent.keyDown(input2, { key: "Enter" });
    const saveBar2 = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar2).getByRole("button", { name: "Discard" }));
    await waitFor(() => {
      expect(screen.queryByTestId("studio-save-bar")).toBeNull();
    });
    expect(
      within(screen.getByTestId("studio-header")).getByRole("heading", { level: 1 }),
    ).toHaveTextContent("Renamed Basic");
  });

  it("prompts Save / Discard / Cancel when switching note type with unsaved changes", async () => {
    setupMocks();
    setViewportWidth(1440);
    const user = userEvent.setup();
    renderScreen();

    await screen.findByTestId("studio-header");
    await user.click(screen.getByTestId("studio-inline-rename-trigger"));
    const input = screen.getByTestId("studio-inline-rename-input");
    fireEvent.change(input, { target: { value: "Dirty Name" } });
    fireEvent.keyDown(input, { key: "Enter" });

    // Switching note types triggers 3-option Save / Discard / Cancel dialog
    await user.click(
      within(screen.getByTestId("studio-notetype-list")).getByRole("button", { name: /Sub2SRS/i }),
    );
    const dialog = await screen.findByTestId("unsaved-changes-dialog");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Discard" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    // Cancel keeps current note type and dirty draft
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("unsaved-changes-dialog")).toBeNull());
    expect(
      within(screen.getByTestId("studio-header")).getByRole("heading", { level: 1 }),
    ).toHaveTextContent("Dirty Name");

    // Switching again and choosing Save saves rename then switches to Sub2SRS
    await user.click(
      within(screen.getByTestId("studio-notetype-list")).getByRole("button", { name: /Sub2SRS/i }),
    );
    const dialog2 = await screen.findByTestId("unsaved-changes-dialog");
    await user.click(within(dialog2).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(ipc.renameNotetype).toHaveBeenCalledWith(1, "Dirty Name");
      expect(
        within(screen.getByTestId("studio-header")).getByRole("heading", { level: 1 }),
      ).toHaveTextContent("Sub2SRS");
    });
  });

  it("blocks leaving the /notetypes route while dirty and offers Save / Discard / Cancel", async () => {
    setupMocks();
    setViewportWidth(1440);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/",
      component: () => <div>Home Screen</div>,
    });
    const notetypesRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/notetypes",
      component: () => <NotetypeScreen />,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, notetypesRoute]),
      history: createMemoryHistory({ initialEntries: ["/notetypes"] }),
    });

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={qc}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await screen.findByTestId("studio-header");
    await user.click(screen.getByTestId("studio-inline-rename-trigger"));
    const input = screen.getByTestId("studio-inline-rename-input");
    fireEvent.change(input, { target: { value: "Unsaved Route Name" } });
    fireEvent.keyDown(input, { key: "Enter" });

    void router.navigate({ to: "/" });
    const dialog = await screen.findByTestId("unsaved-changes-dialog");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Discard" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    // Choosing Discard navigates to Home Screen cleanly
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(await screen.findByText("Home Screen")).toBeInTheDocument();
  });
});

describe("NTR2-INSPECTOR: Temporary Design, Fields, and Code Inspector panes inside Studio", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("embeds StudioDesignTab + FieldsTab with no duplicate preview/Save, opens Code read-only until Edit code, and keeps Problems + Reset to Simple", async () => {
    setupMocks();
    setViewportWidth(1280);
    (ipc.lintNotetype as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        templateOrd: 0,
        severity: "warning",
        code: "unknown-field",
        fieldName: "Hint",
        message: "Unknown field {{Hint}}",
      },
    ]);
    (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, preset: NotetypePreset) => ({
        ...DETAILS[id]!,
        preset,
      }),
    );

    const user = userEvent.setup();
    renderScreen();

    const inspector = await screen.findByTestId("studio-inspector");
    expect(screen.queryByTestId("simple-preview-pane")).toBeNull();
    expect(screen.queryByTestId("advanced-preview-pane")).toBeNull();
    // Duplicate Save changes button is removed in favor of sticky StudioSaveBar
    expect(within(inspector).queryByRole("button", { name: /save changes/i })).toBeNull();

    // StudioDesignTab renders collapsible Layout + Slot mapping + Style inside Inspector
    const designInspector = within(inspector).getByTestId("studio-design-inspector");
    expect(within(designInspector).getByTestId("studio-style-section")).toBeInTheDocument();

    // FieldsTab stays rendered right under Design controls inside Inspector
    expect(within(inspector).getByTestId("studio-fields-section")).toBeInTheDocument();

    // Clicking Code tab on a Simple note type opens Code read-only first, then Edit code confirms Switch to custom code
    const header = screen.getByTestId("studio-header");
    await user.click(within(header).getByRole("tab", { name: "Code" }));
    const codeWorkspace = await screen.findByTestId("studio-code-workspace");
    expect(
      await within(codeWorkspace).findByTestId("studio-code-readonly-banner"),
    ).toBeInTheDocument();
    await user.click(within(codeWorkspace).getByRole("button", { name: "Edit code" }));
    const confirmBtn = await screen.findByRole("button", { name: "Switch to custom code" });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(within(codeWorkspace).getByTestId("studio-code-editor")).toHaveAttribute(
        "data-readonly",
        "false",
      );
    });
    expect(
      within(codeWorkspace).getByRole("button", { name: /Reset to Simple/i }),
    ).toBeInTheDocument();
    expect(
      await within(codeWorkspace).findByText(/Unknown field \{\{Hint\}\}/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("studio-card-stage")).toBeInTheDocument();
  });

  it("shows custom-code notice + Open Code tab in Design tab for imported/advanced note types and opens Code directly", async () => {
    setupMocks();
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    await screen.findByTestId("studio-header");
    // Switch to Sub2SRS (preset: null -> Code / custom)
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    const popover = await screen.findByTestId("studio-switcher-popover");
    await user.click(within(popover).getByRole("button", { name: /Sub2SRS/i }));

    const notice = await screen.findByTestId("studio-design-code-notice");
    expect(within(notice).getByRole("button", { name: "Open Code tab" })).toBeInTheDocument();
    await user.click(within(notice).getByRole("button", { name: "Open Code tab" }));

    expect(await screen.findByTestId("studio-code-template-bar")).toBeInTheDocument();
    expect(screen.queryByTestId("advanced-preview-pane")).toBeNull();
  });
});

describe("NTR2-PHONE: Phone master-detail, Card-first 4-tab bar, sticky save bar, and 768 px tablet", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("at 375 px shows master list -> Card-first detail with 44px targets, sticky Save bar, and resets to Card when switching note type", async () => {
    setupMocks();
    setViewportWidth(375);
    const user = userEvent.setup();
    renderScreen();

    // Master list shown first on phone; detail header hidden
    const list = await screen.findByTestId("studio-notetype-list");
    expect(screen.queryByTestId("studio-header")).toBeNull();

    await user.click(within(list).getByRole("button", { name: /Basic/i }));

    // Detail opens with Card first in 4-segment bar and >= 44px back/tab targets
    const header = await screen.findByTestId("studio-header");
    const backBtn = within(header).getByRole("button", { name: "All note types" });
    expect(backBtn.className).toContain("min-h-11");
    expect(backBtn.className).toContain("min-w-11");

    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((el) => el.textContent?.trim())).toEqual(["Card", "Design", "Fields", "Code"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]!.className).toContain("min-h-11");
    expect(screen.getByTestId("studio-card-stage")).toBeInTheDocument();

    // Switch to Design, edit style -> sticky StudioSaveBar appears with >= 44px buttons, then Discard
    await user.click(tabs[1]!);
    await user.click(screen.getByRole("button", { name: "XL" }));
    const saveBar = await screen.findByTestId("studio-save-bar");
    expect(within(saveBar).getByRole("button", { name: "Save" }).className).toContain("min-h-11");
    await user.click(within(saveBar).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByTestId("studio-save-bar")).toBeNull());

    // Switch to Fields, then back to list and open Sub2SRS -> segment resets back to Card
    await user.click(tabs[2]!);
    expect(screen.getByTestId("studio-fields-section")).toBeInTheDocument();

    await user.click(backBtn);
    const list2 = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list2).getByRole("button", { name: /Sub2SRS/i }));
    await waitFor(() => {
      const nextTabs = screen.getAllByRole("tab");
      expect(nextTabs[0]).toHaveAttribute("aria-selected", "true");
    });
  });

  it("at 768 px tablet hides rail, opens header switcher popover, and stacks stage with Inspector", async () => {
    setupMocks();
    setViewportWidth(768);
    const user = userEvent.setup();
    renderScreen();

    await screen.findByTestId("studio-header");
    expect(screen.queryByTestId("studio-notetype-list")).toBeNull();
    expect(screen.getByTestId("studio-card-stage")).toBeInTheDocument();
    expect(screen.getByTestId("studio-inspector")).toBeInTheDocument();

    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    const popover = await screen.findByTestId("studio-switcher-popover");
    await user.click(within(popover).getByRole("button", { name: /My Study/i }));

    await waitFor(() => {
      expect(
        within(screen.getByTestId("studio-header")).getByRole("heading", { level: 1 }),
      ).toHaveTextContent("My Study");
    });
  });
});

describe("NTR3-CLEAN: Real screen isolation guard (Rule 7)", () => {
  it("keeps NotetypeScreen, StudioDesignTab, ChangeLayoutSheet, and all transitive local imports free of src/dev, studioRender, and studioReducer", () => {
    const srcRoot = resolve(__dirname, "../..");
    const visited = new Set<string>();
    const violations: string[] = [];

    function resolveLocalImport(fromFile: string, spec: string): string | null {
      const base = spec.startsWith("@/")
        ? resolve(srcRoot, spec.slice(2))
        : spec.startsWith(".")
          ? resolve(dirname(fromFile), spec)
          : null;
      if (!base) return null;
      for (const candidate of [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        resolve(base, "index.ts"),
        resolve(base, "index.tsx"),
      ]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
      }
      return null;
    }

    function walk(filePath: string) {
      if (visited.has(filePath)) return;
      visited.add(filePath);
      const source = readFileSync(filePath, "utf8");
      const importMatches = source.matchAll(/(?:from\s+|import\()\s*["']([^"']+)["']/g);
      for (const match of importMatches) {
        const spec = match[1]!;
        if (
          spec.includes("/dev/") ||
          spec.startsWith("@/dev") ||
          spec.endsWith("studioRender") ||
          spec.endsWith("studioRender.ts") ||
          spec.endsWith("studioReducer") ||
          spec.endsWith("studioReducer.ts")
        ) {
          violations.push(`${filePath} -> ${spec}`);
          continue;
        }
        const resolved = resolveLocalImport(filePath, spec);
        if (resolved) walk(resolved);
      }
    }

    const entryPoints = [
      resolve(__dirname, "NotetypeScreen.tsx"),
      resolve(__dirname, "studio/StudioDesignTab.tsx"),
      resolve(__dirname, "studio/ChangeLayoutSheet.tsx"),
      resolve(__dirname, "studio/StudioFieldsSection.tsx"),
      resolve(__dirname, "studio/FieldDetailSheet.tsx"),
      resolve(__dirname, "studio/StudioCodeTab.tsx"),
      resolve(__dirname, "studio/LazyAnkiCodeEditor.tsx"),
      resolve(__dirname, "studio/AnkiCodeEditor.tsx"),
      resolve(__dirname, "studio/SyntaxHelpPanel.tsx"),
      resolve(__dirname, "studio/LazyStudioNewNotetypeDialog.tsx"),
      resolve(__dirname, "studio/StudioNewNotetypeDialog.tsx"),
      resolve(__dirname, "state/newNotetypePlan.ts"),
    ];
    for (const entry of entryPoints) walk(entry);
    expect(visited.has(resolve(__dirname, "studio/StudioDesignTab.tsx"))).toBe(true);
    expect(visited.has(resolve(__dirname, "studio/ChangeLayoutSheet.tsx"))).toBe(true);
    expect(visited.has(resolve(__dirname, "studio/StudioFieldsSection.tsx"))).toBe(true);
    expect(visited.has(resolve(__dirname, "studio/FieldDetailSheet.tsx"))).toBe(true);
    expect(visited.has(resolve(__dirname, "studio/StudioCodeTab.tsx"))).toBe(true);
    expect(visited.has(resolve(__dirname, "studio/LazyAnkiCodeEditor.tsx"))).toBe(true);
    expect(visited.has(resolve(__dirname, "studio/AnkiCodeEditor.tsx"))).toBe(true);
    expect(visited.has(resolve(__dirname, "studio/SyntaxHelpPanel.tsx"))).toBe(true);
    expect(visited.size).toBeGreaterThan(5);
    expect(violations).toEqual([]);
  });
});

describe("NTR7-CLEAN: NTR0 prototype removal and StudioSectionTitle guard", () => {
  it("removes all NTR0 prototype files, /notetypes-studio route, prototypeBadge, and StudioNewNotetypePayload across src/", () => {
    const srcRoot = resolve(__dirname, "../..");
    const removedFiles = [
      resolve(__dirname, "studio/StudioPrototype.tsx"),
      resolve(__dirname, "studio/NewNotetypeDialog.tsx"),
      resolve(__dirname, "studio/studioRender.ts"),
      resolve(__dirname, "studio/studioReducer.ts"),
      resolve(__dirname, "studio/studioSyntax.tsx"),
      resolve(__dirname, "studio/NotetypeStudio.test.tsx"),
      resolve(srcRoot, "dev/mocks/notetypeStudio.ts"),
    ];
    for (const file of removedFiles) {
      expect(existsSync(file), `Prototype file still exists: ${file}`).toBe(false);
    }

    const studioTypesSrc = readFileSync(resolve(__dirname, "studio/studioTypes.ts"), "utf8");
    expect(studioTypesSrc).not.toContain("StudioNewNotetypePayload");

    const forbiddenPattern =
      /notetypes-studio|StudioPrototype|studioRender|studioReducer|notetypeStudio|studioSyntax|showPrototypeBadge/;
    const hits: string[] = [];
    const scanDir = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = resolve(dir, entry);
        if (statSync(full).isDirectory()) {
          scanDir(full);
        } else if (
          (full.endsWith(".ts") || full.endsWith(".tsx")) &&
          !full.endsWith(".test.ts") &&
          !full.endsWith(".test.tsx")
        ) {
          const text = readFileSync(full, "utf8");
          if (forbiddenPattern.test(text)) {
            hits.push(full);
          }
        }
      }
    };
    scanDir(srcRoot);
    expect(hits).toEqual([]);
  });

  it("renders real section titles via StudioSectionTitle and blocks ad-hoc h2-h6 headings in studio/*.tsx", async () => {
    setupMocks();
    const user = userEvent.setup();
    setViewportWidth(1440);
    renderScreen();

    for (const label of ["Note types", "Style", "Fields"]) {
      const el = await screen.findByText(label);
      expect(el.getAttribute("data-studio-heading")).toBe("1");
      expect(el.className).toContain(STUDIO_SECTION_TITLE_CLASS);
      expect(el.className).not.toContain("text-xs");
    }

    await user.click(screen.getByRole("tab", { name: /^Code$/i }));
    const codeTab = await screen.findByTestId("studio-code-workspace");
    for (const label of ["Problems (0)", "Syntax help"]) {
      const el = await within(codeTab).findByText(label);
      expect(el.getAttribute("data-studio-heading")).toBe("1");
      expect(el.className).toContain(STUDIO_SECTION_TITLE_CLASS);
      expect(el.className).not.toContain("text-xs");
    }

    const studioDir = resolve(__dirname, "studio");
    const tsxFiles = readdirSync(studioDir).filter((f) => f.endsWith(".tsx"));
    for (const file of tsxFiles) {
      const src = readFileSync(resolve(studioDir, file), "utf8");
      const headingMatches = src.match(/<h[2-6][^>]*className="[^"]*"/g) ?? [];
      for (const m of headingMatches) {
        if (m.includes('data-testid="studio-group-heading"')) continue;
        throw new Error(`Ad-hoc heading outside StudioSectionTitle in ${file}: ${m}`);
      }
    }
  });
});

describe("NTR2-REV-1: Hero .keepsake-card frame and 1280px pinned-list budget", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("matches Study screen .keepsake-card padding (p-4 sm:p-8) and keeps Inspector at 18rem when 1280px list is pinned", async () => {
    setupMocks();
    setViewportWidth(1280);
    renderScreen();

    const stage = await screen.findByTestId("studio-card-stage");
    const cards = stage.querySelectorAll(".keepsake-card");
    expect(cards.length).toBeGreaterThanOrEqual(1);
    cards.forEach((card) => {
      expect(card.className).toContain("p-4");
      expect(card.className).toContain("sm:p-8");
      expect(card.className).not.toContain("sm:p-10");
    });

    const inspector = screen.getByTestId("studio-inspector");
    expect(inspector.className).not.toContain("xl:w-[21rem]");
  });
});

describe("NTR2-REV-2: Dark and Light stage & CardFace token fidelity", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("reads theme variables from a scoped .dark element instead of light :root, and defines .light + opaque stage bg-background", async () => {
    // 1. Scoped themeVariables resolves variables from target element (preview dark inside light html)
    document.documentElement.style.setProperty("--card", "40 50% 99.5%");
    const scopedDark = document.createElement("div");
    scopedDark.className = "dark";
    scopedDark.style.setProperty("--card", "24 11% 11%");
    document.body.appendChild(scopedDark);
    try {
      const vars = themeVariables(".card { background: hsl(var(--card)); }", "", scopedDark);
      expect(vars).toContain("--card: 24 11% 11%");
    } finally {
      scopedDark.remove();
      document.documentElement.style.removeProperty("--card");
    }

    // 2. globals.css defines .light block so Light preview inside a Dark app resets card tokens
    const globalsCss = readFileSync(resolve(__dirname, "../../styles/globals.css"), "utf8");
    expect(globalsCss).toMatch(/\n\s*\.light\s*\{[\s\S]*--card:\s*40 50% 99\.5%;/);

    // 3. StudioCardStage uses explicit dark/light class & opaque stage background matching Study
    setupMocks();
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    const frame = await screen.findByTestId("studio-stage-frame");
    expect(frame.className).toContain("light");
    const stageCol = screen.getByTestId("studio-card-stage").parentElement!;
    expect(stageCol.className).toContain("bg-background");
    expect(stageCol.className).not.toContain("bg-background/60");

    await user.click(screen.getByTestId("studio-stage-theme-toggle"));
    expect(frame.className).toContain("dark");
  });
});

describe("NTR2-REV-3: Bounded Card Studio height prevents outer document scroll", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("locks NotetypeScreen root to h-full min-h-0 overflow-hidden and keeps flex-col parent around StudioShell", async () => {
    setupMocks();
    setViewportWidth(1024);
    const { container } = renderScreen();

    await screen.findByTestId("studio-header");
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("h-full");
    expect(root.className).toContain("min-h-0");
    expect(root.className).toContain("overflow-hidden");

    const shellContainer = screen.getByTestId("studio-header").closest(".bg-background")
      ?.parentElement as HTMLElement;
    expect(shellContainer.className).toContain("flex");
    expect(shellContainer.className).toContain("flex-col");
    expect(shellContainer.className).toContain("min-h-0");
  });
});

describe("NTR2-REV-4: Expanded 1440px list width fits all stock names without truncation", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("widens the pinned list pane at 1440px to 19rem (304px) while keeping Inspector compact enough for a >=480px stage", async () => {
    setupMocks();
    setViewportWidth(1440);
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    expect(list.className).toContain("min-[1440px]:w-[19rem]");

    const inspector = screen.getByTestId("studio-inspector");
    expect(inspector.className).toContain("min-[1440px]:w-[23rem]");
  });
});

describe("NTR2-REV-6: Phone 375px Card stage single-row toolbar & More menu", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("at 375px hides desktop/phone toggle, keeps toolbar single-row >=44px targets, and moves theme & card switcher to More menu", async () => {
    setupMocks();
    setViewportWidth(375);
    const user = userEvent.setup();
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list).getByRole("button", { name: /Basic/i }));

    const toolbar = await screen.findByTestId("studio-stage-toolbar");
    expect(toolbar.className).toContain("flex-nowrap");
    expect(within(toolbar).queryByRole("button", { name: "Desktop preview" })).toBeNull();
    expect(within(toolbar).queryByRole("button", { name: "Phone preview" })).toBeNull();
    expect(within(toolbar).queryByTestId("studio-stage-theme-toggle")).toBeNull();

    const buttons = within(toolbar).getAllByRole("button");
    expect(buttons.length).toBeGreaterThanOrEqual(4);
    buttons.forEach((btn) => {
      expect(btn.className).toContain("min-h-11");
    });

    const moreBtn = within(toolbar).getByRole("button", { name: "More" });
    expect(moreBtn.className).toContain("min-w-11");
    await user.click(moreBtn);

    const darkMenuItem = await screen.findByRole("menuitem", { name: /Dark preview/i });
    await user.click(darkMenuItem);
    expect(screen.getByTestId("studio-stage-frame").className).toContain("dark");

    await user.click(moreBtn);
    const card2Item = await screen.findByRole("menuitem", { name: "Card 2" });
    await user.click(card2Item);
    await waitFor(() =>
      expect(ipc.previewNotetypePreset).toHaveBeenCalledWith(1, expect.anything(), 1, null),
    );
  });

  it("NTR3-REV-2: keeps phone StudioHeader non-wrapping with single-line meta and compact vertical padding at 375px and 390px (EN and AR)", async () => {
    for (const [locale, width, height] of [
      ["en", 375, 812],
      ["ar", 390, 844],
    ] as const) {
      setLocale(locale);
      setViewportWidth(width);
      Object.defineProperty(window, "innerHeight", {
        value: height,
        writable: true,
        configurable: true,
      });
      setupMocks();
      const user = userEvent.setup();
      renderScreen();

      const list = await screen.findByTestId("studio-notetype-list");
      await user.click(within(list).getByRole("button", { name: /Basic/i }));

      const header = await screen.findByTestId("studio-header");
      expect(header.className).toContain("flex-nowrap");
      expect(header.className).toContain("py-1.5");
      const meta = header.querySelector("p");
      expect(meta?.className).toContain("truncate");
      expect(meta?.className).not.toContain("flex-wrap");

      const toolbar = await screen.findByTestId("studio-stage-toolbar");
      for (const btn of within(toolbar).getAllByRole("button")) {
        expect(btn.className).toContain("min-h-11");
      }
      cleanup();
      clearMocks();
      vi.clearAllMocks();
    }
  });
});

describe("NTR2-REV-7: Studio and Inspector labels use sentence case", () => {
  it("enforces sentence case across every notetypes.studio.* key and Studio section title in en.ts", () => {
    const SECTION_AND_INSPECTOR_KEYS = [
      "notetypes.title",
      "notetypes.preview",
      "notetypes.cards",
      "notetypes.layout.sectionTitle",
      "notetypes.slot.sectionTitle",
      "notetypes.style.sectionTitle",
      "notetypes.addField",
      "notetypes.lint.title",
      "notetypes.field.description",
      "notetypes.field.direction",
      "notetypes.field.font",
      "notetypes.field.kind",
      "notetypes.field.size",
    ] as const;

    const studioKeys = (Object.keys(en) as Array<keyof typeof en>).filter((k) =>
      k.startsWith("notetypes.studio."),
    );
    const allChecked = [...new Set([...studioKeys, ...SECTION_AND_INSPECTOR_KEYS])];

    // Explicit allow-list for uppercase acronyms & proper product/concept nouns only.
    const PROPER_OR_ACRONYM = new Set([
      "CSS",
      "HTML",
      "TTS",
      "IPA",
      "LTR",
      "RTL",
      "Studio",
      "Anki",
      "Design",
      "Code",
      "Add",
      "Browse",
      "Standard",
      "Cloze",
      "Image",
      "Occlusion",
      "Card",
      "Escape",
      "Tab",
    ]);

    const offenders: string[] = [];
    for (const key of allChecked) {
      const value = String(en[key]);
      // Strip interpolation tokens & quoted UI references, then check sentences separated by ". "
      const cleaned = value.replace(/\{\{[^}]+\}\}/g, "").replace(/"[^"]*"/g, "");
      const sentences = cleaned.split(/\.\s+/);
      for (const sentence of sentences) {
        const trimmed = sentence.replace(/^(\d+\.|[+·])\s*/, "").trim();
        const words = trimmed
          .split(/[\s/()·]+/)
          .map((w) => w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, ""))
          .filter(Boolean);
        for (let i = 1; i < words.length; i++) {
          const word = words[i]!;
          if (/^[A-Z]/.test(word) && !PROPER_OR_ACRONYM.has(word)) {
            offenders.push(`${String(key)}: "${value}" (word "${word}")`);
          }
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});

describe("NTR3-DESIGN: Real /notetypes Design tab uses presentational StudioDesignTab", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("renders collapsible Layout & Slot mapping, 4 live CardFace style minis over active sample note, S/M/L/XL, and slot conflict + create field", async () => {
    setupMocks();
    setViewportWidth(1440);
    (ipc.searchNoteRows as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        note_id: 101,
        card_ids: [1001],
        sort_field: "SampleFront",
        notetype: "Basic",
        deck: "Default",
        card_count: 1,
        tags: [],
        mod_ms: 0,
        has_suspended: false,
        has_unsuspended: true,
        has_buried: false,
        has_unburied: true,
      },
    ]);
    (ipc.addField as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, name: string) => {
        if (id === 1) {
          DETAILS[1] = {
            ...DETAILS[1]!,
            fields: [
              ...DETAILS[1]!.fields,
              {
                ord: BigInt(DETAILS[1]!.fields.length),
                name,
                options: { direction: "auto", font: "", size: 0, description: "" },
              },
            ],
          };
        }
      },
    );

    const user = userEvent.setup();
    renderScreen();

    const design = await screen.findByTestId("studio-design-inspector");
    // Layout & Slot mapping start collapsed with summaries; expand Layout to expose Change layout
    await user.click(within(design).getByRole("button", { name: /^Layout/i }));
    expect(within(design).getByRole("button", { name: "Change layout" })).toBeInTheDocument();

    // Expand Slot mapping -> check conflict guard & + Create field
    await user.click(within(design).getByRole("button", { name: /Slot mapping/i }));
    const backSelect = within(design).getByLabelText(/^Back/);
    await user.selectOptions(backSelect, "Front");
    expect(within(design).getByRole("status")).toHaveTextContent(/already mapped/i);
    expect(backSelect).toHaveValue("Back");

    await user.click(within(design).getByRole("button", { name: /\+ more slots/i }));
    const extraSelect = within(design).getByLabelText(/^Extra/);
    await user.selectOptions(extraSelect, "__create__");
    await waitFor(() => expect(ipc.addField).toHaveBeenCalledWith(1, "Extra"));

    // 4 real mini CardFace style cards fetched via previewNotetypePreset over sample note 101
    const styleSection = within(design).getByTestId("studio-style-section");
    await waitFor(() => {
      expect(styleSection.querySelectorAll('iframe[sandbox="allow-scripts"]').length).toBe(4);
      expect(ipc.previewNotetypePreset).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          style: expect.objectContaining({ preset: "clean-sans", size: "sm" }),
        }),
        0,
        101,
      );
    });

    // Click Clean Sans & XL + More style options without auto-saving until Save
    await user.click(within(styleSection).getByRole("button", { name: "Clean Sans" }));
    await user.click(within(styleSection).getByRole("button", { name: "XL" }));
    await user.click(within(styleSection).getByRole("button", { name: "More style options" }));
    expect(within(styleSection).getByLabelText("Font family")).toBeInTheDocument();
    expect(ipc.saveNotetypePreset).not.toHaveBeenCalled();

    const saveBar = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          style: expect.objectContaining({ preset: "clean-sans", size: "xl" }),
        }),
        false,
      ),
    );
  });
});

describe("NTR3-LAYOUT: Real ChangeLayoutSheet wired on previewNotetypePreset and NT1b Save", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("fetches 7 candidate previews only while open, blocks Basic <-> Cloze, live-previews on stage, localizes tn() EN/AR impact, and triggers NT1b confirm on Save", async () => {
    setupMocks();
    setViewportWidth(1440);
    (ipc.checkTemplateRemove as ReturnType<typeof vi.fn>).mockResolvedValue(7);
    (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, preset: NotetypePreset) => ({
        ...DETAILS[id]!,
        preset,
      }),
    );

    const user = userEvent.setup();
    renderScreen();

    const design = await screen.findByTestId("studio-design-inspector");
    // Before opening ChangeLayoutSheet, none of the audio-text / image-text / language-card layout minis are fetched
    await waitFor(() => expect(ipc.previewNotetypePreset).toHaveBeenCalled());
    const preOpenLayouts = new Set(
      (ipc.previewNotetypePreset as ReturnType<typeof vi.fn>).mock.calls.map(
        (call) => (call[1] as NotetypePreset).layout,
      ),
    );
    expect(preOpenLayouts.has("audio-text")).toBe(false);
    expect(preOpenLayouts.has("language-card")).toBe(false);

    // Open ChangeLayoutSheet docked in Inspector
    await user.click(within(design).getByRole("button", { name: /^Layout/i }));
    await user.click(within(design).getByRole("button", { name: "Change layout" }));

    const sheet = await screen.findByTestId("studio-change-layout-sheet");
    // All 7 layout choices + Current/New = 9 CardFace frames fetched via previewNotetypePreset
    await waitFor(() => {
      expect(
        sheet.querySelectorAll('iframe[sandbox="allow-scripts"]').length,
      ).toBeGreaterThanOrEqual(9);
      const calledLayouts = new Set(
        (ipc.previewNotetypePreset as ReturnType<typeof vi.fn>).mock.calls.map(
          (call) => (call[1] as NotetypePreset).layout,
        ),
      );
      expect(calledLayouts.has("audio-text")).toBe(true);
      expect(calledLayouts.has("language-card")).toBe(true);
    });

    // Basic <-> Cloze blocked when note_count > 0
    await user.click(within(sheet).getByRole("button", { name: /Cloze deletion/i }));
    expect(within(sheet).getByTestId("studio-layout-blocked-reason")).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Apply layout" })).toBeDisabled();

    // Selecting Basic Q/A previews it on stage and shows pluralized tn() impact line
    await user.click(within(sheet).getByRole("button", { name: /Basic Q\/A/i }));
    expect(within(sheet).getByText("Removes 1 card per note across 15 notes.")).toBeInTheDocument();

    // Cancel reverts without dirtying
    await user.click(within(sheet).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("studio-change-layout-sheet")).toBeNull();
    expect(screen.queryByTestId("studio-save-bar")).toBeNull();

    // Reopen, pick Basic Q/A, Apply edits draft only -> Save opens NT1b confirm dialog
    // Layout section remains expanded after Cancel so Change layout is directly focused & clickable
    const design2 = await screen.findByTestId("studio-design-inspector");
    await user.click(within(design2).getByRole("button", { name: "Change layout" }));
    const sheet2 = await screen.findByTestId("studio-change-layout-sheet");
    await user.click(within(sheet2).getByRole("button", { name: /Basic Q\/A/i }));
    await user.click(within(sheet2).getByRole("button", { name: "Apply layout" }));

    expect(ipc.saveNotetypePreset).not.toHaveBeenCalled();
    const saveBar = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(ipc.checkTemplateRemove).toHaveBeenCalledWith(1, 1);
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await waitFor(() =>
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ layout: "basic" }),
        true,
      ),
    );
  });

  it("localizes ChangeLayoutSheet impact lines in Arabic using tn() plurals", async () => {
    setupMocks();
    setViewportWidth(1440);
    setLocale("ar");
    const user = userEvent.setup();
    renderScreen();

    const design = await screen.findByTestId("studio-design-inspector");
    await user.click(within(design).getByRole("button", { name: /^التخطيط/ }));
    await user.click(within(design).getByRole("button", { name: "تغيير التخطيط" }));

    const sheet = await screen.findByTestId("studio-change-layout-sheet");
    await user.click(within(sheet).getByRole("button", { name: /أساسي \(سؤال وجواب\)/ }));
    expect(
      within(sheet).getByText("تحذف بطاقة واحدة لكل ملاحظة عبر 15 ملاحظة."),
    ).toBeInTheDocument();
  });
});

describe("NTR3-CUSTOM: Custom-code and Image Occlusion Design view", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("renders a single Open Code tab notice above FieldsTab with no empty Layout/Slot/Style sections for both custom-code and Image Occlusion", async () => {
    setupMocks();
    setViewportWidth(1440);
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([
      ...SUMMARIES,
      {
        id: 4,
        name: "Image Occlusion",
        kind: 1n,
        is_image_occlusion: true,
        field_names: ["Occlusion", "Image"],
        note_count: 2,
        deck_count: 1,
        origin: "builtin",
      },
    ]);
    const ioDetail: NotetypeDetail = {
      id: 4,
      name: "Image Occlusion",
      kind: 1n,
      is_image_occlusion: true,
      sort_field: 0n,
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
      templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Image}}", afmt: "{{Image}}" }],
      css: ".card {}",
      preset: null,
    };
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 4 ? ioDetail : (DETAILS[id] ?? null),
    );

    const user = userEvent.setup();
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list).getByRole("button", { name: /Image Occlusion/i }));

    const inspector = await screen.findByTestId("studio-inspector");
    const notice = await within(inspector).findByTestId("studio-design-code-notice");
    expect(within(notice).getByRole("button", { name: "Open Code tab" })).toBeInTheDocument();
    expect(within(inspector).getByTestId("studio-fields-section")).toBeInTheDocument();
    expect(within(inspector).queryByTestId("studio-style-section")).toBeNull();
    expect(within(inspector).queryByRole("button", { name: /^Layout/i })).toBeNull();
    expect(within(inspector).queryByRole("button", { name: /Slot mapping/i })).toBeNull();

    await user.click(within(notice).getByRole("button", { name: "Open Code tab" }));
    expect(await screen.findByTestId("studio-code-template-bar")).toBeInTheDocument();
  });

  it("migrated NT3-PICKER & style options: creates Language card via StudioNewNotetypeDialog and saves all 5 style controls via StudioSaveBar", async () => {
    setupMocks();
    setViewportWidth(1440);
    const createdDetail: NotetypeDetail = {
      id: 10,
      name: "Language card",
      kind: 0n,
      sort_field: 0n,
      fields: [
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
      templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Front}}", afmt: "{{Back}}" }],
      css: "",
      preset: null,
    };
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 10 ? createdDetail : (DETAILS[id] ?? null),
    );
    (ipc.createNotetype as ReturnType<typeof vi.fn>).mockResolvedValue(createdDetail);
    (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, preset: NotetypePreset) => ({
        ...(id === 10 ? createdDetail : DETAILS[id]!),
        preset,
      }),
    );

    const user = userEvent.setup();
    renderScreen();

    // More style options updates all 5 controls (font, size, align, accent, surface, divider)
    const design = await screen.findByTestId("studio-design-inspector");
    const styleSection = within(design).getByTestId("studio-style-section");
    await user.click(within(styleSection).getByRole("button", { name: "L" }));
    await user.click(within(styleSection).getByRole("button", { name: "More style options" }));
    await user.selectOptions(within(styleSection).getByLabelText("Font family"), "monospace");
    await user.selectOptions(within(styleSection).getByLabelText("Alignment"), "center");
    await user.selectOptions(within(styleSection).getByLabelText("Colour accent"), "forest");
    await user.selectOptions(within(styleSection).getByLabelText("Card surface"), "bordered");
    await user.selectOptions(within(styleSection).getByLabelText("Answer divider"), "accent-bar");

    const saveBar = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          style: expect.objectContaining({
            font: "monospace",
            size: "lg",
            align: "center",
            accent: "forest",
            surface: "bordered",
            divider: "accent-bar",
          }),
        }),
        false,
      ),
    );

    // StudioNewNotetypeDialog opens from "New note type" and creates Language card through 3 steps
    const list = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list).getAllByRole("button", { name: /new note type/i })[0]!);
    const dialog = await screen.findByTestId("studio-new-notetype-dialog");
    await user.click(within(dialog).getByRole("radio", { name: /Language card/i }));
    await user.click(within(dialog).getByRole("button", { name: /^Next$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^Next$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^Create$/i }));

    await waitFor(() => {
      expect(ipc.createNotetype).toHaveBeenCalledWith("Language card", 0);
      expect(ipc.renameField).toHaveBeenCalledWith(10, 0, "Word");
      expect(ipc.renameField).toHaveBeenCalledWith(10, 1, "Meaning");
      expect(ipc.addField).toHaveBeenCalledWith(10, "Reading");
      expect(ipc.addField).toHaveBeenCalledWith(10, "Audio");
      expect(ipc.saveFieldOptions).toHaveBeenCalledWith(
        10,
        4,
        expect.objectContaining({ kind: "audio" }),
      );
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          mode: "simple",
          layout: "language-card",
          style: expect.objectContaining({ align: "auto" }),
        }),
        false,
      );
    });
  });
});

describe("NTR4-FIELDS: StudioFieldsSection in NotetypeScreen", () => {
  it("renders role/sort/kind badges from live draft, validates inline Add field, supports keyboard & pointer reorder + Discard, and flushes ordered field ops via SaveBar", async () => {
    setupMocks();
    DETAILS[1] = {
      ...DETAILS[1]!,
      fields: DETAILS[1]!.fields.slice(0, 2),
    };
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    const inspector = await screen.findByTestId("studio-inspector");
    const fieldsSection = within(inspector).getByTestId("studio-fields-section");

    // Sort badge on Front + Front/Back role pills + no inline FieldDetailSheet yet
    expect(within(fieldsSection).getByText("Sort")).toBeInTheDocument();
    expect(within(fieldsSection).getByText("Front")).toBeInTheDocument();
    expect(within(fieldsSection).getByText("Back")).toBeInTheDocument();

    // Drag handle + Up/Down buttons present
    const moveBackUp = within(fieldsSection).getByRole("button", { name: "Move Back up" });
    await user.click(moveBackUp);

    // Live-region announces reorder and zero IPC fired before Save
    expect(ipc.reorderFields).not.toHaveBeenCalled();
    expect(within(fieldsSection).getByRole("status")).toHaveTextContent(/Back.*position 1/i);
    expect(await screen.findByTestId("studio-save-bar")).toBeInTheDocument();

    // Pointer Events drag moves Front back to position 1 (index 0)
    const rows = fieldsSection.querySelectorAll<HTMLElement>("[data-field-row-ord]");
    expect(rows.length).toBe(2);
    Object.defineProperty(rows[0]!, "getBoundingClientRect", {
      value: () => ({ top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40 }),
    });
    Object.defineProperty(rows[1]!, "getBoundingClientRect", {
      value: () => ({ top: 150, bottom: 190, left: 0, right: 300, width: 300, height: 40 }),
    });
    const frontHandle = within(fieldsSection).getByRole("button", {
      name: "Drag to reorder Front",
    });
    fireEvent.pointerDown(frontHandle, { button: 0, clientY: 170 });
    fireEvent(window, new MouseEvent("pointermove", { clientY: 120 }));
    fireEvent(window, new MouseEvent("pointerup", { clientY: 120 }));
    expect(ipc.reorderFields).not.toHaveBeenCalled();

    // Keyboard ArrowDown and ArrowUp on drag handles reorder without IPC
    frontHandle.focus();
    fireEvent.keyDown(frontHandle, { key: "ArrowDown" });
    fireEvent.keyDown(
      within(fieldsSection).getByRole("button", { name: "Drag to reorder Front" }),
      { key: "ArrowUp" },
    );
    expect(ipc.reorderFields).not.toHaveBeenCalled();

    // Inline Add field validates empty, duplicate (case-insensitive), and syntax errors
    const nameInput = within(fieldsSection).getByLabelText("New field name");
    const addBtn = within(fieldsSection).getByRole("button", { name: /Add field/i });
    await user.click(addBtn);
    expect(within(fieldsSection).getByRole("alert")).toHaveTextContent(/can't be empty/i);

    await user.type(nameInput, "front");
    await user.click(addBtn);
    expect(within(fieldsSection).getByRole("alert")).toHaveTextContent(/already has this name/i);

    await user.clear(nameInput);
    await user.type(nameInput, "Bad:Field");
    await user.click(addBtn);
    expect(within(fieldsSection).getByRole("alert")).toHaveTextContent(/can’t contain/i);
    expect(ipc.addField).not.toHaveBeenCalled();

    // Adding a valid field shows Unused pill in draft without calling IPC
    await user.clear(nameInput);
    await user.type(nameInput, "Hint");
    await user.click(addBtn);
    expect(within(fieldsSection).getByText("Hint")).toBeInTheDocument();
    expect(within(fieldsSection).getByText("Unused")).toBeInTheDocument();
    expect(ipc.addField).not.toHaveBeenCalled();

    // Discard restores [Front, Back] cleanly
    await user.click(
      within(screen.getByTestId("studio-save-bar")).getByRole("button", { name: "Discard" }),
    );
    await waitFor(() => {
      expect(within(fieldsSection).queryByText("Hint")).toBeNull();
      expect(screen.queryByTestId("studio-save-bar")).toBeNull();
    });

    // Re-add + reorder then Save -> flushes IPC ops once
    await user.type(within(fieldsSection).getByLabelText("New field name"), "Hint");
    await user.click(within(fieldsSection).getByRole("button", { name: /Add field/i }));
    await user.click(within(fieldsSection).getByRole("button", { name: "Move Back up" }));
    await user.click(
      within(screen.getByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.addField).toHaveBeenCalledWith(1, "Hint");
      expect(ipc.reorderFields).toHaveBeenCalledWith(1, [1, 0, 2]);
    });
  });

  it("shows Cloze badge for cloze note type and preserves pending reorder after partial Save failure", async () => {
    setupMocks();
    setViewportWidth(1280);
    // Add Cloze note type at id 4
    let currentDetail4: NotetypeDetail = {
      id: 4,
      name: "Cloze",
      kind: 1n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: "Text",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 1n,
          name: "Back Extra",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [
        { ord: 0n, name: "Cloze", qfmt: "{{cloze:Text}}", afmt: "{{cloze:Text}}{{Back Extra}}" },
      ],
      css: ".card { font-size: 20px; }",
      preset: null,
    };
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([
      ...SUMMARIES,
      {
        id: 4,
        name: "Cloze",
        kind: 1n,
        field_names: ["Text", "Back Extra"],
        note_count: 2,
        deck_count: 1,
        origin: "builtin",
      },
    ]);
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 4 ? currentDetail4 : (DETAILS[id] ?? null),
    );
    (ipc.addField as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, name: string) => {
        if (id === 4) {
          currentDetail4 = {
            ...currentDetail4,
            fields: [
              ...currentDetail4.fields,
              {
                ord: BigInt(currentDetail4.fields.length),
                name,
                options: { direction: "auto", font: "", size: 0, description: "", kind: "text" },
              },
            ],
          };
        }
      },
    );
    (ipc.reorderFields as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("reorder blocked"),
    );

    const user = userEvent.setup();
    renderScreen();

    const header = await screen.findByTestId("studio-header");
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    await user.click(
      within(await screen.findByTestId("studio-switcher-popover")).getByRole("button", {
        name: /Cloze/i,
      }),
    );

    const inspector = await screen.findByTestId("studio-inspector");
    const fieldsSection = within(inspector).getByTestId("studio-fields-section");
    expect(await within(fieldsSection).findByText("Cloze")).toBeInTheDocument();

    // Add Source then move it up before Back Extra -> add succeeds, reorder fails
    await user.type(within(fieldsSection).getByLabelText("New field name"), "Source");
    await user.click(within(fieldsSection).getByRole("button", { name: /Add field/i }));
    await user.click(within(fieldsSection).getByRole("button", { name: "Move Source up" }));
    await user.click(
      within(screen.getByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/reorder blocked/i);
    expect(screen.getByTestId("studio-save-bar")).toBeInTheDocument();

    // Retrying Save does NOT re-call addField and executes only reorderFields
    (ipc.addField as ReturnType<typeof vi.fn>).mockClear();
    await user.click(
      within(screen.getByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.addField).not.toHaveBeenCalled();
      expect(ipc.reorderFields).toHaveBeenLastCalledWith(4, [0, 2, 1]);
    });
    expect(header).toHaveTextContent(/Cloze/);
  });
});

describe("NTR4-SHEET: FieldDetailSheet docked/modal editing, options, sort field, and delete warning", () => {
  it("opens docked inside Inspector at 1280px, validates rename, toggles media field options, edits size/dir/hint/sort, and flushes on Save", async () => {
    setupMocks();
    DETAILS[1] = {
      ...DETAILS[1]!,
      fields: [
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
    };
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    const inspector = await screen.findByTestId("studio-inspector");
    const fieldsSection = within(inspector).getByTestId("studio-fields-section");
    await user.click(
      within(fieldsSection).getByRole("button", { name: "Field details for Front" }),
    );

    // Docked inside Inspector while stage stays visible
    const sheet = await within(inspector).findByTestId("studio-field-detail-sheet");
    expect(screen.getByTestId("studio-card-stage")).toBeInTheDocument();

    // Validation rejects duplicate ("Back") and syntax ("Bad:Name") inline without calling IPC
    const nameInput = within(sheet).getByLabelText("Field name") as HTMLInputElement;
    await user.clear(nameInput);
    await user.type(nameInput, "Back");
    expect(within(sheet).getByRole("alert")).toHaveTextContent(/already has this name/i);

    await user.clear(nameInput);
    await user.type(nameInput, "Bad:Name");
    expect(within(sheet).getByRole("alert")).toHaveTextContent(/can’t contain/i);

    // Valid rename "Prompt" updates draft cleanly without calling IPC yet
    await user.clear(nameInput);
    await user.type(nameInput, "Prompt");
    expect(within(sheet).queryByRole("alert")).toBeNull();
    expect(ipc.renameField).not.toHaveBeenCalled();

    // Text controls visible for text field: Direction, Editor font, Font size (px)
    await user.selectOptions(within(sheet).getByLabelText("Direction"), "rtl");
    await user.selectOptions(within(sheet).getByLabelText("Editor font"), "mono");
    const sizeInput = within(sheet).getByLabelText("Font size (px)");
    await user.clear(sizeInput);
    await user.type(sizeInput, "22");
    await user.type(within(sheet).getByLabelText("Add-screen hint"), "Root word");

    // Switching Field type to audio hides text-only controls while keeping Add-screen hint & Sort field
    await user.selectOptions(within(sheet).getByLabelText("Field type"), "audio");
    expect(within(sheet).queryByLabelText("Direction")).toBeNull();
    expect(within(sheet).queryByLabelText("Editor font")).toBeNull();
    expect(within(sheet).queryByLabelText("Font size (px)")).toBeNull();
    expect(within(sheet).getByLabelText("Add-screen hint")).toBeInTheDocument();

    // Switch back to text and Save -> flushes rename + saveFieldOptions once
    await user.selectOptions(within(sheet).getByLabelText("Field type"), "text");
    await user.click(within(sheet).getByRole("button", { name: "Done" }));
    await user.click(
      within(await screen.findByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.renameField).toHaveBeenCalledWith(1, 0, "Prompt");
      expect(ipc.saveFieldOptions).toHaveBeenCalledWith(
        1,
        0,
        expect.objectContaining({
          direction: "rtl",
          font: "mono",
          size: 22,
          description: "Root word",
          kind: "text",
        }),
      );
    });
  });

  it("checks remove impact with note count, blocks deleting last field, stages removal until Save, and opens as dialog below 1024px", async () => {
    setupMocks();
    (ipc.checkFieldRemove as ReturnType<typeof vi.fn>).mockResolvedValue({
      notes_with_content: 4,
      using_templates: ["Card 1"],
    });
    setViewportWidth(768);
    const user = userEvent.setup();
    renderScreen();

    // Switch to My Study (id=2, fields [Word, Meaning], custom Code mode)
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    await user.click(
      within(await screen.findByTestId("studio-switcher-popover")).getByRole("button", {
        name: /My Study/i,
      }),
    );

    const inspector = await screen.findByTestId("studio-inspector");
    await user.click(within(inspector).getByRole("button", { name: "Field details for Meaning" }));

    // Dialog mode at 768px (< 1024px) + ADR-007 Field 1 duplicate note visible
    const sheet = await screen.findByTestId("studio-field-detail-sheet");
    expect(sheet.closest('[role="dialog"]')).not.toBeNull();
    expect(within(sheet).getByText(/Field 1.*duplicate detection/i)).toBeInTheDocument();

    // Unused field deletion still prompts confirmation naming the field before draft removal
    await user.click(within(sheet).getByRole("button", { name: "Done" }));
    await user.type(within(inspector).getByLabelText("New field name"), "Scratch");
    await user.click(within(inspector).getByRole("button", { name: /Add field/i }));
    await user.click(within(inspector).getByRole("button", { name: "Field details for Scratch" }));
    const scratchSheet = await screen.findByTestId("studio-field-detail-sheet");
    await user.click(within(scratchSheet).getByRole("button", { name: "Delete field" }));
    const scratchPrompt = await screen.findByText(/Remove field "Scratch"/i);
    await user.click(
      within(
        scratchPrompt.closest('[role="alertdialog"], [role="dialog"]') as HTMLElement,
      ).getByRole("button", { name: "Delete" }),
    );
    expect(within(inspector).queryByText("Scratch")).toBeNull();

    // Now delete saved Meaning with impact warning
    await user.click(within(inspector).getByRole("button", { name: "Field details for Meaning" }));
    const meaningSheet = await screen.findByTestId("studio-field-detail-sheet");

    // Make Meaning the sort field in draft
    await user.click(within(meaningSheet).getByLabelText("Sort field"));

    // Click Delete field -> queries checkFieldRemove and warns with note count + template usage
    await user.click(within(meaningSheet).getByRole("button", { name: "Delete field" }));
    expect(ipc.checkFieldRemove).toHaveBeenCalledWith(2, 1);
    const confirmText = await screen.findByText(/4 notes have content/i);
    const dialog = confirmText.closest('[role="alertdialog"], [role="dialog"]') as HTMLElement;
    expect(dialog).toHaveTextContent(/Card 1/i);
    // ConfirmDialog must follow FieldDetailSheet in DOM order so it is never occluded at <1024px
    expect(
      Boolean(meaningSheet.compareDocumentPosition(dialog) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Confirm removes Meaning from draft ONLY (no ipc.removeField yet)
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(ipc.removeField).not.toHaveBeenCalled();
    expect(within(inspector).queryByText("Meaning")).toBeNull();

    // Opening remaining Word field shows Delete disabled (cannot delete last field)
    await user.click(within(inspector).getByRole("button", { name: "Field details for Word" }));
    const wordSheet = await screen.findByTestId("studio-field-detail-sheet");
    expect(within(wordSheet).getByRole("button", { name: "Delete field" })).toBeDisabled();
    await user.click(within(wordSheet).getByRole("button", { name: "Done" }));

    // Save flushes removeField(2, 1)
    await user.click(
      within(await screen.findByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.removeField).toHaveBeenCalledWith(2, 1);
    });
  });
});

describe("NTR4-PHONE: Mobile Fields segment, full-width FieldDetailSheet, >=44px targets, and sticky SaveBar", () => {
  it("at 375px switches to Fields segment, wraps field rows safely, keeps >=44px targets in Fields + full-width FieldDetailSheet, and keeps sticky SaveBar visible", async () => {
    setupMocks();
    setViewportWidth(375);
    const user = userEvent.setup();
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list).getByRole("button", { name: /Basic/i }));

    // Switch to Fields segment
    const fieldsTab = await screen.findByRole("tab", { name: "Fields" });
    expect(fieldsTab.className).toContain("min-h-11");
    await user.click(fieldsTab);

    const fieldsSection = await screen.findByTestId("studio-fields-section");
    const firstRow = fieldsSection.querySelector("li[data-field-row-ord]") as HTMLElement;
    expect(firstRow.className).toContain("flex-wrap");

    for (const selector of [
      { role: "button" as const, name: "Drag to reorder Front" },
      { role: "button" as const, name: "Move Back up" },
      { role: "button" as const, name: "Field details for Front" },
      { role: "button" as const, name: /Add field/i },
    ]) {
      expect(
        within(fieldsSection).getByRole(selector.role, { name: selector.name }).className,
      ).toContain("min-h-11");
    }
    expect(within(fieldsSection).getByLabelText("New field name").className).toContain("min-h-11");

    // Add a field in draft so sticky SaveBar stays visible
    await user.type(within(fieldsSection).getByLabelText("New field name"), "Hint");
    await user.click(within(fieldsSection).getByRole("button", { name: /Add field/i }));

    const saveBar = await screen.findByTestId("studio-save-bar");
    expect(saveBar.className).toContain("sticky");
    expect(saveBar.className).toContain("bottom-0");
    expect(within(saveBar).getByRole("button", { name: "Save" }).className).toContain("min-h-11");

    // Open FieldDetailSheet -> full-width phone dialog with >=44px close & action buttons
    await user.click(
      within(fieldsSection).getByRole("button", { name: "Field details for Front" }),
    );
    const sheet = await screen.findByTestId("studio-field-detail-sheet");
    const dialog = sheet.closest('[role="dialog"]') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.className).toContain("max-w-full");
    expect(within(sheet).getByRole("button", { name: "Close" }).className).toContain("min-h-11");
    expect(within(sheet).getByRole("button", { name: "Delete field" }).className).toContain(
      "min-h-11",
    );
    expect(within(sheet).getByRole("button", { name: "Done" }).className).toContain("min-h-11");
  });
});

describe("NTR4-REV-1: Field names never truncate or share a narrow row with badges", () => {
  it("renders 24-character Latin and Arabic field names without truncate/sm:flex-nowrap and moves badges onto a separate row at 1280px and 375px", async () => {
    const latin24 = "VocabularyTermExpression";
    const arabic24 = "المفردات_العربية_المتقدمة";
    const customDetail: NotetypeDetail = {
      id: 1,
      name: "Basic",
      kind: 0n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: latin24,
          options: { direction: "auto", font: "", size: 0, description: "", kind: "audio" },
        },
        {
          ord: 1n,
          name: arabic24,
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [
        {
          ord: 0n,
          name: "Card 1",
          qfmt: `{{${latin24}}} {{cloze:${arabic24}}}`,
          afmt: `{{FrontSide}}<hr id="answer">{{${latin24}}}`,
        },
      ],
      css: ".card { color: inherit; }",
      preset: makeSimplePreset(),
    };

    for (const width of [1280, 375]) {
      setupMocks();
      (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
        id === 1 ? customDetail : (DETAILS[id] ?? null),
      );
      setViewportWidth(width);
      const user = userEvent.setup();
      renderScreen();

      if (width < 600) {
        const list = await screen.findByTestId("studio-notetype-list");
        await user.click(within(list).getByRole("button", { name: /Basic/i }));
        await user.click(await screen.findByRole("tab", { name: "Fields" }));
      }

      const section = await screen.findByTestId("studio-fields-section");
      const rows = section.querySelectorAll<HTMLElement>("[data-field-row-ord]");
      expect(rows).toHaveLength(2);

      for (const [idx, expectedName] of [
        [0, latin24],
        [1, arabic24],
      ] as const) {
        const row = rows[idx];
        expect(row.className).not.toContain("sm:flex-nowrap");
        const nameEl = row.querySelector("[data-field-name]") as HTMLElement | null;
        expect(nameEl).not.toBeNull();
        expect(nameEl?.textContent).toBe(expectedName);
        expect(nameEl?.className).not.toContain("truncate");
        const badges = row.querySelector("[data-field-badges]") as HTMLElement | null;
        expect(badges).not.toBeNull();
        // Badges live in a separate second row container from the name row container.
        expect(nameEl?.parentElement).not.toBe(badges?.parentElement);
      }

      expect(within(rows[0]).getByText("Sort")).toBeInTheDocument();
      expect(within(rows[0]).getByText("Audio")).toBeInTheDocument();
      expect(within(rows[0]).getByText("Both")).toBeInTheDocument();
      expect(within(rows[1]).getByText("Cloze")).toBeInTheDocument();
      cleanup();
    }
  });
});

describe("NTR4-REV-2: Stage and Inspector remain independently bounded without scrollable hidden ancestors", () => {
  it("gives StudioShell main column min-h-0 + overflow-clip and clips desktop Inspector wrapper so focusing fields never scrolls stage ancestors", async () => {
    setupMocks();
    setViewportWidth(1280);
    renderScreen();

    const header = await screen.findByTestId("studio-header");
    const mainColumn = header.parentElement as HTMLElement;
    expect(mainColumn.className).toContain("min-h-0");
    expect(mainColumn.className).toContain("overflow-clip");
    expect(mainColumn.className).not.toContain("overflow-hidden");

    const inspector = await screen.findByTestId("studio-inspector");
    expect(inspector.className).toContain("lg:min-h-0");
    expect(inspector.className).toContain("lg:overflow-clip");

    const columnsRow = inspector.parentElement as HTMLElement;
    expect(columnsRow.className).toContain("lg:overflow-clip");
    expect(columnsRow.className).not.toContain("lg:overflow-hidden");

    const workspaceContainer = columnsRow.parentElement as HTMLElement;
    expect(workspaceContainer.className).toContain("min-h-0");
    expect(workspaceContainer.className).toContain("overflow-clip");
    expect(workspaceContainer.className).not.toContain("overflow-hidden");
  });
});

describe("NTR5-EDITOR: Real StudioCodeTab over CodeMirror 6 with Front/Back/Styling, Card switcher, and Save/Discard", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("switches Front/Back/Styling over one CodeMirror editor, manages card templates, and saves/discards via StudioSaveBar", async () => {
    const multiCardDetail: NotetypeDetail = {
      id: 3,
      name: "Sub2SRS",
      kind: 0n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: "Expr",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 1n,
          name: "Audio",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [
        {
          ord: 0n,
          name: "Card 1",
          qfmt: '<div class="word">{{Expr}}</div>',
          afmt: "{{FrontSide}}<hr id=answer>{{Audio}}",
        },
        { ord: 1n, name: "Card 2", qfmt: "{{Audio}}", afmt: "{{FrontSide}}<hr id=answer>{{Expr}}" },
      ],
      css: ".card { color: maroon; }",
      preset: null,
    };
    setupMocks();
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 3 ? multiCardDetail : (DETAILS[id] ?? null),
    );
    (ipc.checkTemplateRemove as ReturnType<typeof vi.fn>).mockResolvedValue(42);
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    await screen.findByTestId("studio-header");
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    const popover = await screen.findByTestId("studio-switcher-popover");
    await user.click(within(popover).getByRole("button", { name: /Sub2SRS/i }));

    // Open Code tab directly on custom-code note type
    await user.click(
      within(screen.getByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );
    const codePane = await screen.findByTestId("studio-code-workspace");
    const editorHost = await within(codePane).findByTestId("studio-code-editor");
    expect(editorHost.getAttribute("dir")).toBe("ltr");
    expect(editorHost.querySelector(".cm-editor")).not.toBeNull();
    expect(editorHost.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(editorHost.querySelector(".cm-content")?.textContent).toContain("{{Expr}}");
    expect(editorHost.querySelector(".cm-anki-mustache")).not.toBeNull();

    // Switch Back -> Styling on the single editor
    await user.click(within(codePane).getByRole("tab", { name: "Back template" }));
    await waitFor(() => {
      expect(editorHost.querySelector(".cm-content")?.textContent).toContain("{{FrontSide}}");
    });

    await user.click(within(codePane).getByRole("tab", { name: "Styling" }));
    await waitFor(() => {
      expect(editorHost.querySelector(".cm-content")?.textContent).toContain("color: maroon");
    });
    expect(screen.queryByTestId("studio-save-bar")).toBeNull();
    expect(within(codePane).getByTestId("studio-code-stage-slot").className).toContain("shrink-0");
    expect(within(codePane).getByTestId("studio-code-problems").className).toContain("shrink-0");
    expect(within(codePane).getByTestId("studio-code-syntax-help").className).toContain("shrink-0");

    // Edit template name & switch templates, then Save
    const nameInput = within(codePane).getByLabelText("Name") as HTMLInputElement;
    await user.clear(nameInput);
    await user.type(nameInput, "Recognition");

    const saveBar = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(ipc.saveTemplate).toHaveBeenCalledWith(
        3,
        0,
        "Recognition",
        '<div class="word">{{Expr}}</div>',
        "{{FrontSide}}<hr id=answer>{{Audio}}",
      );
    });

    // Add template + delete confirm with card count
    await user.click(within(codePane).getByRole("button", { name: /Add card template/i }));
    expect(ipc.addTemplate).toHaveBeenCalledWith(3, "Card 3", "{{Expr}}", expect.any(String));

    const deleteButtons = within(codePane).getAllByRole("button", { name: "Delete template" });
    await user.click(deleteButtons[1]!);
    expect(ipc.checkTemplateRemove).toHaveBeenCalledWith(3, 1);
    const confirmDialog = await screen.findByRole("alertdialog");
    expect(confirmDialog.textContent).toContain("42");
    await user.click(within(confirmDialog).getByRole("button", { name: "Delete" }));
    expect(ipc.removeTemplate).toHaveBeenCalledWith(3, 1);
  });
});

describe("NTR5-LINT: CodeMirror inline lint marks, Problems list jump, and quick-fix field create", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("renders inline editor mark for mapped Back hint, keeps omission hint in Problems only, jumps on click, and creates missing field", async () => {
    const lintDetail: NotetypeDetail = {
      id: 3,
      name: "Sub2SRS",
      kind: 0n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: "Expr",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Expr}}", afmt: "<div>{{HintField}}</div>" }],
      css: ".card {}",
      preset: null,
    };
    setupMocks();
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 3 ? lintDetail : (DETAILS[id] ?? null),
    );
    (ipc.lintNotetype as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        severity: "warning",
        code: "unknown-field",
        message: '{{HintField}} references unknown field "HintField".',
        templateOrd: 0,
        fieldName: "HintField",
      },
      {
        severity: "hint",
        code: "missing-answer-divider",
        message: 'Back template omits {{FrontSide}} and <hr id="answer">.',
        templateOrd: 0,
        fieldName: null,
      },
    ]);
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    await screen.findByTestId("studio-header");
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    await user.click(
      within(await screen.findByTestId("studio-switcher-popover")).getByRole("button", {
        name: /Sub2SRS/i,
      }),
    );

    await user.click(
      within(screen.getByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );
    const codePane = await screen.findByTestId("studio-code-workspace");
    const editorHost = await within(codePane).findByTestId("studio-code-editor");
    const problems = within(codePane).getByTestId("studio-code-problems");

    await waitFor(() => {
      expect(within(problems).getByText("Problems (2)")).toBeInTheDocument();
    });
    // On Front tab initially: no lint range on Front!
    expect(editorHost.querySelector(".cm-lintRange")).toBeNull();
    // Mapped hint shows "Line 1"; unplaceable omission hint omits line badge and stays in Problems list
    expect(within(problems).getByTestId("studio-lint-line-1")).toBeInTheDocument();
    expect(within(problems).getByText(/Back template omits/i)).toBeInTheDocument();

    // Clicking the Back hint switches to Back template tab and attaches CodeMirror inline lint range
    await user.click(within(problems).getByTestId("studio-lint-line-1"));
    await waitFor(() => {
      expect(within(codePane).getByRole("tab", { name: "Back template" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(editorHost.querySelector(".cm-lintRange")).not.toBeNull();
    });

    // Quick-fix "+ Create field" calls ipc.addField
    fireEvent.click(within(problems).getByRole("button", { name: /\+ Create field "HintField"/i }));
    await waitFor(() => {
      expect(ipc.addField).toHaveBeenCalledWith(3, "HintField");
    });
  });
});

describe("NTR5-READONLY: Generated read-only Code for Design presets, Edit code -> Save/Discard, Reset to Simple, and Image Occlusion", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("opens Design note types read-only in Code, unlocks via Edit code confirm, reverts on Discard, saves custom code on Save, and keeps IO editable with notice", async () => {
    const ioSummary: NotetypeSummary = {
      id: 4,
      name: "Image Occlusion",
      kind: 1n,
      field_names: ["Occlusion", "Image"],
      note_count: 2,
      deck_count: 1,
      origin: "builtin",
      is_image_occlusion: true,
    };
    const ioDetail: NotetypeDetail = {
      id: 4,
      name: "Image Occlusion",
      kind: 1n,
      sort_field: 0n,
      is_image_occlusion: true,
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
      templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Image}}", afmt: "{{Image}}" }],
      css: ".card {}",
      preset: null,
    };

    setupMocks();
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([...SUMMARIES, ioSummary]);
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 4 ? ioDetail : (DETAILS[id] ?? null),
    );
    (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, preset: NotetypePreset) => ({
        ...DETAILS[id]!,
        preset,
      }),
    );

    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    // Simple/Design note type ("Basic") opens Code read-only directly without a modal
    const header = await screen.findByTestId("studio-header");
    await user.click(within(header).getByRole("tab", { name: "Code" }));
    const codePane = await screen.findByTestId("studio-code-workspace");
    const banner = await within(codePane).findByTestId("studio-code-readonly-banner");
    expect(within(banner).getByText("Generated from Design (read-only)")).toBeInTheDocument();
    expect(within(codePane).getByTestId("studio-code-editor")).toHaveAttribute(
      "data-readonly",
      "true",
    );
    expect(ipc.saveNotetypePreset).not.toHaveBeenCalled();

    // Edit code -> confirm -> unlocks editor & shows SaveBar; Discard reverts cleanly to read-only Simple
    await user.click(within(banner).getByRole("button", { name: "Edit code" }));
    await user.click(await screen.findByRole("button", { name: "Switch to custom code" }));
    await waitFor(() => {
      expect(within(codePane).getByTestId("studio-code-editor")).toHaveAttribute(
        "data-readonly",
        "false",
      );
    });
    expect(ipc.saveNotetypePreset).not.toHaveBeenCalled();
    const saveBar = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar).getByRole("button", { name: "Discard" }));
    await waitFor(() => {
      expect(within(codePane).getByTestId("studio-code-editor")).toHaveAttribute(
        "data-readonly",
        "true",
      );
    });
    expect(screen.queryByTestId("studio-save-bar")).toBeNull();

    // Edit code -> Save persists mode: "advanced"
    await user.click(within(codePane).getByRole("button", { name: "Edit code" }));
    await user.click(await screen.findByRole("button", { name: "Switch to custom code" }));
    await user.click(
      within(await screen.findByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ mode: "advanced" }),
        false,
      );
    });

    // Switch to Image Occlusion -> custom code (editable) with IO notice and no Edit code / Reset to Simple
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    await user.click(
      within(await screen.findByTestId("studio-switcher-popover")).getByRole("button", {
        name: /Image Occlusion/i,
      }),
    );
    await user.click(
      within(screen.getByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );
    const ioCodePane = await screen.findByTestId("studio-code-workspace");
    const ioNotice = await within(ioCodePane).findByTestId("studio-code-io-notice");
    expect(ioNotice.textContent).toMatch(/image occlusion/i);
    expect(within(ioCodePane).getByTestId("studio-code-editor")).toHaveAttribute(
      "data-readonly",
      "false",
    );
    expect(within(ioCodePane).queryByRole("button", { name: "Edit code" })).toBeNull();
    expect(within(ioCodePane).queryByRole("button", { name: /Reset to Simple/i })).toBeNull();
  });
});

describe("NTR5-HELP: Grouped Syntax help panel replaces FieldChipsBar & CheatSheetDrawer", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("disables Syntax help while read-only, inserts field chips & CSS snippets, and wraps selection for sections", async () => {
    setupMocks();
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    // Read-only Design note type disables every Syntax help button
    await user.click(
      within(await screen.findByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );
    const roCodePane = await screen.findByTestId("studio-code-workspace");
    const roHelp = await within(roCodePane).findByTestId("studio-code-syntax-help");
    for (const btn of within(roHelp).getAllByRole("button")) {
      expect(btn).toBeDisabled();
    }

    // Switch to custom-code Sub2SRS note type -> enabled grouped Syntax help
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    await user.click(
      within(await screen.findByTestId("studio-switcher-popover")).getByRole("button", {
        name: /Sub2SRS/i,
      }),
    );
    await user.click(
      within(screen.getByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );

    const codePane = await screen.findByTestId("studio-code-workspace");
    const editorHost = await within(codePane).findByTestId("studio-code-editor");
    const help = within(codePane).getByTestId("studio-code-syntax-help");

    // Grouped sections + LTR code buttons (no cloze-only snippets on standard note type)
    expect(within(help).getByText("Fields")).toBeInTheDocument();
    expect(within(help).getByText("Template tags")).toBeInTheDocument();
    expect(within(help).getByText("CSS selectors")).toBeInTheDocument();
    expect(within(help).queryByText("{{cloze-only:Text}}")).toBeNull();
    expect(within(help).getByRole("button", { name: "{{Expr}}" }).getAttribute("dir")).toBe("ltr");

    // Click field chip -> inserts {{Audio}} into active Front editor
    await user.click(within(help).getByRole("button", { name: "{{Audio}}" }));
    await waitFor(() => {
      expect(editorHost.querySelector(".cm-content")?.textContent).toContain("{{Audio}}");
    });

    // Click section chip {{#Field}}...{{/Field}} -> inserts matching opener & closer
    await user.click(
      within(help).getByRole("button", { name: /\{\{#Field\}\}\.\.\.\{\{\/Field\}\}/ }),
    );
    await waitFor(() => {
      const txt = editorHost.querySelector(".cm-content")?.textContent ?? "";
      expect(txt).toContain("{{#Field}}{{/Field}}");
    });

    // Click CSS snippet (.card.night_mode) -> switches to Styling tab and inserts selector
    await user.click(within(help).getByRole("button", { name: ".card.night_mode" }));
    await waitFor(() => {
      expect(within(codePane).getByRole("tab", { name: "Styling" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(editorHost.querySelector(".cm-content")?.textContent).toContain(".night_mode");
    });
  });
});

describe("NTR5-A11Y: Tab indent, Escape-then-Tab exit hint, accessible tab names, and lint text alternatives", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("exposes accessible editor/tab names, visible Escape+Tab hint, Tab indents then Escape+Tab releases, and text alternatives for lint marks", async () => {
    setupMocks();
    (ipc.lintNotetype as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        severity: "warning",
        code: "unknown-field",
        message: '{{Audio}} references unknown field "Audio".',
        templateOrd: 0,
        fieldName: "Audio",
      },
    ]);
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    await screen.findByTestId("studio-header");
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    await user.click(
      within(await screen.findByTestId("studio-switcher-popover")).getByRole("button", {
        name: /Sub2SRS/i,
      }),
    );
    await user.click(
      within(screen.getByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );

    const codePane = await screen.findByTestId("studio-code-workspace");
    const editorHost = await within(codePane).findByTestId("studio-code-editor");

    // Visible Escape + Tab hint & accessible names
    expect(within(codePane).getByTestId("studio-code-a11y-hint")).toHaveTextContent(
      /Escape then Tab/i,
    );
    expect(within(codePane).getByRole("tab", { name: "Front template" })).toBeInTheDocument();
    expect(within(codePane).getByRole("tab", { name: "Back template" })).toBeInTheDocument();
    expect(within(codePane).getByRole("tab", { name: "Styling" })).toBeInTheDocument();
    expect(within(codePane).getByRole("textbox", { name: "Front template" })).toBeInTheDocument();

    // Lint mark has a text severity alternative ("Warning") in Problems list even when placed on a line
    const problems = within(codePane).getByTestId("studio-code-problems");
    expect(await within(problems).findByText(/Warning/i)).toBeInTheDocument();

    // Focus CodeMirror textbox -> Tab indents line; Escape then Tab does NOT indent
    const textbox = within(editorHost).getByRole("textbox", { name: "Front template" });
    textbox.focus();
    const beforeTab = textbox.textContent ?? "";
    await user.keyboard("{Tab}");
    await waitFor(() => {
      expect(textbox.textContent).not.toBe(beforeTab);
    });
    const afterIndent = textbox.textContent ?? "";
    await user.keyboard("{Escape}{Tab}");
    expect(textbox.textContent).toBe(afterIndent);
  });
});

describe("NTR5-PHONE: Mobile Code segment, >=44px targets, and Syntax help bottom sheet", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("at 375px shows full-width Code segment editor, >=44px targets, Syntax help bottom sheet, and Card segment preview", async () => {
    setupMocks();
    setViewportWidth(375);
    const user = userEvent.setup();
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list).getByRole("button", { name: /Sub2SRS/i }));

    // Open Code segment on phone
    const codeSegTab = await screen.findByRole("tab", { name: "Code" });
    expect(codeSegTab.className).toContain("min-h-11");
    await user.click(codeSegTab);

    const codePane = await screen.findByTestId("studio-code-workspace");
    const editorHost = await within(codePane).findByTestId("studio-code-editor");
    expect(editorHost).toBeInTheDocument();

    // Touch targets >= 44px on phone Code controls
    expect(within(codePane).getByRole("tab", { name: "Front template" }).className).toContain(
      "min-h-11",
    );
    expect(within(codePane).getByRole("tab", { name: "Back template" }).className).toContain(
      "min-h-11",
    );
    expect(within(codePane).getByRole("tab", { name: "Styling" }).className).toContain("min-h-11");
    const helpTrigger = within(codePane).getByRole("button", { name: "Syntax help" });
    expect(helpTrigger.className).toContain("min-h-11");

    // Syntax help is collapsed into bottom sheet on phone (not inline below Problems)
    expect(within(codePane).queryByTestId("studio-code-syntax-help")).toBeNull();

    // Opening Syntax help shows full-width bottom sheet dialog and inserts snippet on tap
    await user.click(helpTrigger);
    const sheet = await screen.findByTestId("studio-code-syntax-sheet");
    const dialog = sheet.closest('[role="dialog"]') as HTMLElement;
    expect(dialog.className).toContain("max-w-full");
    expect(within(sheet).getByRole("button", { name: "Close" }).className).toContain("min-h-11");
    await user.click(within(sheet).getByRole("button", { name: "{{Audio}}" }));
    await waitFor(() => {
      expect(screen.queryByTestId("studio-code-syntax-sheet")).toBeNull();
      expect(editorHost.querySelector(".cm-content")?.textContent).toContain("{{Audio}}");
    });

    // Switch back to Card segment -> CardFace preview stage appears cleanly
    await user.click(screen.getByRole("tab", { name: "Card" }));
    expect(await screen.findByTestId("studio-card-stage")).toBeInTheDocument();
  });

  it("NTR5-REV-2: at 375px enables lineWrapping and folds template controls into compact row + More menu with >=44px targets", async () => {
    setupMocks();
    setViewportWidth(375);
    const user = userEvent.setup();
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list).getByRole("button", { name: /Sub2SRS/i }));
    await user.click(await screen.findByRole("tab", { name: "Code" }));

    const codePane = await screen.findByTestId("studio-code-workspace");
    const editorHost = await within(codePane).findByTestId("studio-code-editor");

    expect(editorHost.getAttribute("data-wrapping")).toBe("true");
    expect(editorHost.querySelector(".cm-lineWrapping")).not.toBeNull();

    // Template controls folded on phone: Add / Reset / Find are inside the More menu rather than extra rows
    expect(within(codePane).queryByRole("button", { name: /Add card template/i })).toBeNull();
    expect(within(codePane).queryByRole("button", { name: /Reset to Simple/i })).toBeNull();

    const moreBtn = within(codePane).getByRole("button", { name: "More actions" });
    expect(moreBtn.className).toContain("min-h-11");
    await user.click(moreBtn);
    expect(screen.getByRole("menuitem", { name: /Add card template/i }).className).toContain(
      "min-h-11",
    );
    expect(screen.getByRole("menuitem", { name: /Reset to Simple/i }).className).toContain(
      "min-h-11",
    );
    expect(screen.getByRole("menuitem", { name: "Find" }).className).toContain("min-h-11");
    await user.click(screen.getByRole("menuitem", { name: "Name" }));
    expect(within(codePane).getByLabelText("Name")).toBeInTheDocument();
  });
});

describe("NTR5-CLEAN: Migrated Cloze syntax help, debounced live lintNotetype, and Reset to Simple flows", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("shows Cloze snippets in Syntax help for Cloze note types and debounces lintNotetype on live CodeMirror edits", async () => {
    const clozeSummary: NotetypeSummary = {
      id: 5,
      name: "Cloze",
      kind: 1n,
      field_names: ["Text", "Extra"],
      note_count: 10,
      deck_count: 1,
      origin: "builtin",
    };
    const clozeDetail: NotetypeDetail = {
      id: 5,
      name: "Cloze",
      kind: 1n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: "Text",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 1n,
          name: "Extra",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [
        {
          ord: 0n,
          name: "Cloze",
          qfmt: "{{cloze:Text}}",
          afmt: "{{cloze:Text}}<br>{{Extra}}",
        },
      ],
      css: ".card {}",
      preset: null,
    };

    setupMocks();
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([...SUMMARIES, clozeSummary]);
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 5 ? clozeDetail : (DETAILS[id] ?? null),
    );
    (ipc.lintNotetype as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    await user.click(
      within(await screen.findByTestId("studio-switcher-popover")).getByRole("button", {
        name: /Cloze/i,
      }),
    );
    await user.click(
      within(screen.getByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );

    const codePane = await screen.findByTestId("studio-code-workspace");
    const help = await within(codePane).findByTestId("studio-code-syntax-help");
    expect(within(help).getByRole("button", { name: "{{cloze:Text}}" })).toBeInTheDocument();
    expect(within(help).getByRole("button", { name: "{{cloze-only:Text}}" })).toBeInTheDocument();
    expect(within(help).getByRole("button", { name: ".cloze" })).toBeInTheDocument();

    await user.click(within(help).getByRole("button", { name: "{{Extra}}" }));

    await waitFor(() => {
      expect(ipc.lintNotetype).toHaveBeenCalledWith(
        5,
        expect.stringContaining("{{Extra}}"),
        "{{cloze:Text}}<br>{{Extra}}",
        ".card {}",
      );
    });
  });

  it("migrated NTR1-SIMPLE & Reset to Simple: unchanged code saves Simple cleanly and customized code opens NotetypeReplaceDialog", async () => {
    const tmpls = [
      { ord: 0n, name: "Card 1", qfmt: "{{Front}}", afmt: "{{FrontSide}}<hr id=answer>{{Back}}" },
    ];
    const css = ".card { font-size: 1.25rem; }";
    const digest = computeCompiledDigest(tmpls, css);
    const advPreset: NotetypePreset = {
      ...makeSimplePreset(),
      mode: "advanced",
      compiledDigest: digest,
    };
    let unchangedAdv: NotetypeDetail = {
      id: 21,
      name: "Unchanged Adv",
      kind: 0n,
      sort_field: 0n,
      fields: DETAILS[1]!.fields,
      templates: tmpls,
      css,
      preset: advPreset,
    };
    const customizedAdv: NotetypeDetail = {
      id: 22,
      name: "Custom Adv",
      kind: 0n,
      sort_field: 0n,
      fields: DETAILS[1]!.fields,
      templates: [
        {
          ord: 0n,
          name: "Card 1",
          qfmt: "<p>{{Front}}</p>",
          afmt: "{{FrontSide}}<hr id=answer>{{Back}}",
        },
        { ord: 1n, name: "Card 2", qfmt: "{{Back}}", afmt: "{{FrontSide}}<hr id=answer>{{Front}}" },
      ],
      css: ".card { color: navy; }",
      preset: { ...advPreset, compiledDigest: "stale-digest" },
    };

    setupMocks();
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 21,
        name: "Unchanged Adv",
        kind: 0n,
        field_names: ["Front", "Back"],
        note_count: 5,
        deck_count: 1,
        origin: "user",
      },
      {
        id: 22,
        name: "Custom Adv",
        kind: 0n,
        field_names: ["Front", "Back"],
        note_count: 5,
        deck_count: 1,
        origin: "user",
      },
    ]);
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 21 ? unchangedAdv : customizedAdv,
    );
    (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, preset: NotetypePreset) => {
        if (id === 21) {
          unchangedAdv = { ...unchangedAdv, preset: { ...preset, compiledDigest: digest } };
          return unchangedAdv;
        }
        return { ...customizedAdv, templates: [customizedAdv.templates[0]!], preset };
      },
    );

    setViewportWidth(1440);
    const user = userEvent.setup();
    const firstRender = renderScreen();

    await user.click(
      within(await screen.findByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );
    await user.click(await screen.findByRole("button", { name: /Reset to Simple/i }));
    expect(ipc.saveNotetypePreset).not.toHaveBeenCalled();

    const saveBar = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        21,
        expect.objectContaining({ mode: "simple" }),
        false,
      );
    });

    // Reloading reopens in Design inspector
    firstRender.unmount();
    renderScreen();
    expect(await screen.findByTestId("studio-design-inspector")).toBeInTheDocument();

    // Customized code -> Reset to Simple opens NotetypeReplaceDialog -> ChangeLayoutSheet (not LayoutPickerModal)
    await user.click(
      within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
        name: /Custom Adv/i,
      }),
    );
    await user.click(
      within(screen.getByTestId("studio-header")).getByRole("tab", { name: "Code" }),
    );
    await user.click(await screen.findByRole("button", { name: /Reset to Simple/i }));
    const replaceDlg = await screen.findByRole("alertdialog");
    expect(
      within(replaceDlg).getByRole("button", { name: /Duplicate first/i }),
    ).toBeInTheDocument();
    await user.click(within(replaceDlg).getByRole("button", { name: /Choose layout/i }));

    const replaceSheet = await screen.findByTestId("studio-change-layout-sheet");
    expect(replaceSheet.closest('[role="dialog"]')).toHaveAttribute(
      "aria-label",
      "Choose a replacement layout",
    );
    expect(
      within(replaceSheet).getByText(/Switching between Standard and Cloze is disabled/i),
    ).toBeInTheDocument();

    // Selecting Cloze shows Basic <-> Cloze block and disables Apply layout
    await user.click(
      within(replaceSheet).getByRole("button", { name: (n) => n.includes("Cloze") }),
    );
    expect(within(replaceSheet).getByTestId("studio-layout-blocked-reason")).toBeInTheDocument();
    expect(within(replaceSheet).getByRole("button", { name: "Apply layout" })).toBeDisabled();

    // Selecting Basic Q/A enables Apply layout and shows NT1b template delete confirm
    await user.click(
      within(replaceSheet).getByRole("button", { name: (n) => n.includes("Basic Q/A") }),
    );
    expect(within(replaceSheet).getByText(/Removes 1 card per note across/i)).toBeInTheDocument();
    await user.click(within(replaceSheet).getByRole("button", { name: "Apply layout" }));

    const confirmDel = await screen.findByRole("alertdialog");
    await user.click(within(confirmDel).getByRole("button", { name: /^Delete$/i }));
    await waitFor(() => {
      expect(ipc.saveNotetypePreset).toHaveBeenCalledWith(
        22,
        expect.objectContaining({ mode: "simple", layout: "basic" }),
        true,
      );
    });
  });
});

describe("NTR5-REV-1: Design read-only Code view & Edit code seed use generated Design templates and CSS", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("shows exact Design-generated Front/Back/Styling in read-only Code and preserves stage CSS & HTML after Edit code across Basic, Basic (and reversed card), and non-default style", async () => {
    const basicStockDetail: NotetypeDetail = {
      id: 101,
      name: "Basic",
      kind: 0n,
      sort_field: 0n,
      fields: [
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
      templates: [
        {
          ord: 0n,
          name: "Card 1",
          qfmt: "{{Front}}",
          afmt: '{{FrontSide}}<hr id="answer">{{Back}}',
        },
      ],
      css: ".card { font-family: sans-serif; text-align: center; }",
      preset: makeSimplePreset({ layout: "basic", slots: { front: "Front", back: "Back" } }),
    };

    const reversedStockDetail: NotetypeDetail = {
      id: 102,
      name: "Basic (and reversed card)",
      kind: 0n,
      sort_field: 0n,
      fields: [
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
      templates: [
        {
          ord: 0n,
          name: "Card 1",
          qfmt: "{{Front}}",
          afmt: '{{FrontSide}}<hr id="answer">{{Back}}',
        },
        {
          ord: 1n,
          name: "Card 2",
          qfmt: "{{Back}}",
          afmt: '{{FrontSide}}<hr id="answer">{{Front}}',
        },
      ],
      css: ".card { font-family: sans-serif; text-align: center; }",
      preset: makeSimplePreset({
        layout: "basic-reversed",
        slots: { front: "Front", back: "Back" },
      }),
    };

    const styledDetail: NotetypeDetail = {
      id: 103,
      name: "Non-default Style",
      kind: 0n,
      sort_field: 0n,
      fields: [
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
      templates: [
        {
          ord: 0n,
          name: "Card 1",
          qfmt: "{{Front}}",
          afmt: '{{FrontSide}}<hr id="answer">{{Back}}',
        },
      ],
      css: ".card { font-family: arial; text-align: center; }",
      preset: {
        ...makeSimplePreset({ layout: "basic", slots: { front: "Front", back: "Back" } }),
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
    };

    const generatedCssFor = (preset: NotetypePreset) =>
      preset.style.preset === "clean-sans"
        ? '.card { --card-accent: #2d6a4f; font-family: "Figtree Variable", ui-sans-serif, sans-serif; font-size: 1.5rem; text-align: center; }'
        : '.card { --card-accent: hsl(var(--primary)); font-family: ui-serif, Georgia, Cambria, "Times New Roman", Times, serif; text-align: start; }';

    setupMocks();
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 101,
        name: "Basic",
        kind: 0n,
        field_names: ["Front", "Back"],
        note_count: 2,
        deck_count: 1,
        origin: "builtin",
      },
      {
        id: 102,
        name: "Basic (and reversed card)",
        kind: 0n,
        field_names: ["Front", "Back"],
        note_count: 2,
        deck_count: 1,
        origin: "builtin",
      },
      {
        id: 103,
        name: "Non-default Style",
        kind: 0n,
        field_names: ["Front", "Back"],
        note_count: 2,
        deck_count: 1,
        origin: "user",
      },
    ]);
    const byId: Record<number, NotetypeDetail> = {
      101: basicStockDetail,
      102: reversedStockDetail,
      103: styledDetail,
    };
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number) => byId[id] ?? null,
    );
    (ipc.previewNotetypePreset as ReturnType<typeof vi.fn>).mockImplementation(
      async (id: number, preset: NotetypePreset, ord: number) => {
        const detail = byId[id] ?? basicStockDetail;
        const { templates } = await import("./simplePresetHelpers").then((m) =>
          m.compilePresetClient(preset, detail.fields, MOCK_LAYOUT_CATALOG),
        );
        const tmpl = templates[ord] ?? templates[0]!;
        return {
          question: tmpl.qfmt.replace(/\{\{(\w+)\}\}/g, "($1)"),
          answer: tmpl.afmt.replace(/\{\{(\w+)\}\}/g, "($1)"),
          css: generatedCssFor(preset),
        };
      },
    );
    (ipc.previewTemplate as ReturnType<typeof vi.fn>).mockImplementation(
      async (_id: number, _ord: number, _fields: string[], qfmt?: string, afmt?: string) => ({
        question: (qfmt ?? "").replace(/\{\{(\w+)\}\}/g, "($1)"),
        answer: (afmt ?? "").replace(/\{\{(\w+)\}\}/g, "($1)"),
        css: null,
      }),
    );

    setViewportWidth(1440);
    const user = userEvent.setup();
    renderScreen();

    for (const [pattern, expectedBackToken] of [
      [/^Basic\s*\d+\s*note/i, '<div dir="auto" class="keepsake-back">{{Back}}</div>'],
      [
        /^Basic \(and reversed card\)\s*\d+\s*note/i,
        '<div dir="auto" class="keepsake-back">{{Back}}</div>',
      ],
      [/^Non-default Style\s*\d+\s*note/i, '<div dir="auto" class="keepsake-back">{{Back}}</div>'],
    ] as const) {
      await user.click(
        within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
          name: pattern,
        }),
      );
      await user.click(
        within(await screen.findByTestId("studio-header")).getByRole("tab", { name: "Code" }),
      );
      const codePane = await screen.findByTestId("studio-code-workspace");
      const editorHost = await within(codePane).findByTestId("studio-code-editor");

      // Front generated template (not bare "{{Front}}")
      await waitFor(() => {
        expect(editorHost.querySelector(".cm-content")?.textContent).toBe(
          '<div dir="auto" class="keepsake-front">{{Front}}</div>',
        );
      });

      // Back generated template
      await user.click(within(codePane).getByRole("tab", { name: "Back template" }));
      await waitFor(() => {
        expect(editorHost.querySelector(".cm-content")?.textContent).toContain(expectedBackToken);
      });

      // Styling read-only matches stage CardFace CSS character-for-character
      await user.click(within(codePane).getByRole("tab", { name: "Styling" }));
      const stageSlot = within(codePane).getByTestId("studio-code-stage-slot");
      const stageCardFaceBefore = stageSlot.querySelector<HTMLElement>("[data-card-css]")!;
      const stageCssBefore = stageCardFaceBefore.getAttribute("data-card-css") ?? "";
      const stageHtmlBefore = stageCardFaceBefore.getAttribute("data-card-html") ?? "";
      await waitFor(() => {
        expect(editorHost.querySelector(".cm-content")?.textContent).toBe(stageCssBefore);
      });

      // Edit code -> Switch to custom code preserves stage CSS & rendered card HTML verbatim
      await user.click(within(codePane).getByRole("button", { name: "Edit code" }));
      const confirmDlg = await screen.findByRole("alertdialog");
      await user.click(within(confirmDlg).getByRole("button", { name: /Switch to custom code/i }));

      await waitFor(() => {
        expect(editorHost.getAttribute("data-readonly")).toBe("false");
        const stageCardFaceAfter = stageSlot.querySelector<HTMLElement>("[data-card-css]")!;
        expect(stageCardFaceAfter.getAttribute("data-card-css")).toBe(stageCssBefore);
        expect(stageCardFaceAfter.getAttribute("data-card-html")).toBe(stageHtmlBefore);
      });

      // Discard so next note type switch has no unsaved prompt
      const saveBar = await screen.findByTestId("studio-save-bar");
      await user.click(within(saveBar).getByRole("button", { name: "Discard" }));
      await waitFor(() => {
        expect(screen.queryByTestId("studio-save-bar")).toBeNull();
      });
    }
  });
});

describe("NTR5-REV-3: Bidirectionally isolate note-type names with dir=auto across header, switcher popover, and list", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("sets dir='auto' on note-type names in header, switcher popover, inline rename input, and list pane in AR and EN", async () => {
    setupMocks();
    setLocale("ar");
    setViewportWidth(375);
    const user = userEvent.setup();
    renderScreen();

    // Switch to phone detail on Media Card (Sub2SRS)
    const list = await screen.findByTestId("studio-notetype-list");
    const listName = within(list).getByText("Sub2SRS");
    expect(listName).toHaveAttribute("dir", "auto");
    await user.click(listName.closest("button")!);

    const header = await screen.findByTestId("studio-header");
    const headerHeading = within(header).getByRole("heading", { level: 1 });
    expect(headerHeading).toHaveAttribute("dir", "auto");

    await user.click(within(header).getByTestId("studio-inline-rename-trigger"));
    expect(within(header).getByTestId("studio-inline-rename-input")).toHaveAttribute("dir", "auto");
    await user.click(within(header).getByRole("button", { name: /إلغاء/i }));

    // Tablet (<1440 px) header switcher popover name also isolates with dir="auto"
    cleanup();
    setLocale("en");
    setViewportWidth(1280);
    renderScreen();
    const trigger = await screen.findByTestId("studio-switcher-trigger");
    expect(within(trigger).getByRole("heading", { level: 1 })).toHaveAttribute("dir", "auto");
    await user.click(trigger);
    const popover = await screen.findByTestId("studio-switcher-popover");
    expect(within(popover).getByText("Sub2SRS")).toHaveAttribute("dir", "auto");
  });
});

describe("NTR5-REV-4: Non-danger Edit code confirm dialog and keyboard-focusable read-only Code editor", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("uses primary (non-danger) styling on Edit code confirm and keeps read-only editor focusable with accessible name", async () => {
    setupMocks();
    setViewportWidth(1280);
    const user = userEvent.setup();
    renderScreen();

    const header = await screen.findByTestId("studio-header");
    await user.click(within(header).getByRole("tab", { name: "Code" }));
    const codePane = await screen.findByTestId("studio-code-workspace");
    const editorHost = await within(codePane).findByTestId("studio-code-editor");

    // (c) Read-only editor stays focusable & readable by screen readers
    const textbox = within(editorHost).getByRole("textbox", { name: "Front template" });
    expect(textbox).toHaveAttribute("aria-readonly", "true");
    expect(textbox.tabIndex >= 0 || textbox.getAttribute("contenteditable") === "true").toBe(true);
    textbox.focus();
    expect(document.activeElement).toBe(textbox);
    const beforeType = textbox.textContent;
    await user.keyboard("xyz");
    expect(textbox.textContent).toBe(beforeType);

    // (b) Edit code confirm uses calm primary styling, not red danger badge/button
    await user.click(within(codePane).getByRole("button", { name: "Edit code" }));
    const dlg = await screen.findByRole("alertdialog");
    expect(dlg.innerHTML).not.toContain("bg-destructive");
    expect(dlg.innerHTML).not.toContain("text-destructive");
    expect(dlg.innerHTML).toContain("bg-primary/10");
    const confirmBtn = within(dlg).getByRole("button", { name: "Switch to custom code" });
    expect(confirmBtn.className).not.toContain("destructive");
  });
});

describe("NTR5-REV-5: Preserve unsaved draft across UI language switch remount", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("keeps edited field name and dirty SaveBar when switching en -> ar across RouterProvider key={locale}", async () => {
    setupMocks();
    setViewportWidth(1440);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const rootRoute = createRootRoute();
    const notetypesRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/notetypes",
      component: NotetypeScreen,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([notetypesRoute]),
      history: createMemoryHistory({ initialEntries: ["/notetypes"] }),
    });
    function LocaleKeyedApp() {
      const locale = useLocale((s) => s.locale);
      return (
        <div>
          <button type="button" onClick={() => setLocale(locale === "en" ? "ar" : "en")}>
            Toggle lang
          </button>
          <RouterProvider key={locale} router={router} />
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={qc}>
        <LocaleKeyedApp />
      </QueryClientProvider>,
    );

    // Edit field name "Front" -> "Prompt" in EN
    const fieldsSection = await screen.findByTestId("studio-fields-section");
    await user.click(
      within(fieldsSection).getByRole("button", { name: "Field details for Front" }),
    );
    const detailSheet = await screen.findByTestId("studio-field-detail-sheet");
    const nameInput = within(detailSheet).getByLabelText("Field name");
    await user.clear(nameInput);
    await user.type(nameInput, "Prompt");
    await user.click(within(detailSheet).getByRole("button", { name: "Done" }));

    expect(await screen.findByTestId("studio-save-bar")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("studio-fields-section")).getByText("Prompt"),
    ).toBeInTheDocument();

    // Toggle UI language en -> ar (remounts RouterProvider key={locale})
    await user.click(screen.getByRole("button", { name: "Toggle lang" }));

    const fieldsAfterSwitch = await screen.findByTestId("studio-fields-section");
    expect(within(fieldsAfterSwitch).getByText("Prompt")).toBeInTheDocument();
    const saveBarAfterSwitch = await screen.findByTestId("studio-save-bar");
    expect(saveBarAfterSwitch).toBeInTheDocument();
  });
});

describe("NTR6-DIALOG / NTR6-A11Y / NTR6-PHONE: StudioNewNotetypeDialog 3-step wizard", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    vi.clearAllMocks();
    setLocale("en");
    window.history.replaceState(null, "", "/notetypes");
  });

  it("walks Steps 1->2->3 for a layout using real CardFace gallery previews, validates duplicate & empty names via aria-describedby, preserves values on Back, and opens Design on Create", async () => {
    setupMocks();
    const createdLanguage: NotetypeDetail = {
      id: 88,
      name: "Japanese Vocab",
      kind: 0n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: "Term",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 1n,
          name: "Meaning",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 2n,
          name: "Reading",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 3n,
          name: "IPA",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 4n,
          name: "Audio",
          options: { direction: "auto", font: "", size: 0, description: "", kind: "audio" },
        },
        {
          ord: 5n,
          name: "Example",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 6n,
          name: "Notes",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Term}}", afmt: "{{Meaning}}" }],
      css: ".card {}",
      preset: makeSimplePreset({
        layout: "language-card",
        slots: { word: "Term", meaning: "Meaning" },
      }),
    };
    (ipc.createNotetype as ReturnType<typeof vi.fn>).mockResolvedValue(createdLanguage);
    (ipc.saveNotetypePreset as ReturnType<typeof vi.fn>).mockResolvedValue(createdLanguage);
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 88 ? createdLanguage : (DETAILS[id] ?? null),
    );
    (ipc.listNotetypes as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(SUMMARIES)
      .mockResolvedValue([
        ...SUMMARIES,
        {
          id: 88,
          name: "Japanese Vocab",
          kind: 0n,
          field_names: ["Term", "Meaning"],
          note_count: 0,
          deck_count: 0,
          origin: "user",
          is_image_occlusion: false,
        },
      ]);

    const user = userEvent.setup();
    setViewportWidth(1440);
    renderScreen();

    const list = await screen.findByTestId("studio-notetype-list");
    await user.click(within(list).getAllByRole("button", { name: /new note type/i })[0]!);

    const dialog = await screen.findByTestId("studio-new-notetype-dialog");
    expect(dialog).toBeInTheDocument();

    // Step 1 heading (distinct from "1. Start from" chip) receives focus & CardFace gallery previews
    const step1Heading = within(dialog).getByRole("heading", { level: 3 });
    expect(step1Heading).toHaveTextContent(/Choose a starting point/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(step1Heading);
    });
    const radios = within(dialog).getAllByRole("radio");
    expect(radios.length).toBeGreaterThanOrEqual(10); // 7 layouts + Copy + IO + Blank
    // 6 single-card layouts + Card 1 / Card 2 pair on Basic (and reversed) = 8 mini card frames
    expect(within(dialog).getAllByTestId("studio-mini-card").length).toBe(8);

    // Arrow key navigation moves radio selection; Enter picks option and advances to Step 2
    const basicRadio = radios[0]!;
    basicRadio.focus();
    await user.keyboard("{ArrowRight}");
    expect(radios[1]).toHaveAttribute("aria-checked", "true");
    const langRadio = within(dialog).getByRole("radio", { name: /Language card/i });
    await user.click(langRadio);
    langRadio.focus();
    await user.keyboard("{Enter}");

    // Step 2 heading receives focus
    const step2Heading = await within(dialog).findByRole("heading", { level: 3 });
    expect(step2Heading).toHaveTextContent(/Name and configure fields/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(step2Heading);
    });

    const nameInput = within(dialog).getByLabelText(/Note type name/i);
    expect(nameInput).toHaveAttribute("dir", "auto");

    // Duplicate name validation linked by aria-describedby
    await user.clear(nameInput);
    await user.type(nameInput, "basic");
    const nextBtn = within(dialog).getByRole("button", { name: /^Next$/i });
    expect(nextBtn).toBeDisabled();
    const errId = nameInput.getAttribute("aria-describedby");
    expect(errId).toBeTruthy();
    expect(document.getElementById(errId!)?.textContent).toMatch(/already exists/i);

    // Fix name, rename first field, go Back & Next — preserves values
    await user.clear(nameInput);
    await user.type(nameInput, "Japanese Vocab");
    const firstFieldInput = within(dialog).getByLabelText(/Field 1 name/i);
    await user.clear(firstFieldInput);
    await user.type(firstFieldInput, "Term");

    await user.click(within(dialog).getByRole("button", { name: /^Back$/i }));
    await user.click(within(dialog).getByRole("button", { name: /^Next$/i }));
    expect(within(dialog).getByLabelText(/Note type name/i)).toHaveValue("Japanese Vocab");
    expect(within(dialog).getByLabelText(/Field 1 name/i)).toHaveValue("Term");

    await user.click(within(dialog).getByRole("button", { name: /^Next$/i }));

    // Step 3 heading receives focus & Create opens Design tab
    const step3Heading = await within(dialog).findByRole("heading", { level: 3 });
    expect(step3Heading).toHaveTextContent(/Review and create/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(step3Heading);
    });
    expect(within(dialog).getByText("Japanese Vocab")).toBeInTheDocument();
    expect(within(dialog).getByText(/Design tab/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^Create$/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("studio-new-notetype-dialog")).toBeNull();
    });
    expect(await screen.findByTestId("studio-design-inspector")).toBeInTheDocument();
  });

  it("supports Copy existing (>8 search filter), Image Occlusion read-only fields opening Code tab, clean vs dirty discard prompt, and phone full-screen layout", async () => {
    setupMocks();
    const manySummaries: NotetypeSummary[] = Array.from({ length: 10 }, (_, idx) => ({
      id: idx + 1,
      name: idx === 9 ? "Target Medical Notes" : `Deck Type ${idx + 1}`,
      kind: 0n,
      field_names: ["Front", "Back"],
      note_count: idx,
      deck_count: 1,
      origin: "user",
      is_image_occlusion: false,
    }));
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue(manySummaries);

    const user = userEvent.setup();
    setViewportWidth(375);
    renderScreen();

    const phoneList = await screen.findByTestId("studio-notetype-list");
    await user.click(within(phoneList).getAllByRole("button", { name: /new note type/i })[0]!);

    const phoneDialog = await screen.findByRole("dialog", { name: /New note type/i });
    const dialog = within(phoneDialog).getByTestId("studio-new-notetype-dialog");
    // Phone full-screen class hooks + clean Esc closes with no confirmation
    expect(phoneDialog.className).toContain("max-[599px]:h-dvh");
    expect(within(dialog).getByRole("button", { name: /^Next$/i }).className).toContain(
      "max-lg:min-h-[44px]",
    );

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByTestId("studio-new-notetype-dialog")).toBeNull();
    });

    // Re-open, select Copy existing with >8 search box
    await user.click(within(phoneList).getAllByRole("button", { name: /new note type/i })[0]!);
    const dlg2 = await screen.findByTestId("studio-new-notetype-dialog");
    await user.click(within(dlg2).getByRole("radio", { name: /Copy existing note type/i }));
    const filterInput = within(dlg2).getByPlaceholderText(/Filter note types/i);
    await user.type(filterInput, "Medical");
    expect(within(dlg2).getByText("Target Medical Notes")).toBeInTheDocument();

    // Switch to Image Occlusion -> Step 2 fields are read-only
    await user.click(within(dlg2).getByRole("radio", { name: /Image Occlusion/i }));
    await user.click(within(dlg2).getByRole("button", { name: /^Next$/i }));
    expect(within(dlg2).getByText(/fixed by Anki/i)).toBeInTheDocument();
    expect(within(dlg2).queryByPlaceholderText(/Add a field/i)).toBeNull();

    // Typing a custom name makes close ask Discard confirmation
    const ioName = within(dlg2).getByLabelText(/Note type name/i);
    await user.clear(ioName);
    await user.type(ioName, "My Anatomy");
    await user.keyboard("{Escape}");
    const discardDlg = await screen.findByRole("alertdialog");
    expect(within(discardDlg).getByText(/Discard new note type/i)).toBeInTheDocument();
    await user.click(within(discardDlg).getByRole("button", { name: /^Discard$/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("studio-new-notetype-dialog")).toBeNull();
    });
  });

  it("NTR6-ENTRY: exposes exactly one labelled New note type button per surface (list header, switcher popover, empty state, and phone list) and each opens StudioNewNotetypeDialog", async () => {
    setupMocks();
    const user = userEvent.setup();

    // 1. Desktop pinned rail (>= 1440px): single labelled button in list header
    setViewportWidth(1440);
    const { unmount } = renderScreen();
    const rail = await screen.findByTestId("studio-notetype-list");
    const railBtns = within(rail).getAllByRole("button", { name: /New note type/i });
    expect(railBtns).toHaveLength(1);
    expect(railBtns[0]).toHaveTextContent(/New note type/i);
    await user.click(railBtns[0]!);
    expect(await screen.findByTestId("studio-new-notetype-dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("studio-new-notetype-dialog")).toBeNull());

    // 2. Tablet / 1280px header switcher popover: single labelled button opens dialog and closes popover
    setViewportWidth(1280);
    await user.click(await screen.findByTestId("studio-switcher-trigger"));
    const popover = await screen.findByTestId("studio-switcher-popover");
    const popoverBtns = within(popover).getAllByRole("button", { name: /New note type/i });
    expect(popoverBtns).toHaveLength(1);
    expect(popoverBtns[0]).toHaveTextContent(/New note type/i);
    await user.click(popoverBtns[0]!);
    expect(await screen.findByTestId("studio-new-notetype-dialog")).toBeInTheDocument();
    expect(screen.queryByTestId("studio-switcher-popover")).toBeNull();
    await user.keyboard("{Escape}");
    unmount();

    // 3. Phone list (375px): single labelled button in list header with >= 44px touch class
    setViewportWidth(375);
    const { unmount: unmountPhone } = renderScreen();
    const phoneList = await screen.findByTestId("studio-notetype-list");
    const phoneBtns = within(phoneList).getAllByRole("button", { name: /New note type/i });
    expect(phoneBtns).toHaveLength(1);
    expect(phoneBtns[0]).toHaveTextContent(/New note type/i);
    expect(phoneBtns[0]!.className).toContain("min-h-11");
    await user.click(phoneBtns[0]!);
    expect(await screen.findByTestId("studio-new-notetype-dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    unmountPhone();

    // 4. Empty state (no note types): labelled New note type button opens dialog
    setViewportWidth(1280);
    (ipc.listNotetypes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderScreen();
    const emptyBtn = await screen.findByRole("button", { name: /New note type/i });
    expect(emptyBtn).toHaveTextContent(/New note type/i);
    await user.click(emptyBtn);
    expect(await screen.findByTestId("studio-new-notetype-dialog")).toBeInTheDocument();
  });

  it("NTR6b-FIELDS: shows Copy step 2 fields read-only and deletes Back from Basic Q/A before opening Fields section", async () => {
    setupMocks();
    const onlyFrontCreated: NotetypeDetail = {
      id: 95,
      name: "Single Front Note",
      kind: 0n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: "Front",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [{ ord: 0n, name: "Card 1", qfmt: "{{Front}}", afmt: "{{FrontSide}}" }],
      css: ".card {}",
      preset: null,
    };
    (ipc.createNotetype as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...onlyFrontCreated,
      fields: [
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
    (ipc.getNotetype as ReturnType<typeof vi.fn>).mockImplementation(async (id: number) =>
      id === 95 ? onlyFrontCreated : (DETAILS[id] ?? null),
    );
    (ipc.listNotetypes as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(SUMMARIES)
      .mockResolvedValue([
        ...SUMMARIES,
        {
          id: 95,
          name: "Single Front Note",
          kind: 0n,
          field_names: ["Front"],
          note_count: 0,
          deck_count: 0,
          origin: "user",
          is_image_occlusion: false,
        },
      ]);

    const user = userEvent.setup();
    setViewportWidth(1440);
    renderScreen();

    const rail = await screen.findByTestId("studio-notetype-list");
    await user.click(within(rail).getByRole("button", { name: /New note type/i }));
    const dlg = await screen.findByTestId("studio-new-notetype-dialog");

    // Copy existing -> Step 2 fields are strictly read-only (only Note type name input exists)
    await user.click(within(dlg).getByRole("radio", { name: /Copy existing note type/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));
    expect(within(dlg).queryByLabelText(/Field 1 name/i)).toBeNull();
    expect(within(dlg).queryByPlaceholderText(/Add a field/i)).toBeNull();
    const readonlyFieldList = within(dlg).getByRole("list");
    expect(within(readonlyFieldList).getByText("Front")).toBeInTheDocument();
    expect(within(readonlyFieldList).getByText("Back")).toBeInTheDocument();

    // Back -> Blank (custom code) -> Delete Back -> Create -> Fields section has only Front (not Back)
    await user.click(within(dlg).getByRole("button", { name: /^Back$/i }));
    await user.click(within(dlg).getByRole("radio", { name: /Blank \(custom code\)/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));

    const nameBox = within(dlg).getByLabelText(/Note type name/i);
    await user.clear(nameBox);
    await user.type(nameBox, "Single Front Note");
    await user.click(within(dlg).getByRole("button", { name: /Remove field Back/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Create$/i }));

    await waitFor(() => {
      expect(ipc.removeField).toHaveBeenCalledWith(95, 1);
    });
    // Blank opens Code tab; switch to Design tab to inspect Fields section
    await user.click(await screen.findByRole("tab", { name: /^Design$/i }));
    const fieldsSection = await screen.findByTestId("studio-fields-section");
    expect(
      within(fieldsSection).getByRole("button", { name: "Field details for Front" }),
    ).toBeInTheDocument();
    expect(
      within(fieldsSection).queryByRole("button", { name: "Field details for Back" }),
    ).toBeNull();
  });

  it("NTR6b-TEXT: pluralizes Step 3 field summary via tn() for 1 and 2 fields in EN and AR, omits Latin letters from AR gallery samples, and keeps step heading distinct from chip", async () => {
    setupMocks();
    const user = userEvent.setup();
    setViewportWidth(1440);

    // EN: 2 fields ("2 fields.") and 1 field ("1 field.")
    renderScreen();
    await user.click(
      within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
        name: /New note type/i,
      }),
    );
    const dlg = await screen.findByTestId("studio-new-notetype-dialog");
    expect(within(dlg).getByRole("heading", { level: 3 })).not.toHaveTextContent("1. Start from");
    await user.click(within(dlg).getByRole("radio", { name: /Blank \(custom code\)/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));
    expect(within(dlg).getByText(/with 2 fields\./i)).toBeInTheDocument();

    await user.click(within(dlg).getByRole("button", { name: /^Back$/i }));
    await user.click(within(dlg).getByRole("button", { name: /Remove field Back/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));
    expect(within(dlg).getByText(/with 1 field\./i)).toBeInTheDocument();
    cleanup();

    // AR: 2 fields ("بحقلين."), 1 field ("بحقل واحد."), and 0 Latin letters in Step 1 gallery samples
    setLocale("ar");
    renderScreen();
    await user.click(
      within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
        name: /نوع ملاحظة جديد/i,
      }),
    );
    const arDlg = await screen.findByTestId("studio-new-notetype-dialog");
    const miniFrames = arDlg.querySelectorAll("[data-card-html]");
    expect(miniFrames.length).toBeGreaterThanOrEqual(7);
    for (const frame of Array.from(miniFrames)) {
      const textOnly = (frame.getAttribute("data-card-html") ?? "").replace(/<[^>]*>/g, " ").trim();
      expect(textOnly).not.toMatch(/[A-Za-z]/);
    }

    await user.click(within(arDlg).getByRole("radio", { name: /فارغ \(كود مخصص\)/i }));
    await user.click(within(arDlg).getByRole("button", { name: "التالي" }));
    await user.click(within(arDlg).getByRole("button", { name: "التالي" }));
    expect(within(arDlg).getByText(/بحقلين\./)).toBeInTheDocument();

    await user.click(within(arDlg).getByRole("button", { name: "رجوع" }));
    await user.click(within(arDlg).getByRole("button", { name: /إزالة الحقل Back/i }));
    await user.click(within(arDlg).getByRole("button", { name: "التالي" }));
    expect(within(arDlg).getByText(/بحقل واحد\./)).toBeInTheDocument();
  });

  it("NTR6b-COPYPICK: reserves scrollbar-gutter on dialog body and displays source fields beside Copy from selector without jumping", async () => {
    setupMocks();
    const user = userEvent.setup();
    setViewportWidth(1440);
    renderScreen();

    await user.click(
      within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
        name: /New note type/i,
      }),
    );
    const dlg = await screen.findByTestId("studio-new-notetype-dialog");
    const body = within(dlg).getByTestId("new-notetype-dialog-body");
    expect(body.style.scrollbarGutter).toBe("stable");

    await user.click(within(dlg).getByRole("radio", { name: /Copy existing note type/i }));
    const copyPanel = within(dlg).getByTestId("copy-source-panel");
    const select = within(copyPanel).getByLabelText(/Copy from/i);
    const fieldsPreview = within(copyPanel).getByTestId("copy-source-fields");
    expect(within(fieldsPreview).getByText("Front")).toBeInTheDocument();
    expect(within(fieldsPreview).getByText("Back")).toBeInTheDocument();

    await user.selectOptions(select, String(3));
    expect(within(fieldsPreview).getByText("Expr")).toBeInTheDocument();
    expect(within(fieldsPreview).getByText("Audio")).toBeInTheDocument();
  });

  it("NTR6b-GALLERY: distinguishes Basic vs Basic (and reversed) with a Card 1/Card 2 mini pair and uses compact 2-column phone tiles keeping >= 12px front text", async () => {
    setupMocks();
    const user = userEvent.setup();
    setViewportWidth(1440);
    renderScreen();

    await user.click(
      within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
        name: /New note type/i,
      }),
    );
    const dlg = await screen.findByTestId("studio-new-notetype-dialog");
    const galleryGrid = within(dlg).getByTestId("new-layout-gallery");
    expect(galleryGrid.className).toContain("grid-cols-2");

    const basicTile = within(dlg).getByRole("radio", { name: /^Basic Q\/A/i });
    const reversedTile = within(dlg).getByRole("radio", { name: /^Basic \(and reversed\)/i });

    const basicMinis = within(basicTile).getAllByTestId("studio-mini-card");
    const reversedMinis = within(reversedTile).getAllByTestId("studio-mini-card");
    expect(basicMinis).toHaveLength(1);
    expect(reversedMinis).toHaveLength(2);

    const card1Html =
      reversedMinis[0]!.querySelector("[data-card-html]")?.getAttribute("data-card-html") ?? "";
    const card2Html =
      reversedMinis[1]!.querySelector("[data-card-html]")?.getAttribute("data-card-html") ?? "";
    expect(card1Html).not.toBe(card2Html);
    expect(card1Html).toContain("Sample front");
    expect(card2Html).toContain("Sample back");

    for (const frame of Array.from(
      dlg.querySelectorAll("[data-testid='studio-mini-card-frame']"),
    )) {
      const basePx = Number(frame.getAttribute("data-base-font-px") ?? "0");
      const transform = (frame as HTMLElement).style.transform;
      const match = transform.match(/scale\(([\d.]+)\)/);
      const scale = match ? Number(match[1]) : 1;
      expect(basePx * scale).toBeGreaterThanOrEqual(12);
    }

    cleanup();
    setLocale("ar");
    renderScreen();
    await user.click(
      within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
        name: /نوع ملاحظة جديد/i,
      }),
    );
    const arDlg = await screen.findByTestId("studio-new-notetype-dialog");
    const arCards = arDlg.querySelectorAll("[role='radio']");
    // Basic reversed is the second layout radio card in catalog order
    const secondTile = arCards[1] as HTMLElement;
    expect(within(secondTile).getAllByTestId("studio-mini-card")).toHaveLength(2);
    for (const frame of Array.from(secondTile.querySelectorAll("[data-card-html]"))) {
      const textOnly = (frame.getAttribute("data-card-html") ?? "").replace(/<[^>]*>/g, " ").trim();
      expect(textOnly).not.toMatch(/[A-Za-z]/);
    }
  });

  it("NTR6-REV-1: disables deleting required layout slot fields with accessible description on Basic Q/A and Language card while allowing optional/Blank field deletion", async () => {
    setupMocks();
    const user = userEvent.setup();
    setViewportWidth(1440);
    renderScreen();

    await user.click(
      within(await screen.findByTestId("studio-notetype-list")).getByRole("button", {
        name: /New note type/i,
      }),
    );
    const dlg = await screen.findByTestId("studio-new-notetype-dialog");

    // Basic Q/A: Front and Back are required layout slots -> delete disabled with accessible description
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));
    const basicFrontRemove = within(dlg).getByRole("button", { name: /Remove field Front/i });
    const basicBackRemove = within(dlg).getByRole("button", { name: /Remove field Back/i });
    expect(basicFrontRemove).toBeDisabled();
    expect(basicBackRemove).toBeDisabled();
    expect(basicBackRemove).toHaveAccessibleDescription(/layout uses this field/i);

    // Language card: required slots (Word, Meaning) cannot be removed; optional field (Reading) CAN
    await user.click(within(dlg).getByRole("button", { name: /^Back$/i }));
    await user.click(within(dlg).getByRole("radio", { name: /Language card/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));

    const wordRemove = within(dlg).getByRole("button", { name: /Remove field Word/i });
    const meaningRemove = within(dlg).getByRole("button", { name: /Remove field Meaning/i });
    const readingRemove = within(dlg).getByRole("button", { name: /Remove field Reading/i });
    expect(wordRemove).toBeDisabled();
    expect(meaningRemove).toBeDisabled();
    expect(wordRemove).toHaveAccessibleDescription(/layout uses this field/i);
    expect(readingRemove).not.toBeDisabled();

    await user.click(readingRemove);
    expect(within(dlg).queryByRole("button", { name: /Remove field Reading/i })).toBeNull();

    // Blank keeps free delete for all fields when > 1 field remains
    await user.click(within(dlg).getByRole("button", { name: /^Back$/i }));
    await user.click(within(dlg).getByRole("radio", { name: /Blank \(custom code\)/i }));
    await user.click(within(dlg).getByRole("button", { name: /^Next$/i }));
    const blankBackRemove = within(dlg).getByRole("button", { name: /Remove field Back/i });
    expect(blankBackRemove).not.toBeDisabled();
    await user.click(blankBackRemove);
    expect(within(dlg).queryByRole("button", { name: /Remove field Back/i })).toBeNull();
  });

  it("NTR7-PHONE: enforces >= 44px touch targets below 1024px (375px phone and 768px tablet), uses min-w-11 on Done/Confirm buttons, and prevents Code workspace height-locking behind SaveBar", async () => {
    setupMocks();
    const user = userEvent.setup();
    setViewportWidth(375);
    renderScreen();

    // Phone list search input has >= 44px touch class
    const listSearch = await screen.findByLabelText("Search note types");
    expect(listSearch.className).toContain("min-h-11");

    // Open Basic -> Design segment -> More style options + ChangeLayoutSheet buttons >= 44px
    await user.click(await screen.findByRole("button", { name: /^Basic/i }));
    await user.click(screen.getByRole("tab", { name: /^Design$/i }));
    const moreStyleBtn = screen.getByRole("button", { name: /More style options/i });
    expect(moreStyleBtn.className).toContain("min-h-11");

    await user.click(screen.getByRole("button", { name: /^Layout/i }));
    await user.click(screen.getByRole("button", { name: /Change layout/i }));
    const layoutSheet = await screen.findByTestId("studio-change-layout-sheet");
    expect(within(layoutSheet).getByRole("button", { name: /^Cancel$/i }).className).toContain(
      "min-h-11",
    );
    expect(within(layoutSheet).getByRole("button", { name: /Apply layout/i }).className).toContain(
      "min-h-11",
    );
    await user.click(within(layoutSheet).getByRole("button", { name: /^Cancel$/i }));

    // Fields segment -> FieldDetailSheet Sort field control & Done button >= 44px
    await user.click(screen.getByRole("tab", { name: /^Fields$/i }));
    await user.click(screen.getByRole("button", { name: /Field details for Front/i }));
    const fieldSheet = await screen.findByTestId("studio-field-detail-sheet");
    const sortCtrl = within(fieldSheet).getByLabelText("Sort field");
    expect(sortCtrl.className).toContain("min-h-11");
    expect(sortCtrl.className).toContain("min-w-11");
    const doneBtn = within(fieldSheet).getByRole("button", { name: /^Done$/i });
    expect(doneBtn.className).toContain("min-h-11");
    expect(doneBtn.className).toContain("min-w-11");
    await user.click(doneBtn);

    // Code segment on phone omits h-full so workspace grows inside phone scroller above SaveBar
    await user.click(screen.getByRole("tab", { name: /^Code$/i }));
    const codeWs = await screen.findByTestId("studio-code-workspace");
    expect(codeWs.className).not.toContain("h-full");

    // Edit code confirm buttons >= 44px below 1024px
    await user.click(within(codeWs).getByRole("button", { name: /Edit code/i }));
    const confirmBtn = await screen.findByRole("button", { name: /Switch to custom code/i });
    expect(confirmBtn.className).toContain("min-h-11");
    await user.click(screen.getByRole("button", { name: /^Cancel$/i }));

    // 768px tablet still keeps >= 44px touch targets (lg: breakpoint, not sm:)
    cleanup();
    setViewportWidth(768);
    renderScreen();
    const switcher = await screen.findByTestId("studio-switcher-trigger");
    expect(switcher.className).toContain("min-h-11");
    const designTab = screen.getByRole("tab", { name: /^Design$/i });
    expect(designTab.className).toContain("min-h-11");
    expect(designTab.className).not.toContain("sm:min-h-8");
    await user.click(screen.getByRole("tab", { name: /^Code$/i }));
    const tabletEditBtn = await screen.findByRole("button", { name: /Edit code/i });
    expect(tabletEditBtn.className).toContain("min-h-11");
    expect(tabletEditBtn.className).not.toContain("sm:min-h-8");
  });

  it("NTR7-A11Y: maintains one h1 per screen, no duplicated Syntax help heading, Escape/focus-return on docked and modal sheets, keyboard card controls, non-empty button names, and reduced-motion hooks", async () => {
    setupMocks();
    const user = userEvent.setup();

    const assertNoEmptyButtons = (root: HTMLElement = document.body) => {
      const buttons = root.querySelectorAll("button");
      for (const btn of Array.from(buttons)) {
        const text = (btn.textContent ?? "").trim();
        const aria = (btn.getAttribute("aria-label") ?? "").trim();
        const title = (btn.getAttribute("title") ?? "").trim();
        const labelledBy = btn.getAttribute("aria-labelledby");
        const labelText = labelledBy
          ? (document.getElementById(labelledBy)?.textContent ?? "").trim()
          : "";
        expect(
          text || aria || title || labelText,
          `Empty accessible name on button: ${btn.outerHTML.slice(0, 140)}`,
        ).not.toBe("");
      }
    };

    // 1. Phone list has strictly 1 h1 ("Note types"), Phone detail switches to 1 h1 ("Basic"), Syntax sheet has 1 Syntax help heading
    setViewportWidth(375);
    const { container } = renderScreen();
    const phoneList = await screen.findByTestId("studio-notetype-list");
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent?.trim()).toBe("Note types");
    assertNoEmptyButtons(container);

    await user.click(within(phoneList).getByRole("button", { name: /^Basic/i }));
    await screen.findByTestId("studio-header");
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent?.trim()).toBe("Basic");

    // Phone segment bar is tablist with aria-selected + ArrowRight keyboard switch
    const segBar = screen.getByRole("tablist", { name: /Card Studio/i });
    const cardTab = within(segBar).getByRole("tab", { name: /^Card$/i });
    expect(cardTab).toHaveAttribute("aria-selected", "true");
    cardTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(within(segBar).getByRole("tab", { name: /^Design$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Code Syntax help sheet on phone renders no duplicate "Syntax help" heading
    await user.click(within(segBar).getByRole("tab", { name: /^Code$/i }));
    const codeWs = await screen.findByTestId("studio-code-workspace");
    await user.click(within(codeWs).getByRole("button", { name: /Syntax help/i }));
    const syntaxSheet = await screen.findByTestId("studio-code-syntax-sheet");
    expect(within(syntaxSheet).getAllByText("Syntax help")).toHaveLength(1);
    assertNoEmptyButtons(container);
    await user.keyboard("{Escape}");

    // 2. Desktop >= 1280: 1 h1, keyboard Flip + Card switcher, reduced motion, docked sheets close on Escape and return focus
    cleanup();
    setViewportWidth(1280);
    renderScreen();
    await screen.findByTestId("studio-header");
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    expect(screen.getByTestId("studio-stage-frame").className).toContain(
      "motion-reduce:transition-none",
    );
    expect(document.querySelector(".keepsake-flip")).toBeNull();

    // Test keyboard Card 2 switcher and Flip button with Space/Enter on Basic
    const card2Btn = screen.getByRole("button", { name: /Card 2/i });
    card2Btn.focus();
    await user.keyboard("{Enter}");
    expect(card2Btn).toHaveAttribute("aria-pressed", "true");
    const flipBtn = screen.getByRole("button", { name: /^Flip$/i });
    flipBtn.focus();
    await user.keyboard(" ");
    expect(screen.getByRole("button", { name: /^Back$/i })).toHaveAttribute("aria-pressed", "true");

    // Docked ChangeLayoutSheet opens, traps/handles Escape, and returns focus to Change layout trigger
    await user.click(screen.getByRole("button", { name: /^Layout/i }));
    const changeLayoutBtn = screen.getByRole("button", { name: /Change layout/i });
    changeLayoutBtn.focus();
    await user.click(changeLayoutBtn);
    await screen.findByTestId("studio-change-layout-sheet");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByTestId("studio-change-layout-sheet")).toBeNull();
    });
    expect(document.activeElement).toBe(changeLayoutBtn);

    // Docked FieldDetailSheet opens, closes on Escape, and returns focus to Field details trigger
    const fieldDetailsBtn = screen.getAllByRole("button", { name: /Field details for/i })[0]!;
    fieldDetailsBtn.focus();
    await user.click(fieldDetailsBtn);
    await screen.findByTestId("studio-field-detail-sheet");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByTestId("studio-field-detail-sheet")).toBeNull();
    });
    expect(document.activeElement).toBe(fieldDetailsBtn);
    assertNoEmptyButtons(document.body);

    // 3. Tablet 768px modal ChangeLayoutSheet + StudioNewNotetypeDialog: Escape closes and returns focus
    cleanup();
    setViewportWidth(768);
    renderScreen();
    await screen.findByTestId("studio-header");
    await user.click(screen.getByRole("tab", { name: /^Design$/i }));
    await user.click(screen.getByRole("button", { name: /^Layout/i }));
    const modalLayoutTrigger = screen.getByRole("button", { name: /Change layout/i });
    modalLayoutTrigger.focus();
    await user.click(modalLayoutTrigger);
    const modalSheet = await screen.findByTestId("studio-change-layout-sheet");
    expect(modalSheet.closest('[role="dialog"]')).toHaveAttribute("aria-modal", "true");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByTestId("studio-change-layout-sheet")).toBeNull();
    });
    expect(document.activeElement).toBe(modalLayoutTrigger);

    // 4. StudioNewNotetypeDialog at >= 1440px opens from pinned list New button, closes on Escape, and returns focus
    cleanup();
    setViewportWidth(1440);
    renderScreen();
    const pinnedList = await screen.findByTestId("studio-notetype-list");
    const newNtBtn = within(pinnedList).getByRole("button", { name: /^New/i });
    newNtBtn.focus();
    await user.click(newNtBtn);
    await screen.findByTestId("studio-new-notetype-dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByTestId("studio-new-notetype-dialog")).toBeNull();
    });
    expect(document.activeElement).toBe(newNtBtn);
  });

  it("NTR7-POLISH: preserves Inspector column geometry on load (0 CLS), distinguishes empty list vs empty search, verifies A2-32/A2-33/A2-37 in Studio, and limits terracotta to interactive signals", async () => {
    setupMocks();
    const user = userEvent.setup();

    // 1. Loading skeleton preserves exact Inspector column widths so CLS = 0 px
    setViewportWidth(1280);
    let resolveDetail: ((detail: NotetypeDetail) => void) | undefined;
    vi.mocked(ipc.getNotetype).mockImplementation(
      () =>
        new Promise<NotetypeDetail>((res) => {
          resolveDetail = res;
        }),
    );
    renderScreen();
    const loadingShell = await screen.findByTestId("studio-loading-shell");
    const loadingInspector = within(loadingShell).getByTestId("studio-loading-inspector");
    expect(loadingInspector.className).toContain("lg:w-[18rem]");
    expect(loadingInspector.className).toContain("min-[1360px]:w-[20rem]");
    expect(loadingInspector.className).toContain("min-[1440px]:w-[23rem]");
    expect(within(loadingShell).getByRole("status")).toHaveTextContent("Loading…");

    await waitFor(() => {
      expect(resolveDetail).toBeDefined();
    });
    resolveDetail!(DETAILS[1]!);
    await screen.findByTestId("studio-header");
    const loadedInspector = screen.getByTestId("studio-inspector");
    expect(loadedInspector.className).toContain("lg:w-[18rem]");
    expect(loadedInspector.className).toContain("min-[1360px]:w-[20rem]");
    expect(loadedInspector.className).toContain("min-[1440px]:w-[23rem]");

    // 2. Empty list vs unmatched search in StudioListPane
    cleanup();
    const sampleItem = {
      id: "1",
      name: "Basic",
      group: "builtin" as const,
      kind: 0 as const,
      isImageOcclusion: false,
      editorMode: "design" as const,
      noteCount: 15,
      usedInDecks: 3,
      preset: null,
      templates: [],
      css: "",
      fields: [],
      sampleNotes: [],
      problems: [],
    };
    const { rerender } = render(
      <StudioListPane
        items={[]}
        selectedId=""
        searchQuery=""
        onSearchChange={() => {}}
        onSelect={() => {}}
        onOpenNew={() => {}}
      />,
    );
    expect(screen.getByText("Select a note type")).toBeInTheDocument();
    expect(screen.queryByText("No note types match your search.")).toBeNull();
    expect(screen.queryAllByTestId("studio-group-heading")).toHaveLength(0);

    rerender(
      <StudioListPane
        items={[sampleItem]}
        selectedId="1"
        searchQuery="zzzzzz"
        onSearchChange={() => {}}
        onSelect={() => {}}
        onOpenNew={() => {}}
      />,
    );
    expect(screen.getByText("No note types match your search.")).toBeInTheDocument();

    // 3. A2-33: Cloze with 0 notes uses Sample {{c1::...}} text rather than (Text) in Code preview
    cleanup();
    setupMocks();
    const clozeSummary: NotetypeSummary = {
      id: 9,
      name: "Zero Cloze",
      kind: 1n,
      field_names: ["Text", "Extra"],
      note_count: 0,
      deck_count: 0,
      origin: "builtin",
    };
    const clozeDetail: NotetypeDetail = {
      id: 9,
      name: "Zero Cloze",
      kind: 1n,
      sort_field: 0n,
      fields: [
        {
          ord: 0n,
          name: "Text",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
        {
          ord: 1n,
          name: "Extra",
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      templates: [
        {
          ord: 0n,
          name: "Cloze",
          qfmt: "{{cloze:Text}}",
          afmt: "{{cloze:Text}}<br>{{Extra}}",
        },
      ],
      css: ".card {}",
      preset: null,
    };
    vi.mocked(ipc.listNotetypes).mockResolvedValue([clozeSummary, ...SUMMARIES]);
    vi.mocked(ipc.getNotetype).mockImplementation(async (id) =>
      id === 9 ? clozeDetail : DETAILS[id]!,
    );
    window.history.replaceState(null, "", "/notetypes?id=9");
    renderScreen();
    await screen.findByTestId("studio-header");

    // 4. A2-33 & single terracotta signal: Code tab uses Sample {{c1::Text}}, static Code icons avoid text-primary
    await user.click(screen.getByRole("tab", { name: /^Code$/i }));
    const codeWs = await screen.findByTestId("studio-code-workspace");
    await waitFor(() => {
      const sampleCalls = vi.mocked(ipc.previewTemplate).mock.calls.map((c) => c[2] ?? []);
      expect(sampleCalls.some((fields) => fields[0]?.includes("Sample {{c1::Text}}"))).toBe(true);
      expect(sampleCalls.some((fields) => fields[0] === "(Text)")).toBe(false);
    });
    const problemsSection = within(codeWs).getByTestId("studio-code-problems");
    expect(problemsSection.querySelector("svg")?.getAttribute("class") ?? "").not.toContain(
      "text-primary",
    );
    const syntaxHeader = within(codeWs).getByText("Syntax help").closest("div");
    expect(syntaxHeader?.querySelector("svg")?.getAttribute("class") ?? "").not.toContain(
      "text-primary",
    );

    // 5. A2-37: inline Add field never creates "New Field" on empty submit
    await user.click(screen.getByRole("tab", { name: /^Design$/i }));
    await user.click(screen.getByRole("button", { name: /^Add field$/i }));
    expect(ipc.addField).not.toHaveBeenCalled();
  });
});
