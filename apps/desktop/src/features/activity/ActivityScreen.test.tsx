import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as ipcModule from "@/lib/ipc";
import { setLocale } from "@/lib/i18n";
import { useToastStore } from "@/stores/toast";
import { ActivityScreen } from "./ActivityScreen";

vi.mock("@/lib/platform", () => ({
  platform: {
    isAvailable: () => true,
    invoke: vi.fn(),
  },
}));

describe("ActivityScreen (F4)", () => {
  afterEach(() => {
    setLocale("en");
    useToastStore.getState().clear();
    vi.restoreAllMocks();
  });

  it("renders newest-first undo history paged 20 per page, enables Undo on top undoable item, and paginates", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const historySpy = vi
      .spyOn(ipcModule.ipc, "undoHistory")
      .mockImplementation(async (page = 0) => ({
        page,
        page_size: 20,
        total: 22,
        items:
          page === 0
            ? Array.from({ length: 20 }, (_, idx) => ({
                id: 200 - idx,
                action:
                  idx === 0
                    ? { kind: "reset-deck-progress", name: "Biology", count: 5 }
                    : { kind: "create-deck", name: `Deck ${idx}` },
                created_at_ms: 1_700_000_100_000 - idx * 60_000,
                can_undo: idx === 0,
                status: idx === 0 ? "undoable" : "blocked-by-newer",
                is_session_only: false,
              }))
            : [
                {
                  id: 2,
                  action: { kind: "delete-deck", name: "Old Deck 1" },
                  created_at_ms: 1_700_000_000_000,
                  can_undo: false,
                  status: "blocked-by-newer",
                  is_session_only: false,
                },
                {
                  id: 1,
                  action: { kind: "answer-card" },
                  created_at_ms: 1_699_999_900_000,
                  can_undo: false,
                  status: "blocked-by-newer",
                  is_session_only: false,
                },
              ],
      }));
    const undoSpy = vi.spyOn(ipcModule.ipc, "undo").mockResolvedValue({
      kind: "reset-deck-progress",
      name: "Biology",
      count: 5,
    } as never);

    render(
      <QueryClientProvider client={queryClient}>
        <ActivityScreen />
      </QueryClientProvider>,
    );

    const list = await screen.findByTestId("activity-list");
    const rows = within(list).getAllByTestId("activity-row");
    expect(rows).toHaveLength(20);
    expect(rows[0]).toHaveTextContent(/Reset progress for "Biology"/i);
    expect(within(rows[0]).getByRole("button", { name: /^Undo$/i })).toBeEnabled();
    expect(within(rows[1]).queryByRole("button", { name: /^Undo$/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("activity-pagination")).toHaveTextContent(/22 total/i);

    // Pagination Next -> fetches page 1 with remaining 2 items
    await user.click(screen.getByRole("button", { name: /Next/i }));
    await waitFor(() => expect(historySpy).toHaveBeenCalledWith(1));
    const page2Rows = await within(screen.getByTestId("activity-list")).findAllByTestId(
      "activity-row",
    );
    expect(page2Rows).toHaveLength(2);
    expect(page2Rows[0]).toHaveTextContent(/Delete deck "Old Deck 1"/i);

    // Go back to page 0 and click Undo on newest item (passes entry id)
    await user.click(screen.getByRole("button", { name: /Previous/i }));
    const undoTopBtn = await screen.findByRole("button", { name: /^Undo$/i });
    await user.click(undoTopBtn);
    await waitFor(() => expect(undoSpy).toHaveBeenCalledWith(200));
  });

  it("renders session-only badges and 'can't undo: changed since' for stale entries", async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const historySpy = vi.spyOn(ipcModule.ipc, "undoHistory").mockResolvedValue({
      page: 0,
      page_size: 20,
      total: 3,
      items: [
        {
          id: 30,
          action: { kind: "answer-card" },
          created_at_ms: 1_700_000_300_000,
          can_undo: false,
          status: "stale",
          is_session_only: false,
        },
        {
          id: -1,
          action: { kind: "log-habit", title: "Read 10 pages" },
          created_at_ms: 1_700_000_200_000,
          can_undo: true,
          status: "undoable",
          is_session_only: true,
        },
        {
          id: 28,
          action: { kind: "create-deck", name: "Physics" },
          created_at_ms: 1_700_000_100_000,
          can_undo: false,
          status: "blocked-by-newer",
          is_session_only: false,
        },
      ],
    });
    const undoSpy = vi.spyOn(ipcModule.ipc, "undo").mockRejectedValue({
      kind: "undo-conflict",
      message: "raw backend conflict",
    });

    render(
      <QueryClientProvider client={queryClient}>
        <ActivityScreen />
      </QueryClientProvider>,
    );

    const rows = await within(await screen.findByTestId("activity-list")).findAllByTestId(
      "activity-row",
    );
    expect(rows).toHaveLength(3);

    // Row 0 is stale: no Undo button, shows explicit changed-since status
    expect(within(rows[0]).queryByRole("button", { name: /^Undo$/i })).not.toBeInTheDocument();
    expect(rows[0]).toHaveTextContent(/Can't undo: changed since/i);

    // Row 1 is session-only and newest undoable entry
    expect(rows[1]).toHaveTextContent(/Read 10 pages/i);
    expect(rows[1]).toHaveTextContent(/Session only/i);
    const undoBtn = within(rows[1]).getByRole("button", { name: /^Undo$/i });
    await user.click(undoBtn);
    await waitFor(() => expect(undoSpy).toHaveBeenCalledWith(-1));

    // Conflict surfaces localized message and triggers history refresh
    await waitFor(() => {
      const toasts = useToastStore.getState().items;
      expect(toasts.some((item) => /Can't undo: changed since/i.test(item.message))).toBe(true);
    });
    await waitFor(() => expect(historySpy).toHaveBeenCalledTimes(2));
  });

  it("renders session-only and changed-since states in Arabic and localizes undo-conflict errors", async () => {
    await setLocale("ar");
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    vi.spyOn(ipcModule.ipc, "undoHistory").mockResolvedValue({
      page: 0,
      page_size: 20,
      total: 2,
      items: [
        {
          id: 10,
          action: { kind: "answer-card" },
          created_at_ms: 1_700_000_300_000,
          can_undo: false,
          status: "stale",
          is_session_only: false,
        },
        {
          id: -2,
          action: { kind: "log-habit", title: "قراءة" },
          created_at_ms: 1_700_000_200_000,
          can_undo: true,
          status: "undoable",
          is_session_only: true,
        },
      ],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <ActivityScreen />
      </QueryClientProvider>,
    );

    const rows = await within(await screen.findByTestId("activity-list")).findAllByTestId(
      "activity-row",
    );
    expect(rows[0]).toHaveTextContent(/تعذّر التراجع: تغيّرت البيانات منذ ذلك الحين/);
    expect(rows[1]).toHaveTextContent(/لهذه الجلسة فقط/);
    expect(
      ipcModule.errorMessage({ kind: "undo-conflict", message: "raw backend conflict" }),
    ).toMatch(/تعذّر التراجع: تغيّرت البيانات منذ ذلك الحين/);
  });
});
