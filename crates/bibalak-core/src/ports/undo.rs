use crate::error::CoreResult;
use crate::undo::{RowVersion, UndoPayload};

/// One row loaded from the local `undo_journal` table on collection open.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PersistedUndoRow {
    pub id: i64,
    pub created_ms: i64,
    pub card_id: Option<i64>,
    pub label_json: String,
    pub payload_json: String,
    pub size_bytes: i64,
}

/// Local-only persistence port for the undo journal (ADR-041).
pub trait UndoStore: Send + Sync {
    /// Run `f` inside one atomic storage transaction so domain writes and
    /// `undo_journal` inserts commit or roll back together.
    fn with_undo_tx(&self, f: &mut dyn FnMut() -> CoreResult<()>) -> CoreResult<()>;

    /// Prune expired/excess journal rows and return surviving entries oldest-first.
    fn load_undo_journal(&self, now_ms: i64) -> CoreResult<Vec<PersistedUndoRow>>;

    /// Insert one persisted undo step and enforce count (200), age (30d), and
    /// total byte budget (16 MiB) caps. Returns the assigned row id.
    fn insert_undo_entry(
        &self,
        created_ms: i64,
        card_id: Option<i64>,
        label_json: &str,
        payload_json: &str,
        size_bytes: i64,
        now_ms: i64,
    ) -> CoreResult<i64>;

    /// Delete one journal row by id after a successful undo.
    fn delete_undo_entry(&self, id: i64) -> CoreResult<()>;

    /// Advance expected `mod_ms` on older journal entries whose prior expected
    /// version matches `transitions` after entry `undone_id` completes its undo.
    fn rebase_undo_journal_after_undo(
        &self,
        _undone_id: i64,
        _transitions: &[(crate::undo::UndoTable, i64, i64)],
        _now_ms: i64,
    ) -> CoreResult<()> {
        Ok(())
    }

    /// Clear all rows from `undo_journal`.
    fn clear_undo_journal(&self) -> CoreResult<()>;

    /// Check whether any target row of `payload` is missing or changed since recording.
    fn is_undo_payload_stale(&self, payload: &UndoPayload) -> CoreResult<bool>;

    /// Re-verify staleness inside a transaction and execute `payload`'s inverse operation.
    /// Returns `Err(CoreError::UndoConflict(_))` without writing if any target row changed.
    fn apply_undo_payload(&self, payload: &UndoPayload, now_ms: i64) -> CoreResult<()>;

    /// Fetch current `(id, mod_ms)` tokens for the given card ids.
    fn card_versions(&self, _card_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
        Ok(vec![])
    }

    /// Fetch current `(id, mod_ms)` tokens for the given note ids.
    fn note_versions(&self, _note_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
        Ok(vec![])
    }

    /// Fetch current `(id, mod_ms)` tokens for all cards belonging to `note_ids`.
    fn note_card_versions(&self, _note_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
        Ok(vec![])
    }

    /// Fetch current `(id, mod_ms)` tokens for the given deck ids.
    fn deck_versions(&self, _deck_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
        Ok(vec![])
    }

    /// Fetch current `mod_ms` for `deck_config` row `config_id`.
    fn deck_config_version(&self, _config_id: i64) -> CoreResult<Option<i64>> {
        Ok(None)
    }

    /// Snapshot notes, cards, and revlogs for `note_ids` before deletion.
    fn snapshot_notes_for_delete(
        &self,
        _note_ids: &[i64],
    ) -> CoreResult<crate::undo::RemovedNotes> {
        Ok(crate::undo::RemovedNotes::default())
    }

    /// Snapshot current tags and `mod_ms` for `note_ids` before tag edits.
    fn note_tag_snapshots(
        &self,
        _note_ids: &[i64],
    ) -> CoreResult<Vec<crate::undo::NoteTagSnapshot>> {
        Ok(vec![])
    }

    /// Note ids whose tags currently contain `tag`.
    fn note_ids_with_tag(&self, _tag: &str) -> CoreResult<Vec<i64>> {
        Ok(vec![])
    }
}
