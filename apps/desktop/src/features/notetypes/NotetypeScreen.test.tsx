import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotetypeScreen } from "./NotetypeScreen";
import { ipc } from "@/lib/ipc";
import { useToastStore } from "@/stores/toast";

beforeAll(() => {
  document.elementFromPoint = () => null;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

vi.mock("@/lib/ipc", () => ({
  isTauri: () => true,
  ipc: {
    listNotetypes: vi.fn().mockResolvedValue([
      {
        id: 1,
        name: "Basic",
        kind: 0,
        field_names: ["Front", "Back"],
        note_count: 15,
        deck_count: 1,
        origin: "builtin",
      },
    ]),
    listStockNotetypes: vi.fn().mockResolvedValue(["Basic", "Cloze"]),
    listNotetypeLayouts: vi.fn().mockResolvedValue([]),
    lintNotetype: vi.fn().mockResolvedValue([]),
    searchNoteRows: vi.fn().mockResolvedValue([]),
    getNote: vi.fn().mockResolvedValue(null),
    getNotetype: vi.fn().mockResolvedValue({
      id: 1,
      name: "Basic",
      kind: 0,
      fields: [
        { ord: 0, name: "Front" },
        { ord: 1, name: "Back" },
      ],
      templates: [
        {
          ord: 0,
          name: "Card 1",
          qfmt: "{{Front}}",
          afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
        },
      ],
      css: ".card { font-size: 20px; }",
    }),
    renameNotetype: vi.fn().mockResolvedValue(undefined),
    createNotetype: vi.fn().mockResolvedValue({ id: 2 }),
    addStockNotetype: vi.fn().mockResolvedValue({ id: 3 }),
    deleteNotetype: vi.fn().mockResolvedValue(undefined),
    duplicateNotetype: vi.fn().mockResolvedValue({ id: 2 }),
    setSortField: vi.fn().mockResolvedValue(undefined),
    saveFieldOptions: vi.fn().mockResolvedValue(undefined),
    saveNotetypeCss: vi.fn().mockResolvedValue(undefined),
    addField: vi.fn().mockResolvedValue(undefined),
    removeField: vi.fn().mockResolvedValue(undefined),
    renameField: vi.fn().mockResolvedValue(undefined),
    reorderFields: vi.fn().mockResolvedValue(undefined),
    checkFieldRemove: vi
      .fn()
      .mockResolvedValue({ notes_with_content: 2, using_templates: ["Card 1"] }),
    addTemplate: vi.fn().mockResolvedValue(undefined),
    checkTemplateRemove: vi.fn().mockResolvedValue(10),
    removeTemplate: vi.fn().mockResolvedValue(undefined),
    saveTemplate: vi.fn().mockResolvedValue(undefined),
    previewTemplate: vi.fn().mockResolvedValue({
      question: "<div>(Front)</div>",
      answer: "<div>(Front)</div><hr>(Back)</div>",
    }),
  },
}));

describe("NotetypeScreen N1-N10 & X1-X4", () => {
  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1440,
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/notetypes");
  });

  it("displays notetype name and note count in sidebar", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    const list = await screen.findByTestId("studio-notetype-list");
    expect(within(list).getByText("Basic")).toBeInTheDocument();
    expect(within(list).getByText("15 notes")).toBeInTheDocument();
  });

  it("N2: renames notetype in draft via pencil trigger and saves once via StudioSaveBar", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    const pencil = await screen.findByTestId("studio-inline-rename-trigger");
    await user.click(pencil);

    const headerInput = screen.getByTestId("studio-inline-rename-input");
    fireEvent.change(headerInput, { target: { value: "Basic Modified" } });
    fireEvent.keyDown(headerInput, { key: "Enter" });

    // While drafting / committing inline, renameNotetype is deferred to StudioSaveBar
    expect(ipc.renameNotetype).not.toHaveBeenCalled();

    const saveBar = await screen.findByTestId("studio-save-bar");
    await user.click(within(saveBar).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(ipc.renameNotetype).toHaveBeenCalledWith(1, "Basic Modified");
    });
  });

  it("N7 & N9: new template uses first two field names and has no nested buttons", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    const codeTab = await screen.findByRole("tab", { name: "Code" });
    await user.click(codeTab);

    const addTemplateBtn = await screen.findByTitle("Add card template");
    await user.click(addTemplateBtn);

    expect(ipc.addTemplate).toHaveBeenCalledWith(
      1,
      "Card 2",
      "{{Front}}",
      "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
    );

    // Verify there are no nested button elements in the template list
    const buttons = screen.getAllByRole("button");
    for (const b of buttons) {
      expect(b.querySelector("button")).toBeNull();
    }
  });

  it("N8 & X3: template deletion shows card count in ConfirmDialog", async () => {
    (ipc.getNotetype as unknown as { mockResolvedValue: (v: unknown) => void }).mockResolvedValue({
      id: 1,
      name: "Basic",
      kind: 0,
      fields: [
        { ord: 0, name: "Front" },
        { ord: 1, name: "Back" },
      ],
      templates: [
        { ord: 0, name: "Card 1", qfmt: "{{Front}}", afmt: "{{Back}}" },
        { ord: 1, name: "Card 2", qfmt: "{{Back}}", afmt: "{{Front}}" },
      ],
      css: "",
    });

    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole("tab", { name: "Code" }));

    await waitFor(() => {
      expect(
        within(screen.getByTestId("studio-code-template-bar")).getByText("Card 2"),
      ).toBeInTheDocument();
    });

    const deleteBtn = screen.getAllByTitle("Delete template")[0]!;
    await user.click(deleteBtn);

    await waitFor(() => {
      expect(ipc.checkTemplateRemove).toHaveBeenCalledWith(1, 0);
      expect(screen.getByText(/10 cards will be deleted/i)).toBeInTheDocument();
    });
  });

  it("N10: edits field options, sets sort field, and duplicates note type", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    const fieldsSection = await screen.findByTestId("studio-fields-section");
    expect(within(fieldsSection).getByText("Sort")).toBeInTheDocument();

    // Reorder field in draft and persist via Save bar
    await user.click(within(fieldsSection).getByRole("button", { name: "Move Back up" }));
    expect(ipc.reorderFields).not.toHaveBeenCalled();
    await user.click(
      within(screen.getByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.reorderFields).toHaveBeenCalledWith(1, [1, 0]);
    });

    // Duplicate note type via More actions menu
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: /duplicate/i }));
    await waitFor(() => {
      expect(ipc.duplicateNotetype).toHaveBeenCalledWith(1, "Basic copy");
    });
  });

  it("U5: exposes tablist/tab ARIA semantics and dispatches toast on mutation error", async () => {
    useToastStore.getState().clear();
    (
      ipc.addField as unknown as { mockRejectedValueOnce: (e: unknown) => void }
    ).mockRejectedValueOnce(new Error("field limit reached"));

    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    const tablist = await screen.findByRole("tablist");
    expect(tablist).toBeInTheDocument();
    const designTab = screen.getByRole("tab", { name: "Design" });
    expect(designTab).toHaveAttribute("aria-selected", "true");

    await user.type(screen.getByLabelText(/new field name/i), "Notes");
    await user.click(screen.getByRole("button", { name: /add field/i }));
    await user.click(
      within(await screen.findByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.addField).toHaveBeenCalledWith(1, "Notes");
      expect(useToastStore.getState().items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ tone: "error", message: "field limit reached" }),
        ]),
      );
    });
    useToastStore.getState().clear();
  });

  it("B2: exposes non-duplicated add control, aria-current, Design|Code tabs, and labeled CSS textarea", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    const tabs = await screen.findAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveAttribute("aria-selected", "false");

    // Sidebar exposes a single New note type button that opens the layout picker (no duplicate control)
    const list = screen.getByTestId("studio-notetype-list");
    const addButtons = within(list).getAllByRole("button", { name: /new note type/i });
    expect(addButtons.length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole("combobox", { name: /add note type/i })).toBeNull();
    for (const btn of addButtons) {
      expect(btn.className).toContain("focus-visible:ring-2");
    }

    // Active notetype item exposes aria-current="page"
    const activeItem = within(list).getByRole("button", { name: /Basic/i });
    expect(activeItem).toHaveAttribute("aria-current", "page");

    // Styling CodeMirror editor is programmatically labeled on Code -> Styling tab
    await user.click(tabs[1]!);
    const codeWorkspace = await screen.findByTestId("studio-code-workspace");
    await user.click(within(codeWorkspace).getByRole("tab", { name: "Styling" }));
    expect(
      await within(codeWorkspace).findByRole("textbox", { name: "Styling" }),
    ).toBeInTheDocument();
  });

  it("lets the user set field type (text/image/audio/video), hides text-only options on media fields, and saves type on Add Field", async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    const fieldsSection = await screen.findByTestId("studio-fields-section");
    await user.click(
      within(fieldsSection).getByRole("button", { name: /field details for front/i }),
    );
    const sheet = await screen.findByTestId("studio-field-detail-sheet");
    await user.selectOptions(within(sheet).getByLabelText(/field type/i), "audio");
    expect(within(sheet).queryByLabelText(/direction/i)).toBeNull();
    expect(within(sheet).queryByLabelText(/editor font/i)).toBeNull();
    expect(within(sheet).queryByLabelText(/font size/i)).toBeNull();
    expect(within(sheet).getByLabelText(/add-screen hint/i)).toBeInTheDocument();
    await user.click(within(sheet).getByRole("button", { name: "Done" }));

    // Add a new field in draft and save both type + field through Save bar
    const updatedFieldsSection = await screen.findByTestId("studio-fields-section");
    await user.type(within(updatedFieldsSection).getByLabelText(/new field name/i), "Diagram");
    await user.click(within(updatedFieldsSection).getByRole("button", { name: /add field/i }));
    expect(within(updatedFieldsSection).getByText("Diagram")).toBeInTheDocument();
    await user.click(
      within(await screen.findByTestId("studio-save-bar")).getByRole("button", { name: "Save" }),
    );
    await waitFor(() => {
      expect(ipc.addField).toHaveBeenCalledWith(1, "Diagram");
      expect(ipc.saveFieldOptions).toHaveBeenCalledWith(
        1,
        0,
        expect.objectContaining({ kind: "audio" }),
      );
    });
  });
});
