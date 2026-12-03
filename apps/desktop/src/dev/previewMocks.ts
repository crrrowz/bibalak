/**
 * Dev-only fake backend for `preview.html`: runs the real UI in a plain browser
 * (no Tauri, no real collection) so screens can be reviewed and screenshotted
 * during design work. Never imported by the app entry (`main.tsx`), so it is
 * not part of the production bundle.
 */
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { CollectionPrefs, DeckSummary, StatsDto, StudyCardDto } from "@bibalak/ipc-types";
import {
  mockSampleNoteById,
  mockSampleNoteRowsForQuery,
  notetypeMocks,
  renderMockPresetPreview,
  resetNotetypePreviewMocks,
} from "./mocks/notetypes";
import { noteMocks } from "./mocks/notes";
import { mockCards } from "./mocks/cards";
import { mediaMocks } from "./mocks/media";
import { aiMocks } from "./mocks/ai";
import {
  PREVIEW_TODAY_INDEX,
  PREVIEW_TODAY_STATS,
  PREVIEW_YESTERDAY_STATS,
  progressMocks,
} from "./mocks/progress";
import { productivityMocks } from "./mocks/productivity";
import { gameMocks } from "./mocks/game";
import { gameDepthMocks } from "./mocks/gameDepth";
import { motivationMocks } from "./mocks/motivation";
import { mockDecks } from "./mocks/decks";
import { exportMocks } from "./mocks/export";
import { pluginMocks } from "./mocks/plugins";
import { installUpdaterPreviewMock } from "./mocks/updater";
import { pluginHost } from "@/lib/pluginHost";

import { DECK_CONFIG_DEFAULTS } from "@/lib/schedulingConstants";

const DAY = 86_400_000;
// Stats days are offsets from `day0_ms` (collection creation day).
const today = PREVIEW_TODAY_INDEX;
const day0 = Math.floor(Date.now() / DAY) - today;

const previewSearch = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
const decks: DeckSummary[] =
  previewSearch?.get("empty") === "1"
    ? []
    : [
        ...mockDecks,
        ...(previewSearch?.get("long") === "1"
          ? [
              {
                id: 99,
                name: "Audio_English_sentences_with_Arabic_translations",
                parent_id: null,
                new_count: 8,
                learning_count: 2,
                review_count: 14,
                is_filtered: false,
                collapsed: false,
              },
            ]
          : []),
      ];
const previewDeckConfigs = new Map<number, Record<string, unknown>>();

/** Deterministic pseudo-random so screenshots are stable between runs. */
function wave(i: number, base: number, amp: number) {
  return Math.max(0, Math.round(base + amp * Math.sin(i * 0.7) + (i % 5) * 3));
}

const stats: StatsDto = {
  today,
  today_date: new Date().toISOString().slice(0, 10),
  dates: Object.fromEntries(
    Array.from({ length: 400 }, (_, i) => {
      const d = today - 365 + i;
      const dateStr = new Date((day0 + d) * DAY).toISOString().slice(0, 10);
      return [d, dateStr];
    }),
  ),
  total_reviews: 18_420,
  studied_days: 212,
  retention_pct: 89.4,
  retention_goal_pct: 90,
  total_time_ms: 312 * 3_600_000,
  new_count: 1_240,
  learning_count: 38,
  young_count: 2_105,
  mature_count: 5_870,
  suspended_count: 64,
  reviews: Array.from({ length: 365 }, (_, i) => {
    const d = today - 364 + i;
    const count =
      d === PREVIEW_TODAY_STATS.day_index
        ? PREVIEW_TODAY_STATS.reviews
        : d === PREVIEW_YESTERDAY_STATS.day_index
          ? PREVIEW_YESTERDAY_STATS.reviews
          : i % 9 === 0
            ? 0
            : wave(i, 70, 40);
    return {
      day: d,
      count,
      date: new Date((day0 + d) * DAY).toISOString().slice(0, 10),
    };
  }),
  forecast: Array.from({ length: 30 }, (_, i) => ({
    day: i,
    count: wave(i, 90, 35),
    date: new Date((day0 + today + i) * DAY).toISOString().slice(0, 10),
  })),
  backlog_count: 0,
  day0_ms: day0 * DAY,
  retention_weekly: Array.from({ length: 12 }, (_, i) => ({
    week_index: i,
    young_total: 300,
    young_passed: 255 + (i % 4) * 6,
    mature_total: 500,
    mature_passed: 455 + (i % 3) * 8,
  })),
  answer_buttons: {
    learning: [40, 12, 210, 30],
    young: [120, 80, 1500, 220],
    mature: [260, 190, 4800, 610],
  },
  hourly: Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    total: h > 7 && h < 23 ? wave(h, 300, 150) : 0,
    passed: h > 7 && h < 23 ? wave(h, 270, 130) : 0,
  })),
  fsrs: {
    card_count: 7_975,
    stability_buckets: [420, 860, 1300, 1700, 1500, 1100, 700, 395],
    difficulty_buckets: [300, 900, 1600, 2100, 1700, 900, 475],
    avg_retrievability: 91.0,
  },
  deck_stats: decks
    .filter((d) => !d.is_filtered)
    .map((d, i) => ({
      deck_id: d.id,
      name: d.name,
      parent_id: d.parent_id,
      total_cards: 900 + i * 450,
      due_today: d.review_count + d.learning_count,
      new_count: d.new_count * 30,
      learning_count: d.learning_count,
      young_count: 300 + i * 120,
      mature_count: 500 + i * 260,
      suspended_count: i * 4,
      retention_pct: 86 + i,
      reviews_7d: 300 + i * 70,
    })),
  coach: {
    leech_count: 3,
    leech_card_ids: [102, 105, 109],
    leech_weekly_minutes: 14,
    overdue_count: 24,
    suggested_daily_reviews: 45,
  },
};

/** `preview.html?probe` adds a card script that reports whether it can reach the app window. */
const SANDBOX_PROBE =
  '<div id="probe" style="margin-top:1rem;font-size:.8rem;color:gray">template script did not run</div>' +
  "<script>var p=document.getElementById('probe');try{p.textContent='script ran; app window reachable: '+String(!!window.parent.document)}catch(e){p.textContent='script ran; app window blocked'}</script>";

const REMOTE_IMG_PROBE =
  '<div style="margin-top:0.75rem;font-size:.8rem;color:gray"><img src="https://example.com/anatomy-diagram.png" alt="Remote diagram"></div>';

const card: StudyCardDto = {
  card_id: 101,
  note_id: 1,
  deck_id: 2,
  question:
    "<div>Which drug class is first-line for <b>stable angina</b> symptom relief?</div>" +
    '<div style="margin-top:1rem;font-size:.85rem">Dose rule: \\(t_{1/2} = \\frac{0.693}{k}\\)</div>' +
    (previewSearch?.has("probe") ? SANDBOX_PROBE : "") +
    (previewSearch?.has("remoteimg") ? REMOTE_IMG_PROBE : ""),
  answer:
    "<div>Which drug class is first-line for <b>stable angina</b> symptom relief?</div>" +
    '<div style="margin-top:0.5rem;font-size:.85rem">Dose rule: \\(t_{1/2} = \\frac{0.693}{k}\\)</div>' +
    "<hr id=answer><div><b>Beta-blockers</b> (plus sublingual nitroglycerin as needed).</div>",
  again: "1m",
  hard: "6m",
  good: "10m",
  easy: "4d",
  new_count: 9,
  learning_count: 4,
  review_count: 41,
  card_phase: "review",
  algorithm: "fsrs",
  css: "",
  flag: 0,
};

let previewQuickAdd = {
  enabled: false,
  shortcut: "Ctrl+Shift+K",
  last_deck_id: 2 as number | null,
  last_notetype_id: 1 as number | null,
};

let previewCollectionPrefs: CollectionPrefs = {
  rollover_hour: 4,
  remote_images_policy: "ask",
};

function resolveEffectiveRemoteImages(list: DeckSummary[], deckId: number): boolean | undefined {
  const byId = new Map(list.map((d) => [d.id, d]));
  const seen = new Set<number>();
  let curr: number | null | undefined = deckId;
  while (curr != null && !seen.has(curr)) {
    seen.add(curr);
    const d = byId.get(curr);
    if (!d) break;
    if (typeof d.remote_images === "boolean") return d.remote_images;
    curr = d.parent_id;
  }
  return undefined;
}

const responses: Record<string, unknown> = {
  app_info: {
    name: "Bibalak",
    version: "1.0.0-preview",
    tauri_version: "2",
    media_dir: "/preview/collection.media",
  },
  list_decks: () =>
    decks.map((d) => ({
      ...d,
      effective_remote_images: resolveEffectiveRemoteImages(decks, d.id),
    })),
  set_deck_remote_images: (args: { deckId?: number; allow?: boolean | null }) => {
    const id = args?.deckId;
    if (id != null) {
      const target = decks.find((d) => d.id === id);
      if (target) {
        if (args.allow === null || args.allow === undefined) {
          delete target.remote_images;
        } else {
          target.remote_images = args.allow;
        }
      }
    }
    return null;
  },
  create_deck: (args: { name?: string }) => {
    const id = decks.reduce((m, d) => Math.max(m, d.id), 0) + 1;
    const created: DeckSummary = {
      id,
      name: args?.name?.trim() || `Deck ${id}`,
      parent_id: null,
      new_count: 10,
      learning_count: 0,
      review_count: 0,
      is_filtered: false,
      collapsed: false,
    };
    decks.push(created);
    return created;
  },
  get_deck_config: (args: { deckId?: number }) => {
    const deckId = args?.deckId ?? 1;
    const existing = previewDeckConfigs.get(deckId);
    if (existing) return existing;
    const algo =
      previewSearch?.get("algo") === "sm2"
        ? "sm2"
        : deckId === 1
          ? "sm2"
          : DECK_CONFIG_DEFAULTS.algorithm;
    const cfg = {
      deck_id: deckId,
      config_id: deckId,
      ...DECK_CONFIG_DEFAULTS,
      algorithm: algo,
    };
    previewDeckConfigs.set(deckId, cfg);
    return cfg;
  },
  set_deck_config: (args: { config?: { deck_id?: number } & Record<string, unknown> }) => {
    if (args?.config?.deck_id) {
      previewDeckConfigs.set(args.config.deck_id, args.config);
    }
    return null;
  },
  "plugin:dialog|open": () => "/preview/English_Grammar.apkg",
  get_collection_prefs: () => previewCollectionPrefs,
  set_collection_prefs: (args: { prefs?: CollectionPrefs }) => {
    if (args?.prefs) {
      previewCollectionPrefs = { ...previewCollectionPrefs, ...args.prefs };
    }
    return null;
  },
  get_today_extra_new: 0,
  deck_card_ids: (args: { deckId?: number; includeSubdecks?: boolean }) => {
    const id = args?.deckId ?? 1;
    const includeSubdecks = args?.includeSubdecks !== false;
    const targetDeck = decks.find((d) => d.id === id);
    if (!targetDeck) return [];
    const matchingNames = new Set(
      decks
        .filter(
          (d) =>
            !d.is_filtered &&
            (d.id === id || (includeSubdecks && d.name.startsWith(`${targetDeck.name}::`))),
        )
        .map((d) => d.name),
    );
    return mockCards.filter((c) => matchingNames.has(c.deck)).map((c) => c.card_id);
  },
  undo_status: null,
  get_stats: stats,
  simulate_workload: (args: {
    desiredRetention?: number;
    newPerDay?: number;
    horizonDays?: number;
  }) => {
    const horizon = args?.horizonDays ?? 30;
    const retDelta = ((args?.desiredRetention ?? 0.9) - 0.9) * 100;
    const newDelta = (args?.newPerDay ?? 20) - 20;
    const scale = Math.max(0.4, 1 + retDelta * 0.04 + newDelta * 0.02);
    const days = Array.from({ length: horizon }, (_, day) => {
      const current_reviews = Math.round(62 + 12 * Math.sin(day * 0.25));
      const proposed_reviews = Math.max(0, Math.round(current_reviews * scale));
      return {
        day,
        current_reviews,
        proposed_reviews,
        current_minutes: Math.round(current_reviews * 0.18 * 10) / 10,
        proposed_minutes: Math.round(proposed_reviews * 0.18 * 10) / 10,
      };
    });
    const total_current_reviews = days.reduce((s, d) => s + d.current_reviews, 0);
    const total_proposed_reviews = days.reduce((s, d) => s + d.proposed_reviews, 0);
    return {
      days,
      total_current_reviews,
      total_proposed_reviews,
      avg_daily_minutes_current:
        Math.round((days.reduce((s, d) => s + d.current_minutes, 0) / horizon) * 10) / 10,
      avg_daily_minutes_proposed:
        Math.round((days.reduce((s, d) => s + d.proposed_minutes, 0) / horizon) * 10) / 10,
    };
  },
  get_next_card: (args?: { deckId?: number }) => {
    const targetDeckId = args?.deckId;
    if (targetDeckId === undefined || targetDeckId === null) return card;
    const deck = decks.find((d) => d.id === targetDeckId);
    if (!deck) return null;
    if (deck.new_count + deck.learning_count + deck.review_count === 0) return null;
    return {
      ...card,
      deck_id: deck.id,
      new_count: deck.new_count,
      learning_count: deck.learning_count,
      review_count: deck.review_count,
    };
  },
  answer_card: () => {
    pluginHost.broadcastEvent({ type: "card-answered" });
    return card;
  },
  preview_card: (args: { cardId: number }) => ({
    card_id: args?.cardId ?? card.card_id,
    deck_id: card.deck_id,
    question: card.question,
    answer: card.answer,
    css: card.css,
  }),
  search_cards: mockCards,
  count_cards: () => mockCards.length,
  search_note_rows: () =>
    mockCards.map((c) => ({
      note_id: c.note_id,
      card_ids: [c.card_id],
      sort_field: c.sort_field,
      notetype: c.notetype,
      deck: c.deck,
      card_count: 1,
      tags: c.tags,
      mod_ms: Date.now() - 86_400_000,
      has_suspended: c.queue === -1,
      has_unsuspended: c.queue !== -1,
      has_buried: c.queue === -2 || c.queue === -3,
      has_unburied: c.queue !== -2 && c.queue !== -3,
    })),
  count_note_rows: () => mockCards.length,
  preview_find_replace: () => ({
    notes_matched: 0,
    occurrences: 0,
    sample_before: null,
    sample_after: null,
  }),
  find_replace_notes: () => 0,
  find_duplicates: () => [],
  find_empty_cards: () => [],
  delete_empty_cards: () => 0,
  change_note_type: () => 0,
  preview_text_import: () => ({
    detected_format: "csv",
    detected_delimiter: ",",
    has_header: true,
    columns: ["Front", "Back", "Tags"],
    rows: [
      ["What is stroke volume?", "Volume pumped per beat (~70 mL)", "cardiology::phys"],
      ["المضادات الحيوية", "Antibiotics", "أدوية"],
    ],
    total_rows: 2,
    errors: [],
  }),
  import_text: () => ({
    notes_added: 2,
    notes_updated: 0,
    notes_skipped: 0,
    cards_added: 2,
    errors: [],
  }),
  list_tags: [
    "cardiology::ecg",
    "cardiology::pharm",
    "verbs",
    "kanji-n3",
    "arabic::grammar",
    "تشريح",
    "أدوية",
  ],
  list_tag_counts: [
    { name: "cardiology::ecg", count: 14 },
    { name: "cardiology::pharm", count: 9 },
    { name: "verbs", count: 24 },
    { name: "kanji-n3", count: 18 },
    { name: "arabic::grammar", count: 11 },
    { name: "تشريح", count: 7 },
    { name: "أدوية", count: 15 },
  ],
  get_quick_add_config: () => previewQuickAdd,
  set_quick_add_config: (args: { enabled: boolean; shortcut: string }) => {
    previewQuickAdd = {
      ...previewQuickAdd,
      enabled: Boolean(args?.enabled),
      shortcut: args?.shortcut?.trim() || previewQuickAdd.shortcut,
    };
    return previewQuickAdd;
  },
  remember_quick_add_target: (args: { deckId: number | null; notetypeId: number | null }) => {
    previewQuickAdd = {
      ...previewQuickAdd,
      last_deck_id: args?.deckId ?? previewQuickAdd.last_deck_id,
      last_notetype_id: args?.notetypeId ?? previewQuickAdd.last_notetype_id,
    };
    return previewQuickAdd;
  },
  toggle_quick_add: () => previewQuickAdd.enabled,
  hide_quick_add: () => null,
  legacy_media_pending: () =>
    typeof location !== "undefined" &&
    new URLSearchParams(location.search).get("legacy") === "pending",
  plan_reminders: () => ({ items: [], next_rollover_ms: Date.now() + DAY }),
  check_integrity: () => ({ errors: [], repaired_orphan_subdecks: 0 }),
  ...notetypeMocks,
  preview_notetype_preset: (args: {
    notetypeId?: number;
    preset?: import("@bibalak/ipc-types").NotetypePreset;
    templateOrd?: number;
    noteId?: number | null;
  }) => {
    const ntId = args?.notetypeId ?? 1;
    const note = args?.noteId
      ? (mockSampleNoteById(args.noteId) ?? noteMocks.get_note({ noteId: args.noteId }))
      : null;
    return args?.preset
      ? renderMockPresetPreview(ntId, args.preset, args?.templateOrd ?? 0, note?.fields)
      : notetypeMocks.preview_notetype_preset(args);
  },
  ...noteMocks,
  get_note: (args: { noteId: number }) =>
    (args?.noteId ? mockSampleNoteById(args.noteId) : null) ?? noteMocks.get_note(args),
  ...mediaMocks,
  ...aiMocks,
  ...progressMocks,
  ...productivityMocks,
  ...gameMocks,
  ...gameDepthMocks,
  ...motivationMocks,
  ...pluginMocks,
  ...exportMocks,
};

function filterMockCards(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return [...mockCards];
  const noteMatch = q.match(/^note:"([^"]+)"$/);
  if (noteMatch) {
    const target = noteMatch[1]!.replace(/\\"/g, '"');
    return mockCards.filter((c) => c.notetype.toLowerCase() === target);
  }
  return mockCards.filter((c) => {
    if (q.startsWith("tag:")) {
      const tagNeedle = q.slice(4);
      return c.tags.some((t) => t === tagNeedle || t.startsWith(`${tagNeedle}::`));
    }
    return (
      c.sort_field.toLowerCase().includes(q) ||
      c.deck.toLowerCase().includes(q) ||
      c.tags.some((t) => t.toLowerCase().includes(q))
    );
  });
}

function buildUniqueNoteRows(filtered: typeof mockCards) {
  const byNote = new Map<
    number,
    {
      note_id: number;
      card_ids: number[];
      sort_field: string;
      notetype: string;
      deck: string;
      card_count: number;
      tags: string[];
      mod_ms: number;
    }
  >();
  for (const c of filtered) {
    const existing = byNote.get(c.note_id);
    if (existing) {
      existing.card_ids.push(c.card_id);
      existing.card_count = existing.card_ids.length;
    } else {
      byNote.set(c.note_id, {
        note_id: c.note_id,
        card_ids: [c.card_id],
        sort_field: c.sort_field,
        notetype: c.notetype,
        deck: c.deck,
        card_count: 1,
        tags: c.tags,
        mod_ms: Date.now() - 86_400_000,
      });
    }
  }
  return Array.from(byNote.values());
}

export function installPreviewMocks() {
  resetNotetypePreviewMocks();
  (globalThis as Record<string, unknown>).__BIBALAK_PREVIEW__ = true;
  installUpdaterPreviewMock();
  mockWindows("main");
  mockIPC(
    (cmd, args) => {
      if (cmd === "search_cards" || cmd === "search_note_rows") {
        const {
          query = "",
          offset = 0,
          limit = 500,
          sortKey,
          sortAsc,
        } = (args ?? {}) as {
          query?: string;
          offset?: number;
          limit?: number;
          sortKey?: string;
          sortAsc?: boolean;
        };
        const filtered = filterMockCards(query);
        if (sortKey) {
          filtered.sort((a, b) => {
            let va = a[sortKey as keyof typeof a];
            let vb = b[sortKey as keyof typeof b];
            if (typeof va === "string") va = va.toLowerCase();
            if (typeof vb === "string") vb = vb.toLowerCase();
            const asc = sortAsc !== false;
            return asc ? (va < vb ? -1 : va > vb ? 1 : 0) : va > vb ? -1 : va < vb ? 1 : 0;
          });
        }
        if (cmd === "search_note_rows") {
          const sampleRows = mockSampleNoteRowsForQuery(query);
          if (sampleRows.length > 0) {
            return sampleRows.slice(offset, offset + (limit ?? 500));
          }
          return buildUniqueNoteRows(filtered).slice(offset, offset + (limit ?? 500));
        }
        return filtered.slice(offset, offset + (limit ?? 500));
      }
      if (cmd === "count_cards") {
        const { query = "" } = (args ?? {}) as { query?: string };
        return filterMockCards(query).length;
      }
      if (cmd === "count_note_rows") {
        const { query = "" } = (args ?? {}) as { query?: string };
        return buildUniqueNoteRows(filterMockCards(query)).length;
      }
      const handler = responses[cmd];
      if (typeof handler === "function") return (handler as (a: unknown) => unknown)(args);
      if (cmd in responses) return responses[cmd];
      if (cmd === "add_note") return { note_id: 999, cards_added: 1 };
      if (cmd === "add_notes_batch") {
        const notes = ((args as { notes?: unknown[] } | undefined)?.notes ?? []) as unknown[];
        return {
          note_ids: notes.map((_, i) => 1000 + i),
          cards_added: notes.length,
        };
      }
      if (cmd === "reset_deck_progress") {
        const { deckId } = (args ?? {}) as { deckId?: number };
        const deck = decks.find((d) => d.id === deckId);
        if (deck) {
          const total = deck.new_count + deck.learning_count + deck.review_count;
          deck.new_count = total;
          deck.learning_count = 0;
          deck.review_count = 0;
          return total;
        }
        return 0;
      }
      if (cmd === "due_forecast") {
        return {
          today_date: stats.today_date,
          forecast: stats.forecast,
        };
      }
      if (cmd === "list_deck_algorithms") {
        return decks.map((d) => ({
          deck_id: d.id,
          algorithm:
            previewDeckConfigs.get(d.id)?.algorithm ??
            (previewSearch?.get("algo") === "sm2"
              ? "sm2"
              : d.id === 1
                ? "sm2"
                : DECK_CONFIG_DEFAULTS.algorithm),
        }));
      }
      if (cmd === "undo_history") {
        const { page = 0 } = (args ?? {}) as { page?: number };
        const entries = [
          {
            id: 40,
            action: { kind: "reset-deck-progress", name: "Cardiology", count: 14 },
            created_at_ms: Date.now() - 120_000,
            can_undo: true,
            status: "undoable",
            is_session_only: false,
          },
          {
            id: 39,
            action: { kind: "answer-card" },
            created_at_ms: Date.now() - 300_000,
            can_undo: false,
            status: "stale",
            is_session_only: false,
          },
          {
            id: -1,
            action: { kind: "log-habit", title: "Evening review" },
            created_at_ms: Date.now() - 600_000,
            can_undo: false,
            status: "blocked-by-newer",
            is_session_only: true,
          },
          {
            id: 37,
            action: { kind: "create-deck", name: "Pharmacology" },
            created_at_ms: Date.now() - 900_000,
            can_undo: false,
            status: "blocked-by-newer",
            is_session_only: false,
          },
        ];
        return {
          items: page === 0 ? entries : [],
          total: entries.length,
          page,
          page_size: 20,
        };
      }
      if (cmd === "undo") {
        return { kind: "reset-deck-progress", name: "Cardiology", count: 14 };
      }
      if (cmd === "postpone_cards") {
        const { cardIds, target } = (args ?? {}) as {
          cardIds?: number[];
          target?: {
            kind?: string;
            minutes?: number;
            hours?: number;
            days?: number;
            until_ms?: number;
          };
        };
        const count = cardIds?.length ?? 0;
        const now = Date.now();
        let mode: "snoozed" | "buried-tomorrow" | "days" = "snoozed";
        let return_at_ms = now + 600_000;
        if (target?.kind === "tomorrow") {
          mode = "buried-tomorrow";
          const d = new Date(now + 86_400_000);
          d.setHours(4, 0, 0, 0);
          return_at_ms = d.getTime();
        } else if (target?.kind === "minutes") {
          return_at_ms = now + (target.minutes ?? 10) * 60_000;
        } else if (target?.kind === "hours") {
          return_at_ms = now + (target.hours ?? 1) * 3_600_000;
        } else if (target?.kind === "days") {
          mode = "days";
          return_at_ms = now + (target.days ?? 1) * 86_400_000;
        } else if (target?.kind === "until-ms") {
          return_at_ms = target.until_ms ?? return_at_ms;
        }
        return { count, mode, return_at_ms };
      }
      if (cmd.startsWith("list_") || cmd.startsWith("search_")) return [];
      return null;
    },
    { shouldMockEvents: true },
  );
}
