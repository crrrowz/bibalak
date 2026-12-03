# ADR-042: Timed Postpone and `card_snooze`

- **Status:** Accepted (2026-11-29)
- **Date:** 2026-11-29

## Context

In the study session, the **Bury** (`b`) action previously hid a card until the next day rollover (`queue = -2` in earlier schema versions, aligned to Anki's `queue = -3` `UserBuried` below) without explaining when it would return or allowing shorter/longer postponement choices. Users want to postpone a card with an explicit return horizon:

- **1 min**, **10 min**, **1 hour** (intra-day snooze)
- **Tomorrow** (default on `b` → `Enter`)
- **In N days**
- **Custom** (chosen future date or date-time)

With a toast showing the exact return time (e.g., `"Back at 14:35"`, `"Back tomorrow"`, `"Back on Mon 3 Dec"`).

Crucially, Anki `.apkg` exports and Anki sync must remain valid and clean: standard Anki only supports day-granularity due integers on review cards (`cards.due = today + N`), position integers on new cards (`cards.due`), epoch ms on intra-day learning cards, and daily manual bury (`CardQueue::UserBuried = -3`, with sibling bury `CardQueue::SchedBuried = -2` in Anki `rslib`).

## Options Considered

### Option A: Mutate `cards.due` directly for all postpone durations

Rejected. For New cards (`type = 0`), `cards.due` is an ordinal position rank, not a timestamp; overwriting it with `now_ms + 600_000` corrupts new-card ordering. For Review cards (`type = 2`), `cards.due` is a whole day index (`today + N`), so minutes/hours cannot be represented without breaking Anki compatibility.

### Option B: Reuse `set_due_date` for "in N days" on New cards too

Rejected for New cards. `bibalak_db::cards::set_due_date` converts New (`type = 0`) and Learning (`type IN (1, 3)`) cards into graduated Review (`type = 2, queue = 2`) cards with `interval = offset.max(1)`. Postponing an unseen New card for 3 days should not graduate it or bypass its initial learning steps.

### Option C: Hybrid Anki-native + local-only `card_snooze` table (Chosen)

Use Anki's native mechanisms where they fit cleanly without data loss, and a Bibalak-only `card_snooze` table for timed/exact-timestamp snoozes.

## Decision

### 1. Behavior by Postpone Horizon

| Choice                                                                 | Card state                                                    | Mechanism                                                                                                                                                          | Return / Clear behavior                                                                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Tomorrow** (default)                                                 | Any active card                                               | Real Anki manual bury (`cards.queue = -3`, `CardQueue::UserBuried`, `cards.mod = now_ms`, `usn = -1`).                                                             | Automatically unburied on the next day rollover (`Collection::maybe_unbury_day_rollover`, using backend day index and `rollover_hour`). |
| **1 min / 10 min / 1 hour** (or Custom intra-day / specific timestamp) | Any active card                                               | Local-only `card_snooze(card_id, until_ms)` row with `until_ms = now_ms + duration` (or chosen timestamp). `cards` columns and `usn` are untouched.                | Excluded from study gather and due counts while `until_ms > now_ms`; automatically eligible again once `now_ms >= until_ms`.            |
| **In N days** (`N >= 1`) or Custom whole-day date                      | **Review cards (`type = 2`)**                                 | Reuse `set_due_date` (`due = today + N`, keeps existing `interval`, updates `mod`/`usn`).                                                                          | Syncs and exports to Anki natively as a rescheduled review due date.                                                                    |
| **In N days** (`N >= 1`) or Custom whole-day date                      | **New (`type = 0`) & Learning/Relearning (`type IN (1, 3)`)** | **Explained choice:** Store in `card_snooze(card_id, until_ms)` where `until_ms` is the local rollover timestamp of `today + N` (`day_start_end_ms(today + N).0`). | Preserves `type = 0` / `type IN (1, 3)`, position rank, and learning steps without prematurely graduating the card to `type = 2`.       |

If a card is postponed into a snooze when it already has a `card_snooze` row, `INSERT OR REPLACE` updates `until_ms` and the undo payload captures the previous `Option<i64>` `until_ms` so undo restores the exact prior snooze state.

### 2. Schema (`user_version` v17 → v18)

Append one migration to `MIGRATIONS` in `crates/bibalak-db/src/schema.rs` that creates `card_snooze` and aligns existing buried card queue codes with Anki's `rslib::CardQueue` (`SchedBuried = -2`, `UserBuried = -3`; earlier Bibalak versions had `-2` and `-3` swapped):

```sql
CREATE TABLE card_snooze (
    card_id  INTEGER PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
    until_ms INTEGER NOT NULL
);
CREATE INDEX idx_card_snooze_until ON card_snooze(until_ms);

UPDATE cards
SET queue = CASE
    WHEN queue = -2 THEN -3
    WHEN queue = -3 THEN -2
    ELSE queue
END
WHERE queue IN (-2, -3);
```

### 3. Study Gather, Counts, and Lifecycle Clearing

- **Study gather (`study_queue`):** All four streams (`learning`, `new`, `review`, `learning_ahead`) exclude any card with an active snooze (`NOT EXISTS (SELECT 1 FROM card_snooze s WHERE s.card_id = cards.id AND s.until_ms > ?now_ms)`). `Collection::is_undone_card_eligible` also rejects actively snoozed cards.
- **Due counts (`count_due_by_type`, `count_due`, `deck_due_counts`):** Exclude actively snoozed cards (`s.until_ms > ?now_ms`) so snoozed cards are counted as **not due** until `until_ms` passes (`deck_due_counts` uses `now_ms` rather than ignoring it).
- **Automatic cleanup:** `card_snooze` rows for affected `card_id`s are deleted inside the same transaction on:
  - `apply_answer` / `answer_card`
  - `forget_cards`
  - `reset_deck_progress`
  - card / note / deck deletion (`ON DELETE CASCADE`, plus explicit cleanup before/with deletes)
- **Undo:**
  - **Tomorrow** records `UndoAction::BuryCards` (restores `cards`, where manual bury uses Anki's `queue = -3`).
  - **In N days (review cards)** records `UndoAction::SetDueDate` (restores `cards`).
  - **Snooze (minutes/hours/new-card days/custom)** records `UndoAction::PostponeCards { count, until_ms }` (persisted in `undo_journal` per ADR-041; undo restores the prior `card_snooze` state).

### 4. Export and Sync Boundary

- **`.apkg` export (`bibalak-db/src/export.rs`):** Ignores `card_snooze` completely; exported `.apkg` packages remain 100% Anki-compatible.
- **Anki sync (`bibalak-db/src/sync.rs`):** Ignores `card_snooze`; snoozing does not mark `cards.usn = -1`.

### 5. Backend API / IPC Contract

- Add `PostponeTarget` enum (`Tomorrow`, `Minutes(u32)`, `Hours(u32)`, `Days(u32)`, `UntilMs(i64)`) and `PostponeOutcome { kind, return_at_ms: Option<i64>, count: u32 }` in `bibalak-core`.
- Expose `postpone_cards(card_ids: Vec<i64>, target: PostponeTarget) -> PostponeOutcome` via `Collection::postpone_cards`, `APP_COMMANDS`, `generate_handler!`, `lib/ipc.ts`, and `previewMocks.ts`.
- Validation: `Minutes(m)` requires `1..=1440`, `Hours(h)` requires `1..=168`, `Days(d)` requires `1..=36_500`, `UntilMs(ts)` must be strictly greater than `now_ms` (and within `MAX_DUE_DATE_DAYS` rollover horizon).
- Both Study (Postpone button + `b` shortcut popover, with **Tomorrow** pre-selected on `Enter`) and Browse card context/action menu use `postpone_cards`.

## Consequences

- `user_version` advances from `17` to `18` (after migration v18 lands).
- Minutes/hours snoozes survive restarts and accurately suppress cards from queues and due counts until `until_ms`.
- New and learning cards postponed by N days retain their true Anki card type and learning progression.
- `.apkg` export and Anki sync remain completely unaffected by `card_snooze`.
