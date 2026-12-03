import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeckConfig, DeckSummary, NoteDetail, StudyCardDto } from "@bibalak/ipc-types";
import { DeckOptionsDialog } from "@/components/DeckOptionsDialog";
import { NoteEditorPanel } from "@/features/browse/NoteEditorPanel";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { StudySessionScreen } from "@/features/study/StudySessionScreen";
import { setLocale } from "@/lib/i18n";
import * as ipc from "@/lib/ipc";
import { DECK_CONFIG_DEFAULTS } from "@/lib/schedulingConstants";

vi.mock("@/lib/platform", () => ({
  platform: {
    isAvailable: () => true,
    invoke: vi.fn(),
    listen: vi.fn(() => () => {}),
    updater: { isPortable: vi.fn().mockResolvedValue(false) },
  },
}));

vi.mock("@tanstack/react-router", () => ({
  useParams: () => ({ deckId: 10 }),
  useNavigate: () => vi.fn(),
}));

function makeStudyCard(overrides: Partial<StudyCardDto> = {}): StudyCardDto {
  return {
    card_id: 1001,
    note_id: 2001,
    deck_id: 10,
    question: '<p>Look <img src="https://example.com/card.png" alt="remote"></p>',
    answer: "<p>Answer</p>",
    again: "1m",
    hard: "6m",
    good: "10m",
    easy: "4d",
    new_count: 1,
    learning_count: 0,
    review_count: 0,
    card_phase: "new",
    algorithm: "fsrs",
    css: "",
    flag: 0,
    ...overrides,
  };
}

function makeDeck(overrides: Partial<DeckSummary> = {}): DeckSummary {
  return {
    id: 10,
    name: "Imported Deck",
    parent_id: null,
    new_count: 1,
    learning_count: 0,
    review_count: 0,
    is_filtered: false,
    collapsed: false,
    ...overrides,
  };
}

const baseDeckConfig: DeckConfig = {
  deck_id: 10,
  config_id: 10,
  ...DECK_CONFIG_DEFAULTS,
};

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe("SRI-ASK remote images prompt, Deck options (Advanced), and Settings → Privacy", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setLocale("en");
    vi.restoreAllMocks();
    vi.spyOn(ipc.ipc, "aiGetConfig").mockResolvedValue(null as never);
    vi.spyOn(ipc.ipc, "getGameState").mockResolvedValue(null as never);
    vi.spyOn(ipc.ipc, "getGameDepthState").mockResolvedValue(null as never);
    vi.spyOn(ipc.ipc, "getMotivationState").mockResolvedValue(null as never);
    vi.spyOn(ipc.ipc, "progressSummary").mockResolvedValue(null as never);
    vi.spyOn(ipc.ipc, "undoStatus").mockResolvedValue(null);
    vi.spyOn(ipc.ipc, "appInfo").mockResolvedValue({
      version: "1.1.1",
      tauri_version: "2.0.0",
      media_dir: "",
    } as never);
    vi.spyOn(ipc.ipc, "listBackups").mockResolvedValue([]);
    vi.spyOn(ipc.ipc, "listPlugins").mockResolvedValue([]);
    vi.spyOn(ipc.ipc, "legacyMediaPending").mockResolvedValue(false);
    vi.spyOn(ipc.ipc, "getQuickAddConfig").mockResolvedValue({
      enabled: false,
      shortcut: "Ctrl+Shift+A",
      last_deck_id: null,
      last_notetype_id: null,
    });
  });

  it("shows quiet banner above study card when deck has not been asked and updates CSP when allowed", async () => {
    const user = userEvent.setup();
    let decks: DeckSummary[] = [makeDeck()];
    vi.spyOn(ipc.ipc, "listDecks").mockImplementation(async () => decks);
    vi.spyOn(ipc.ipc, "getCollectionPrefs").mockResolvedValue({
      rollover_hour: 4,
      remote_images_policy: "ask",
    });
    vi.spyOn(ipc.ipc, "getNextCard").mockResolvedValue(makeStudyCard());
    const setSpy = vi
      .spyOn(ipc.ipc, "setDeckRemoteImages")
      .mockImplementation(async (id, allow) => {
        decks = decks.map((d) =>
          d.id === id
            ? {
                ...d,
                remote_images: allow ?? undefined,
                effective_remote_images: allow ?? undefined,
              }
            : d,
        );
      });

    render(
      <QueryClientProvider client={makeQc()}>
        <StudySessionScreen />
      </QueryClientProvider>,
    );

    const banner = await screen.findByText(
      "This deck has images from the internet. Loading them lets that site see your IP address.",
    );
    expect(banner.closest('[role="dialog"]')).toBeNull();

    const frameBefore = await waitFor(() => {
      const f = document.querySelector("iframe");
      if (!f) throw new Error("iframe missing");
      return f;
    });
    expect(frameBefore.getAttribute("srcdoc")).not.toMatch(/img-src[^;]*\bhttps:/);

    await user.click(screen.getByRole("button", { name: "Allow for this deck" }));
    await waitFor(() => {
      expect(setSpy).toHaveBeenCalledWith(10, true);
    });
    await waitFor(() => {
      expect(
        screen.queryByText(
          "This deck has images from the internet. Loading them lets that site see your IP address.",
        ),
      ).not.toBeInTheDocument();
    });
    await waitFor(() => {
      const f = document.querySelector("iframe");
      expect(f?.getAttribute("srcdoc")).toMatch(/img-src[^;]*\bhttps:/);
    });
  });

  it("keeps blocked and hides banner when Keep blocked is clicked, and suppresses banner under Always block", async () => {
    const user = userEvent.setup();
    let decks: DeckSummary[] = [makeDeck({ id: 10, effective_remote_images: undefined })];
    vi.spyOn(ipc.ipc, "listDecks").mockImplementation(async () => decks);
    const prefsSpy = vi.spyOn(ipc.ipc, "getCollectionPrefs").mockResolvedValue({
      rollover_hour: 4,
      remote_images_policy: "ask",
    });
    vi.spyOn(ipc.ipc, "getNextCard").mockResolvedValue(makeStudyCard());
    const setSpy = vi
      .spyOn(ipc.ipc, "setDeckRemoteImages")
      .mockImplementation(async (id, allow) => {
        decks = decks.map((d) =>
          d.id === id
            ? {
                ...d,
                remote_images: allow ?? undefined,
                effective_remote_images: allow ?? undefined,
              }
            : d,
        );
      });

    const { unmount } = render(
      <QueryClientProvider client={makeQc()}>
        <StudySessionScreen />
      </QueryClientProvider>,
    );

    await screen.findByText(
      "This deck has images from the internet. Loading them lets that site see your IP address.",
    );
    await user.click(screen.getByRole("button", { name: "Keep blocked" }));
    await waitFor(() => {
      expect(setSpy).toHaveBeenCalledWith(10, false);
    });
    await waitFor(() => {
      expect(
        screen.queryByText(
          "This deck has images from the internet. Loading them lets that site see your IP address.",
        ),
      ).not.toBeInTheDocument();
    });
    unmount();

    // Even if deck was allowed, global "always_block" suppresses both banner and loading.
    decks = [makeDeck({ id: 10, remote_images: true, effective_remote_images: true })];
    prefsSpy.mockResolvedValue({ rollover_hour: 4, remote_images_policy: "always_block" });
    render(
      <QueryClientProvider client={makeQc()}>
        <StudySessionScreen />
      </QueryClientProvider>,
    );
    const frame = await waitFor(() => {
      const f = document.querySelector("iframe");
      if (!f) throw new Error("iframe missing");
      return f;
    });
    expect(frame.getAttribute("srcdoc")).not.toMatch(/img-src[^;]*\bhttps:/);
    expect(
      screen.queryByText(
        "This deck has images from the internet. Loading them lets that site see your IP address.",
      ),
    ).not.toBeInTheDocument();
  });

  it("shows banner in Browse NoteEditorPanel when note has remote image and deck has not been asked", async () => {
    const note: NoteDetail = {
      note_id: 55,
      deck_id: 10,
      notetype_name: "Basic",
      fields: [
        {
          name: "Front",
          value: '<img src="https://example.com/editor.png">',
          options: { direction: "auto", font: "", size: 0, description: "" },
        },
      ],
      tags: [],
    };
    vi.spyOn(ipc.ipc, "getNote").mockResolvedValue(note);
    vi.spyOn(ipc.ipc, "listDecks").mockResolvedValue([makeDeck()]);
    vi.spyOn(ipc.ipc, "getCollectionPrefs").mockResolvedValue({
      rollover_hour: 4,
      remote_images_policy: "ask",
    });

    const { container } = render(
      <QueryClientProvider client={makeQc()}>
        <NoteEditorPanel noteId={55} onSaved={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText(
        "This deck has images from the internet. Loading them lets that site see your IP address.",
      ),
    ).toBeInTheDocument();
    expect(container.querySelector('img[src*="example.com"]')).toBeNull();
  });

  it("shows remote images choice in DeckOptionsDialog (Advanced) and saves via setDeckRemoteImages", async () => {
    const user = userEvent.setup();
    vi.spyOn(ipc.ipc, "getDeckConfig").mockResolvedValue(baseDeckConfig);
    vi.spyOn(ipc.ipc, "setDeckConfig").mockResolvedValue();
    vi.spyOn(ipc.ipc, "getTodayExtraNew").mockResolvedValue(0);
    vi.spyOn(ipc.ipc, "listDecks").mockResolvedValue([makeDeck()]);
    vi.spyOn(ipc.ipc, "simulateWorkload").mockResolvedValue({
      days: [],
      total_current_reviews: 0,
      total_proposed_reviews: 0,
      avg_daily_minutes_current: 0,
      avg_daily_minutes_proposed: 0,
    });
    const setRemoteSpy = vi.spyOn(ipc.ipc, "setDeckRemoteImages").mockResolvedValue();

    render(
      <QueryClientProvider client={makeQc()}>
        <DeckOptionsDialog
          deckId={10}
          deckName="Imported Deck"
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole("button", { name: /Advanced/i }));
    expect(screen.getByText("This deck only")).toBeInTheDocument();
    const group = screen.getByRole("radiogroup", { name: /Remote internet images/i });
    await user.click(within(group).getByRole("radio", { name: /Allow for this deck/i }));
    await user.click(screen.getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(setRemoteSpy).toHaveBeenCalledWith(10, true);
    });
  });

  it("provides Ask / Always block setting in Settings → Privacy", async () => {
    const user = userEvent.setup();
    vi.spyOn(ipc.ipc, "getCollectionPrefs").mockResolvedValue({
      rollover_hour: 4,
      remote_images_policy: "ask",
    });
    const setPrefsSpy = vi.spyOn(ipc.ipc, "setCollectionPrefs").mockResolvedValue();

    render(
      <QueryClientProvider client={makeQc()}>
        <SettingsScreen />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("tab", { name: "Privacy" }));
    const group = await screen.findByRole("radiogroup", { name: /Remote images/i });
    expect(within(group).getByRole("radio", { name: /Ask per deck/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await user.click(within(group).getByRole("radio", { name: /Always block/i }));

    await waitFor(() => {
      expect(setPrefsSpy).toHaveBeenCalledWith({
        rollover_hour: 4,
        remote_images_policy: "always_block",
      });
    });
  });
});
