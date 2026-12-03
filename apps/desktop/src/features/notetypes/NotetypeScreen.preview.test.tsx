import { clearMocks } from "@tauri-apps/api/mocks";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ipc } from "@/lib/ipc";
import { installPreviewMocks } from "@/dev/previewMocks";
import { mockNotetypeDetails, mockNotetypeSummaries } from "@/dev/mocks/notetypes";
import { mediaMocks } from "@/dev/mocks/media";
import { NotetypeScreen } from "./NotetypeScreen";

vi.mock("@/lib/motion", async (orig) => ({
  ...(await orig<typeof import("@/lib/motion")>()),
  useReducedMotion: () => true,
}));

vi.mock("@/components/CardFace", () => ({
  CardFace: ({
    className,
    style,
    night,
  }: {
    className?: string;
    style?: React.CSSProperties;
    night?: boolean;
  }) => (
    <div className={`${night ? "dark" : "light"} ${className ?? ""}`} style={style}>
      <iframe title="Card preview" sandbox="allow-scripts" />
    </div>
  ),
}));

beforeAll(() => {
  document.elementFromPoint = () => null;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

describe("NotetypeScreen in preview mode (NT2-PREVIEW)", () => {
  afterEach(() => {
    cleanup();
    clearMocks();
    window.history.replaceState(null, "", "/notetypes");
  });

  it("renders note types including Cloze and a Media type and supports field mutations in preview.html", async () => {
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1440,
    });
    installPreviewMocks();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <NotetypeScreen />
      </QueryClientProvider>,
    );

    // Grouped list rail loads summaries including Cloze and Media Card
    const list = await screen.findByTestId("studio-notetype-list");
    await waitFor(() => {
      expect(within(list).getByRole("button", { name: /^Cloze.*10 notes/i })).toBeInTheDocument();
      expect(within(list).getByRole("button", { name: /Media Card/i })).toBeInTheDocument();
    });

    // New note type wizard opens from the single labelled trigger in the list rail header
    fireEvent.click(within(list).getByRole("button", { name: /new note type/i }));
    const wizard = await screen.findByTestId("studio-new-notetype-dialog");
    expect(within(wizard).getByRole("radio", { name: /Cloze deletion/i })).toBeInTheDocument();
    fireEvent.click(within(wizard).getByRole("button", { name: /close/i }));

    // Select Cloze note type (Fields section sits in Inspector under Design tab)
    fireEvent.click(within(list).getByRole("button", { name: /^Cloze.*10 notes/i }));
    await waitFor(() => {
      expect(
        within(screen.getByTestId("studio-header")).getByRole("heading", { level: 1 }),
      ).toHaveTextContent("Cloze");
    });
    const findFieldRow = (section: HTMLElement, fieldName: string) =>
      within(section)
        .getByRole("button", { name: new RegExp(`Field details for ${fieldName}$`, "i") })
        .closest("[data-field-row-ord]") as HTMLElement;

    const clozeFields = screen.getByTestId("studio-fields-section");
    const textRow = findFieldRow(clozeFields, "Text");
    expect(
      within(textRow.querySelector("[data-field-badges]")!).getByText("Both"),
    ).toBeInTheDocument();

    // Select Media note type and verify Audio / Image / Video / Unused badges
    fireEvent.click(
      within(screen.getByTestId("studio-notetype-list")).getByRole("button", {
        name: /Media Card/i,
      }),
    );
    await waitFor(() => {
      expect(
        within(screen.getByTestId("studio-header")).getByRole("heading", { level: 1 }),
      ).toHaveTextContent("Media Card (Sub2SRS)");
    });
    const mediaFields = screen.getByTestId("studio-fields-section");
    const audioBadges = findFieldRow(mediaFields, "Audio").querySelector(
      "[data-field-badges]",
    ) as HTMLElement;
    expect(within(audioBadges).getByText("Audio")).toBeInTheDocument();

    const snapshotBadges = findFieldRow(mediaFields, "Snapshot").querySelector(
      "[data-field-badges]",
    ) as HTMLElement;
    expect(within(snapshotBadges).getByText("Image")).toBeInTheDocument();

    const videoBadges = findFieldRow(mediaFields, "Video").querySelector(
      "[data-field-badges]",
    ) as HTMLElement;
    expect(within(videoBadges).getByText("Video")).toBeInTheDocument();

    const notesBadges = findFieldRow(mediaFields, "Notes").querySelector(
      "[data-field-badges]",
    ) as HTMLElement;
    expect(within(notesBadges).getByText("Unused")).toBeInTheDocument();

    // Reorder first field down via keyboard ArrowDown on drag handle
    const firstHandle = within(mediaFields).getByRole("button", {
      name: /drag to reorder expression/i,
    });
    fireEvent.keyDown(firstHandle, { key: "ArrowDown" });
    await waitFor(() => {
      const rows = Array.from(
        screen.getByTestId("studio-fields-section").querySelectorAll("[data-field-row-ord]"),
      );
      expect(rows[0]).toHaveTextContent(/Audio/);
    });

    // Delete field via FieldDetailSheet triggers check_field_remove and opens confirmation naming the field
    fireEvent.click(
      within(screen.getByTestId("studio-fields-section")).getByRole("button", {
        name: "Field details for Audio",
      }),
    );
    const audioSheet = await screen.findByTestId("studio-field-detail-sheet");
    fireEvent.click(within(audioSheet).getByRole("button", { name: /delete field/i }));
    const confirmDialog = await screen.findByRole("alertdialog");
    expect(within(confirmDialog).getByText(/Delete field "Audio"\?/i)).toBeInTheDocument();
  });

  it("NTR3-REV-3: provides >=3 realistic matching notes for every mock note type incl. Arabic, cloze, audio, and valid mock media", async () => {
    installPreviewMocks();
    const mediaPage = mediaMocks.list_media_library({
      search: "",
      offset: 0,
      limit: 100,
    }) as { items: Array<{ filename: string }> };
    const mediaFilenames = new Set(mediaPage.items.map((m) => m.filename));
    const allJoinedValues: string[] = [];

    for (const summary of mockNotetypeSummaries) {
      const escaped = summary.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const rows = await ipc.searchNoteRows(`note:"${escaped}"`, 0, "sort_field", true, 20);
      expect(rows.length).toBeGreaterThanOrEqual(3);

      const expectedFieldNames = mockNotetypeDetails[summary.id]!.fields.map((f) => f.name);
      for (const row of rows.slice(0, 3)) {
        const note = await ipc.getNote(row.note_id);
        expect(note).not.toBeNull();
        expect(note!.fields.map((f) => f.name)).toEqual(expectedFieldNames);
        for (const f of note!.fields) {
          allJoinedValues.push(f.value);
          const soundMatches = f.value.matchAll(/\[sound:([^\]]+)\]/g);
          for (const sm of soundMatches) {
            expect(mediaFilenames.has(sm[1]!)).toBe(true);
          }
          const imgMatches = f.value.matchAll(/src=["']([^"']+)["']/g);
          for (const im of imgMatches) {
            expect(mediaFilenames.has(im[1]!)).toBe(true);
          }
        }
      }
    }

    const joined = allJoinedValues.join("\n");
    expect(/[\u0600-\u06FF]/.test(joined)).toBe(true);
    expect(joined).toContain("{{c1::");
    expect(joined).toContain("[sound:");
    expect(joined).toMatch(/<img[^>]+src=["'][^"']+["']/);

    // Selecting Vocabulary in preview renders a real Arabic word rather than "(Word)"
    const vocabPreview = await ipc.previewTemplate(5, 0, []);
    expect(vocabPreview.question).toContain("(Word)"); // direct placeholder call still works
    const vocabRows = await ipc.searchNoteRows(
      'note:"Vocabulary (Imported)"',
      0,
      "sort_field",
      true,
      20,
    );
    const vocabNote = await ipc.getNote(vocabRows[0]!.note_id);
    const vocabRealPreview = await ipc.previewTemplate(
      5,
      0,
      vocabNote!.fields.map((f) => f.value),
      undefined,
      undefined,
    );
    expect(vocabRealPreview.question).not.toContain("(Word)");
    expect(/[\u0600-\u06FF]/.test(vocabRealPreview.question)).toBe(true);
  });
});
