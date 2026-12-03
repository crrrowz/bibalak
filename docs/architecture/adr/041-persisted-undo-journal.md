# ADR-041: Persisted Undo Journal and Stale-Step Guards

- **Status:** Accepted (2026-11-29)
- **Date:** 2026-11-29
- **Supersedes / Extends:** [ADR-035](035-undo-history-and-cap.md)

## Context

`UndoLog` (`crates/bibalak-core/src/undo.rs`) currently stores up to `MAX_UNDO_STEPS = 200` `UndoStep` entries as boxed Rust closures (`Box<dyn FnOnce(&dyn Storage, i64) -> CoreResult<()> + Send>`). Because closures cannot be serialized, the entire undo stack and `/activity` history are lost whenever the app closes or restarts. Furthermore, if rows are later modified by sync, restore, or out-of-band mutations, replaying an arbitrary closure without checking row versions could silently overwrite newer user data.

Users expect:

1. Undo and the paged Activity log (20 entries per page, browser-history style) to survive app restarts.
2. Clear visibility when an entry is session-only (cannot be persisted) or stale (`can't undo: changed since`).
3. Bounded storage so undo history never grows without limit, and strict isolation from Anki sync and `.apkg` exports.

## Options Considered

1. **Keep in-memory closures only (status quo):**
   Rejected — every restart wipes undo history and `/activity`, making the Activity log empty on launch.
2. **SQLite WAL / SQLite `SESSION` / raw SQL inverse statements:**
   Rejected — coupled to SQLite internals (violating clean architecture in `bibalak-core`, ADR-001), fragile across schema migrations, and unable to coordinate side effects such as motivation/habit reconciliation or `last_undone_card_id`.
3. **Typed `UndoPayload` data enum with before-snapshots + expected post-state version tokens (Chosen):**
   Represent every persistable inverse operation as a serializable `UndoPayload` enum (`serde` JSON) stored alongside its localized `UndoAction` label in a local-only `undo_journal` SQLite table. Non-persistable or oversized steps remain in memory only (`SessionOnly`).

## Decision

### 1. Schema (`user_version` v16 → v17)

Append one migration to `MIGRATIONS` in `crates/bibalak-db/src/schema.rs`:

```sql
CREATE TABLE undo_journal (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    created_ms  INTEGER NOT NULL,
    card_id     INTEGER NULL,
    label_json  TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    size_bytes  INTEGER NOT NULL
);
CREATE INDEX idx_undo_journal_created ON undo_journal(created_ms, id);
```

`undo_journal` is **local-only**:

- Never included in `.apkg` exports (`bibalak-db/src/export.rs`).
- Never included in `SyncDelta` (`bibalak-db/src/sync.rs`).
- Cleared on collection replace/restore (`restore_backup` swaps the database file; `apply_remote_delta` clears `undo_journal` and in-memory session steps because remote merges invalidate local before-snapshots), as well as on existing `clear_undo()` barriers.

### 2. Retention Caps and Pruning

- **Count cap:** `MAX_UNDO_STEPS = 200` persisted + session steps.
- **Age cap:** `MAX_UNDO_AGE_DAYS = 30` (`30 * 86_400_000` ms).
- **Byte budget:**
  - `MAX_UNDO_STEP_BYTES = 2 MiB` per serialized `payload_json`. If a huge bulk operation (e.g., deleting or resetting a deck with tens of thousands of rows) exceeds `MAX_UNDO_STEP_BYTES`, the operation still succeeds and records an in-memory `SessionOnly` step instead of failing or bloating the database.
  - `MAX_UNDO_TOTAL_BYTES = 16 MiB` total `SUM(size_bytes)` across `undo_journal`.
- **Pruning:** Executed on journal insert (inside the same write path) and on `Collection::new` open: delete rows older than `now_ms - 30 days`, then delete oldest rows (`ORDER BY id ASC`) until `COUNT(*) <= 200` and `COALESCE(SUM(size_bytes), 0) <= 16 MiB`.

### 3. Transactional Write and Load on Open

- Every persistable mutating operation writes its `undo_journal` row **in the same SQLite transaction** as the domain mutation (via `Storage` atomic methods / transaction context), preventing torn state where a mutation commits without its journal entry or vice versa.
- On `Collection::new`, `UndoLog` loads up to 200 non-expired rows ordered oldest-to-newest (`ORDER BY id ASC`) into memory so `undo()`, `undo_status()`, and `undo_history(page)` work identically after a restart.

### 4. `UndoAction` Persistence Matrix

Every `UndoAction` variant (plus new variants introduced for delete note, tags, and timed postpone) is classified below:

| `UndoAction` kind                                   | Persistable?                        | Inverse `UndoPayload` / snapshot                                                                                                                                                                                                  | Why / Notes                                                                                                                                                                       |
| --------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AnswerCard`                                        | **Yes**                             | `card_id`, `prev_state`, `prev_due`, `revlog_id`, `buried_siblings`, `leech_note`, `reward_source_key`, `answer_day`, `day_start_ms`, `day_end_ms`, `created_ms`, `tz_offset`, `rollover`, expected card/sibling `mod_ms` & `usn` | Replays `undo_answer` + `revoke_streak_freeze_if_inactive` + linked habit sync deterministically from scalar snapshots.                                                           |
| `BuryCards` / `UnburyCards`                         | **Yes**                             | `cards: Vec<Card>` (before-snapshot with `mod_ms`/`usn`) + expected post `mod_ms`/`usn`                                                                                                                                           | Replays `restore_cards`.                                                                                                                                                          |
| `SuspendCards` / `UnsuspendCards`                   | **Yes**                             | `cards: Vec<Card>` + expected post `mod_ms`/`usn`                                                                                                                                                                                 | Replays `restore_cards`.                                                                                                                                                          |
| `SetCardFlag`                                       | **Yes**                             | `cards: Vec<Card>` + expected post `mod_ms`/`usn`                                                                                                                                                                                 | Replays `restore_cards`.                                                                                                                                                          |
| `MoveCards`                                         | **Yes**                             | `cards: Vec<Card>` + expected post `mod_ms`/`usn`                                                                                                                                                                                 | Replays `restore_cards`.                                                                                                                                                          |
| `SetDueDate`                                        | **Yes**                             | `cards: Vec<Card>` + expected post `mod_ms`/`usn`                                                                                                                                                                                 | Replays `restore_cards`.                                                                                                                                                          |
| `RepositionCards`                                   | **Yes**                             | `cards: Vec<Card>` (including shifted new cards) + expected post `mod_ms`/`usn`                                                                                                                                                   | Replays `restore_cards`.                                                                                                                                                          |
| `PostponeCards` (ADR-042)                           | **Yes**                             | `prev_snoozes: Vec<(i64, Option<i64>)>` (prior `card_snooze.until_ms` per card)                                                                                                                                                   | Deletes or restores `card_snooze` rows without mutating `cards`.                                                                                                                  |
| `ForgetCards`                                       | **Yes**                             | `cards: Vec<Card>`, `revlog_ids: Vec<i64>` + expected post `mod_ms`/`usn`                                                                                                                                                         | Replays `restore_cards` and `delete_revlogs`.                                                                                                                                     |
| `ResetDeckProgress`                                 | **Yes** (subject to 2 MiB step cap) | `DeckResetSnapshot` (`cards`, `revlogs`, `soft_deleted_ledger_ids`, `revoked_pet_credit_ids`, `day_limit_overrides`) + expected `mod_ms`/`usn`                                                                                    | Replays `restore_deck_reset`; falls back to `SessionOnly` if serialized payload exceeds `MAX_UNDO_STEP_BYTES`.                                                                    |
| `CreateDeck`                                        | **Yes**                             | `deck_id`, `created_ancestor_ids: Vec<i64>`, expected `mod_ms`/`usn`                                                                                                                                                              | Replays `remove_deck` + `remove_empty_decks` if no child decks/cards were added since.                                                                                            |
| `RenameDeck`                                        | **Yes**                             | `deck_id`, `old_name`, `created_ancestor_ids`, expected `mod_ms`/`usn`                                                                                                                                                            | Replays `rename_deck` + `remove_empty_decks`.                                                                                                                                     |
| `DeleteDeck`                                        | **Yes** (subject to 2 MiB step cap) | `RemovedDeck` (`decks`, `cards`, `notes`, `revlogs`, `day_limit_overrides`, `deck_configs`), `is_filtered`, `today`                                                                                                               | Replays `restore_deck` (+ `rebuild_filtered` if filtered); falls back to `SessionOnly` if oversized.                                                                              |
| `ChangeDeckOptions`                                 | **Yes**                             | Either `(config_id, prev_new, prev_rev)` or `(config_id, prev_sched)`, plus expected `deck_config.mod_ms`/`usn`                                                                                                                   | Replays `set_deck_limits` or `set_deck_config`.                                                                                                                                   |
| `IncreaseTodayLimit`                                | **Yes**                             | `today`, `prev_overrides: Vec<(i64, u32)>`, `expected_overrides: Vec<(i64, u32)>`                                                                                                                                                 | Replays `set_day_extra_new` for each deck in subtree.                                                                                                                             |
| `AddNote`                                           | **Yes**                             | `note_ids: Vec<i64>`, expected note & card `mod_ms`/`usn`                                                                                                                                                                         | Replays `delete_notes`.                                                                                                                                                           |
| `EditNote`                                          | **Yes**                             | `note_id`, `prev_fields`, `prev_tags`, expected `mod_ms`/`usn`                                                                                                                                                                    | Replays `update_note`.                                                                                                                                                            |
| `DeleteNote` (new)                                  | **Yes** (subject to 2 MiB step cap) | Deleted notes, cards, and revlogs snapshots (`RemovedNotes`)                                                                                                                                                                      | Restores notes/cards/revlogs and clears graves tombstones (media files on disk are not deleted by `delete_notes`).                                                                |
| `TagNotes` (new, bulk/rename/delete/merge tags)     | **Yes**                             | Affected `(note_id, prev_tags, expected_mod_ms, expected_usn)` (+ renamed/deleted tag metadata if applicable)                                                                                                                     | Replaces `clear_undo()` on tag mutations when snapshot fits under `MAX_UNDO_STEP_BYTES`.                                                                                          |
| `FindReplace` / `QualityFixes`                      | **Yes**                             | `Vec<NoteSnapshot>` + per-note expected `mod_ms`/`usn`                                                                                                                                                                            | Replays `restore_notes`.                                                                                                                                                          |
| `ChangeNoteType`                                    | **Yes**                             | `Vec<NoteTypeChangeSnapshot>` + expected note/card `mod_ms`/`usn`                                                                                                                                                                 | Replays `restore_note_type_changes`.                                                                                                                                              |
| `CompleteTask`                                      | **Yes**                             | `task_id`, `prev_completed_at`, `prev_completed_day`, `revoke_key`, `today`, `tz_offset`, `rollover`, `created_ms`, expected `updated_at`/`usn`                                                                                   | Replays `set_task_completion` + `revoke_streak_freeze_if_inactive`.                                                                                                               |
| `ReopenTask`                                        | **Yes**                             | `task_id`, `prev_completed_at`, `prev_completed_day`, `prev_grant`, expected `updated_at`/`usn`                                                                                                                                   | Replays `set_task_completion`.                                                                                                                                                    |
| `DeleteTask`                                        | **Yes**                             | `task_id`, expected `updated_at`/`usn`                                                                                                                                                                                            | Replays `restore_task`.                                                                                                                                                           |
| `DeleteTaskList`                                    | **Yes**                             | `list_id`, `moved_task_ids`, expected `updated_at`/`usn`                                                                                                                                                                          | Replays `restore_task_list`.                                                                                                                                                      |
| `LogHabit`                                          | **Yes**                             | `habit_id`, `day_index`, `previous: Option<HabitLog>`, `prev_reward`, `revoke_on_undo`, `tz_offset`, `rollover`, `created_ms`, expected `updated_at`/`usn`                                                                        | Replays `restore_habit_log_snapshot` + `revoke_streak_freeze_if_inactive`.                                                                                                        |
| `DeleteHabit`                                       | **Yes**                             | `habit_id`, `log_ids`, expected `updated_at`/`usn`                                                                                                                                                                                | Replays `restore_habit`.                                                                                                                                                          |
| `DeleteCalendarEvent`                               | **Yes**                             | Either `event_id` (soft-delete restore) or `(event_id, prev_exdates)` (occurrence exclude), plus expected `updated_at`/`usn`                                                                                                      | Replays `restore_calendar_event` or `upsert_calendar_event`.                                                                                                                      |
| Oversized steps (`> 2 MiB`) & runtime-only closures | **No (`SessionOnly`)**              | In-memory `UndoCallback` only                                                                                                                                                                                                     | Too large for SQLite journal or holds non-serializable live handles (e.g., future disk/external side effects). Marked `"session-only"` in `UndoHistoryEntry` and lost on restart. |

### 5. Stale-Step Detection and Safe Refusal

Every persisted `UndoPayload` records expected post-mutation version tokens on its target rows, with `mod_ms` / `updated_at` as the primary stale check (`usn` alone is weak because un-synced local edits all share `usn = -1`):

- Anki entities (`cards`, `notes`, `decks`, `deck_config`): `(row_id, expected_mod_ms, expected_usn)` (plus `revlog_id` existence for `AnswerCard`, and empty-child check for `CreateDeck`).
- Productivity entities (`tasks`, `task_lists`, `habits`, `habit_logs`, `calendar_events`): `(row_id, expected_updated_at, expected_usn, expected_deleted_at_is_some)`.

Before applying an undo step (inside the SQLite transaction):

1. Verify all target rows still exist (or remain soft-deleted/tombstoned as expected) and match their recorded `mod_ms`/`updated_at` (and `usn`).
2. If any row is missing or its `mod_ms`/`updated_at` (or `usn`) changed since the action (e.g., via sync, manual edit, or another mutation), **abort without writing any change**, mark the journal row stale (or return `UndoEntryStatus::Stale`), and return a typed `CoreError::UndoConflict("changed since")`.
3. `undo_history(page)` evaluates entry status so the Activity UI displays each entry's state clearly:
   - `Undoable`: newest non-stale entry (only this entry has `can_undo = true`).
   - `BlockedByNewer`: older undoable entries waiting behind the newest undoable entry.
   - `SessionOnly`: in-memory step not persisted to `undo_journal` (cleared on restart; can still be undone while active in the current session if newest).
   - `Stale` (`"can't undo: changed since"`): persisted entry whose underlying rows were modified since recording; skipped when determining the newest undoable entry (`can_undo = false`).

### 6. IPC & Activity UI Contract

Extend `UndoHistoryEntry` (exported via `ts-rs`) with:

- `id: i64` (journal or ephemeral negative session id)
- `action: UndoAction`
- `created_at_ms: i64`
- `can_undo: bool`
- `status: UndoEntryStatus` (`Undoable` | `BlockedByNewer` | `SessionOnly` | `Stale`)
- `is_session_only: bool`

`undo()` pops/executes the newest non-stale entry (or returns `CoreError::UndoConflict` if the targeted entry became stale between display and execution), keeping `Ctrl+Z`, action-specific toasts (`"<action> · Undo"`), and study's `← Previous card` intact.

## Consequences

- `user_version` advances from `16` to `17` (after migration v17 lands).
- Undo history survives app restarts up to 200 steps / 30 days / 16 MiB.
- Stale steps are never blindly replayed over newer edits or synced rows.
- `undo_journal` stays strictly local and never leaks into `.apkg` exports or sync deltas.
