//! Undo log and persisted undo journal data model (ADR-035, ADR-041).
//!
//! Persistable operations record an [`UndoPayload`] containing before-snapshots
//! and expected post-mutation `mod_ms` tokens inside the same storage
//! transaction as the mutation, and are restored into [`UndoLog`] on
//! collection open. Non-persistable or oversized steps fall back to an
//! in-memory closure (`SessionClosure`).

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::CoreResult;
use crate::model::{Card, Note, NoteSnapshot, NoteTypeChangeSnapshot, Revlog};
use crate::ports::{DeckResetSnapshot, RemovedDeck, Storage};
use crate::scheduling::{CardState, SchedConfig};

/// Maximum number of undo steps retained in memory and in `undo_journal` (F4 / A5-20).
pub const MAX_UNDO_STEPS: usize = 200;

/// Maximum age of persisted undo journal entries in days (ADR-041).
pub const MAX_UNDO_AGE_DAYS: i64 = 30;

/// Maximum age of persisted undo journal entries in milliseconds (ADR-041).
pub const MAX_UNDO_AGE_MS: i64 = MAX_UNDO_AGE_DAYS * 86_400_000;

/// Maximum serialized byte length for a single persisted journal payload (2 MiB).
/// Larger snapshots remain session-only in memory rather than bloating SQLite.
pub const MAX_UNDO_STEP_BYTES: usize = 2 * 1024 * 1024;

/// Maximum combined `size_bytes` retained in `undo_journal` (16 MiB).
pub const MAX_UNDO_TOTAL_BYTES: i64 = 16 * 1024 * 1024;

/// Default page size for the paged Activity history view (F4).
pub const UNDO_HISTORY_PAGE_SIZE: u32 = 20;

/// Typed description of an undoable operation, serialized across IPC so the
/// UI can render localized labels without English strings coming from Rust.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "kebab-case")]
#[ts(export)]
pub enum UndoAction {
    AnswerCard,
    CreateDeck { name: String },
    RenameDeck { name: String },
    DeleteDeck { name: String },
    ResetDeckProgress { name: String, count: u32 },
    ForgetCards { count: u32 },
    SetDueDate { count: u32 },
    RepositionCards { count: u32 },
    SuspendCards { count: u32 },
    UnsuspendCards { count: u32 },
    BuryCards { count: u32 },
    UnburyCards { count: u32 },
    PostponeCards { count: u32 },
    MoveCards { count: u32 },
    SetCardFlag { count: u32 },
    ChangeDeckOptions,
    IncreaseTodayLimit,
    FindReplace { count: u32 },
    ChangeNoteType { count: u32 },
    AddNote { count: u32 },
    EditNote,
    DeleteNote { count: u32 },
    TagNotes { count: u32 },
    QualityFixes { count: u32 },
    CompleteTask { title: String },
    ReopenTask { title: String },
    DeleteTask { title: String },
    DeleteTaskList { name: String },
    LogHabit { title: String },
    DeleteHabit { title: String },
    DeleteCalendarEvent { title: String },
}

/// Undo eligibility state for one entry in the paged Activity view (ADR-041).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum UndoEntryStatus {
    /// Newest non-stale entry — clicking Undo reverses this step.
    Undoable,
    /// Non-stale older entry waiting behind newer entries.
    BlockedByNewer,
    /// Target rows changed since recording; cannot be undone safely.
    Stale,
}

/// One newest-first entry in the paged Activity / undo history (F4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UndoHistoryEntry {
    #[ts(type = "number")]
    pub id: i64,
    pub action: UndoAction,
    #[ts(type = "number")]
    pub created_at_ms: i64,
    /// `true` only for the newest non-stale entry (`status == Undoable`).
    pub can_undo: bool,
    pub status: UndoEntryStatus,
    pub is_session_only: bool,
}

/// One page of newest-first undo history (F4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UndoHistoryPage {
    pub items: Vec<UndoHistoryEntry>,
    pub total: u32,
    pub page: u32,
    pub page_size: u32,
}

/// Expected post-mutation row modification timestamp used for stale checks (ADR-041).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RowVersion {
    pub id: i64,
    pub mod_ms: i64,
}

/// Row tables tracked for causal undo-stack rebasing (ADR-041).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum UndoTable {
    Card,
    Note,
    Deck,
    DeckConfig,
}

/// Snapshot of a single note's tags before a bulk/registry tag edit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoteTagSnapshot {
    pub note_id: i64,
    pub tags: Vec<String>,
    pub expected_mod_ms: i64,
    #[serde(default)]
    pub prev_mod_ms: i64,
}

/// Snapshot of deleted notes, cards, and revlogs for `DeleteNote` undo.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct RemovedNotes {
    pub notes: Vec<Note>,
    pub cards: Vec<Card>,
    pub revlogs: Vec<Revlog>,
}

/// Serializable inverse operation stored in `undo_journal` (ADR-041).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum UndoPayload {
    AnswerCard {
        card_id: i64,
        prev_state: CardState,
        prev_due: i64,
        revlog_id: i64,
        buried_siblings: Vec<i64>,
        leech_note: Option<i64>,
        reward_source_key: Option<String>,
        answer_day: i32,
        day_start_ms: i64,
        day_end_ms: i64,
        created_ms: i64,
        tz_offset: i32,
        rollover: u8,
        expected_card_mod: i64,
        expected_sibling_mods: Vec<RowVersion>,
        expected_leech_note_mod: Option<RowVersion>,
        #[serde(default)]
        prev_card_mod: i64,
        #[serde(default)]
        prev_sibling_mods: Vec<RowVersion>,
        #[serde(default)]
        prev_leech_note_mod: Option<RowVersion>,
    },
    RestoreCards {
        cards: Vec<Card>,
        expected_mods: Vec<RowVersion>,
    },
    PostponeCards {
        prev_cards: Vec<Card>,
        expected_mods: Vec<RowVersion>,
        prev_snoozes: Vec<(i64, Option<i64>)>,
        expected_snoozes: Vec<(i64, Option<i64>)>,
    },
    ForgetCards {
        cards: Vec<Card>,
        revlog_ids: Vec<i64>,
        expected_mods: Vec<RowVersion>,
    },
    ResetDeckProgress {
        snapshot: DeckResetSnapshot,
        expected_mods: Vec<RowVersion>,
    },
    CreateDeck {
        deck_id: i64,
        created_ancestor_ids: Vec<i64>,
        expected_mods: Vec<RowVersion>,
    },
    RenameDeck {
        deck_id: i64,
        old_name: String,
        created_ancestor_ids: Vec<i64>,
        expected_mods: Vec<RowVersion>,
        #[serde(default)]
        prev_mods: Vec<RowVersion>,
    },
    DeleteDeck {
        removed: RemovedDeck,
        is_filtered: bool,
        today: i32,
    },
    ChangeDeckLimits {
        config_id: i64,
        prev_new: u32,
        prev_rev: u32,
        expected_mod_ms: i64,
        #[serde(default)]
        prev_mod_ms: i64,
    },
    ChangeDeckConfig {
        config_id: i64,
        prev_sched: SchedConfig,
        expected_mod_ms: i64,
        #[serde(default)]
        prev_mod_ms: i64,
    },
    IncreaseTodayLimit {
        today: i32,
        prev_overrides: Vec<(i64, u32)>,
        expected_overrides: Vec<(i64, u32)>,
    },
    AddNote {
        note_ids: Vec<i64>,
        expected_note_mods: Vec<RowVersion>,
        expected_card_mods: Vec<RowVersion>,
    },
    EditNote {
        note_id: i64,
        prev_fields: Vec<String>,
        prev_tags: Vec<String>,
        expected_mod_ms: i64,
        #[serde(default)]
        prev_mod_ms: i64,
    },
    DeleteNotes {
        removed: RemovedNotes,
    },
    TagNotes {
        notes: Vec<NoteTagSnapshot>,
        deleted_tags: Vec<String>,
    },
    RestoreNotes {
        notes: Vec<NoteSnapshot>,
        expected_mods: Vec<RowVersion>,
        #[serde(default)]
        prev_mods: Vec<RowVersion>,
    },
    ChangeNoteType {
        changes: Vec<NoteTypeChangeSnapshot>,
        expected_note_mods: Vec<RowVersion>,
        expected_card_mods: Vec<RowVersion>,
        #[serde(default)]
        prev_note_mods: Vec<RowVersion>,
    },
}

impl UndoPayload {
    /// Pre-mutation row versions restored (with fresh `now_ms`) when this payload undoes.
    pub fn transition_rows(&self) -> Vec<(UndoTable, i64, i64)> {
        let mut out = Vec::new();
        match self {
            UndoPayload::AnswerCard {
                card_id,
                prev_card_mod,
                prev_sibling_mods,
                prev_leech_note_mod,
                ..
            } => {
                out.push((UndoTable::Card, *card_id, *prev_card_mod));
                for rv in prev_sibling_mods {
                    out.push((UndoTable::Card, rv.id, rv.mod_ms));
                }
                if let Some(rv) = prev_leech_note_mod {
                    out.push((UndoTable::Note, rv.id, rv.mod_ms));
                }
            }
            UndoPayload::RestoreCards { cards, .. } | UndoPayload::ForgetCards { cards, .. } => {
                for c in cards {
                    out.push((UndoTable::Card, c.id, c.mod_ms));
                }
            }
            UndoPayload::PostponeCards { prev_cards, .. } => {
                for c in prev_cards {
                    out.push((UndoTable::Card, c.id, c.mod_ms));
                }
            }
            UndoPayload::ResetDeckProgress { snapshot, .. } => {
                for c in &snapshot.cards {
                    out.push((UndoTable::Card, c.id, c.mod_ms));
                }
            }
            UndoPayload::RenameDeck { prev_mods, .. } => {
                for rv in prev_mods {
                    out.push((UndoTable::Deck, rv.id, rv.mod_ms));
                }
            }
            UndoPayload::DeleteDeck { removed, .. } => {
                for d in &removed.decks {
                    out.push((UndoTable::Deck, d.id, d.mod_ms));
                }
                for n in &removed.notes {
                    out.push((UndoTable::Note, n.id, n.mod_ms));
                }
                for c in &removed.cards {
                    out.push((UndoTable::Card, c.id, c.mod_ms));
                }
            }
            UndoPayload::ChangeDeckLimits {
                config_id,
                prev_mod_ms,
                ..
            }
            | UndoPayload::ChangeDeckConfig {
                config_id,
                prev_mod_ms,
                ..
            } => {
                out.push((UndoTable::DeckConfig, *config_id, *prev_mod_ms));
            }
            UndoPayload::EditNote {
                note_id,
                prev_mod_ms,
                ..
            } => {
                out.push((UndoTable::Note, *note_id, *prev_mod_ms));
            }
            UndoPayload::DeleteNotes { removed } => {
                for n in &removed.notes {
                    out.push((UndoTable::Note, n.id, n.mod_ms));
                }
                for c in &removed.cards {
                    out.push((UndoTable::Card, c.id, c.mod_ms));
                }
            }
            UndoPayload::TagNotes { notes, .. } => {
                for s in notes {
                    out.push((UndoTable::Note, s.note_id, s.prev_mod_ms));
                }
            }
            UndoPayload::RestoreNotes { prev_mods, .. } => {
                for rv in prev_mods {
                    out.push((UndoTable::Note, rv.id, rv.mod_ms));
                }
            }
            UndoPayload::ChangeNoteType {
                changes,
                prev_note_mods,
                ..
            } => {
                for rv in prev_note_mods {
                    out.push((UndoTable::Note, rv.id, rv.mod_ms));
                }
                for ch in changes {
                    for c in &ch.cards {
                        out.push((UndoTable::Card, c.id, c.mod_ms));
                    }
                }
            }
            UndoPayload::CreateDeck { .. }
            | UndoPayload::IncreaseTodayLimit { .. }
            | UndoPayload::AddNote { .. } => {}
        }
        out
    }

    /// Advance expected `mod_ms` values that match `transitions`'s `prev_mod` to `new_expected_ms`.
    pub fn rebase_expected_mods(
        &mut self,
        transitions: &[(UndoTable, i64, i64)],
        new_expected_ms: i64,
    ) -> bool {
        let find_next = |table: UndoTable, id: i64, cur: i64| -> Option<i64> {
            transitions
                .iter()
                .any(|&(t, tid, prev)| t == table && tid == id && prev == cur)
                .then_some(new_expected_ms)
        };
        let rebase_slice = |table: UndoTable, list: &mut [RowVersion]| -> bool {
            let mut hit = false;
            for rv in list {
                if let Some(next) = find_next(table, rv.id, rv.mod_ms) {
                    if rv.mod_ms != next {
                        rv.mod_ms = next;
                        hit = true;
                    }
                }
            }
            hit
        };

        let mut changed = false;
        match self {
            UndoPayload::AnswerCard {
                card_id,
                expected_card_mod,
                expected_sibling_mods,
                expected_leech_note_mod,
                ..
            } => {
                if let Some(next) = find_next(UndoTable::Card, *card_id, *expected_card_mod) {
                    if *expected_card_mod != next {
                        *expected_card_mod = next;
                        changed = true;
                    }
                }
                changed |= rebase_slice(UndoTable::Card, expected_sibling_mods);
                if let Some(rv) = expected_leech_note_mod {
                    if let Some(next) = find_next(UndoTable::Note, rv.id, rv.mod_ms) {
                        if rv.mod_ms != next {
                            rv.mod_ms = next;
                            changed = true;
                        }
                    }
                }
            }
            UndoPayload::RestoreCards { expected_mods, .. }
            | UndoPayload::PostponeCards { expected_mods, .. }
            | UndoPayload::ForgetCards { expected_mods, .. }
            | UndoPayload::ResetDeckProgress { expected_mods, .. } => {
                changed |= rebase_slice(UndoTable::Card, expected_mods);
            }
            UndoPayload::CreateDeck { expected_mods, .. }
            | UndoPayload::RenameDeck { expected_mods, .. } => {
                changed |= rebase_slice(UndoTable::Deck, expected_mods);
            }
            UndoPayload::ChangeDeckLimits {
                config_id,
                expected_mod_ms,
                ..
            }
            | UndoPayload::ChangeDeckConfig {
                config_id,
                expected_mod_ms,
                ..
            } => {
                if let Some(next) = find_next(UndoTable::DeckConfig, *config_id, *expected_mod_ms) {
                    if *expected_mod_ms != next {
                        *expected_mod_ms = next;
                        changed = true;
                    }
                }
            }
            UndoPayload::AddNote {
                expected_note_mods,
                expected_card_mods,
                ..
            }
            | UndoPayload::ChangeNoteType {
                expected_note_mods,
                expected_card_mods,
                ..
            } => {
                changed |= rebase_slice(UndoTable::Note, expected_note_mods);
                changed |= rebase_slice(UndoTable::Card, expected_card_mods);
            }
            UndoPayload::EditNote {
                note_id,
                expected_mod_ms,
                ..
            } => {
                if let Some(next) = find_next(UndoTable::Note, *note_id, *expected_mod_ms) {
                    if *expected_mod_ms != next {
                        *expected_mod_ms = next;
                        changed = true;
                    }
                }
            }
            UndoPayload::TagNotes { notes, .. } => {
                for s in notes {
                    if let Some(next) = find_next(UndoTable::Note, s.note_id, s.expected_mod_ms) {
                        if s.expected_mod_ms != next {
                            s.expected_mod_ms = next;
                            changed = true;
                        }
                    }
                }
            }
            UndoPayload::RestoreNotes { expected_mods, .. } => {
                changed |= rebase_slice(UndoTable::Note, expected_mods);
            }
            UndoPayload::DeleteDeck { .. }
            | UndoPayload::IncreaseTodayLimit { .. }
            | UndoPayload::DeleteNotes { .. } => {}
        }
        changed
    }
}

/// An inverse callback for session-only steps: given storage and "now", undo one operation.
pub type UndoCallback = Box<dyn FnOnce(&dyn Storage, i64) -> CoreResult<()> + Send>;

pub(crate) enum UndoStepKind {
    Persisted(Box<UndoPayload>),
    SessionClosure(UndoCallback),
}

pub struct UndoStep {
    pub id: i64,
    pub label: UndoAction,
    pub created_at_ms: i64,
    pub(crate) card_id: Option<i64>,
    pub(crate) stale: bool,
    pub(crate) kind: UndoStepKind,
}

impl UndoStep {
    pub fn is_session_only(&self) -> bool {
        matches!(self.kind, UndoStepKind::SessionClosure(_))
    }

    pub(crate) fn persisted_payload(&self) -> Option<&UndoPayload> {
        match &self.kind {
            UndoStepKind::Persisted(p) => Some(p),
            UndoStepKind::SessionClosure(_) => None,
        }
    }
}

/// Bounded LIFO stack of reversible operations (`MAX_UNDO_STEPS` = 200).
pub struct UndoLog {
    steps: VecDeque<UndoStep>,
    next_ephemeral_id: i64,
}

impl Default for UndoLog {
    fn default() -> Self {
        Self {
            steps: VecDeque::new(),
            next_ephemeral_id: -1,
        }
    }
}

impl UndoLog {
    fn alloc_ephemeral_id(&mut self) -> i64 {
        let id = self.next_ephemeral_id;
        self.next_ephemeral_id = self.next_ephemeral_id.saturating_sub(1);
        if self.next_ephemeral_id >= 0 {
            self.next_ephemeral_id = -1;
        }
        id
    }

    pub fn record(&mut self, label: UndoAction, callback: UndoCallback) {
        self.record_at(label, 0, callback);
    }

    pub fn record_at(&mut self, label: UndoAction, created_at_ms: i64, callback: UndoCallback) {
        let id = self.alloc_ephemeral_id();
        self.push_bounded(UndoStep {
            id,
            label,
            created_at_ms,
            card_id: None,
            stale: false,
            kind: UndoStepKind::SessionClosure(callback),
        });
    }

    pub fn record_with_card(&mut self, label: UndoAction, card_id: i64, callback: UndoCallback) {
        self.record_with_card_at(label, card_id, 0, callback);
    }

    pub fn record_with_card_at(
        &mut self,
        label: UndoAction,
        card_id: i64,
        created_at_ms: i64,
        callback: UndoCallback,
    ) {
        let id = self.alloc_ephemeral_id();
        self.push_bounded(UndoStep {
            id,
            label,
            created_at_ms,
            card_id: Some(card_id),
            stale: false,
            kind: UndoStepKind::SessionClosure(callback),
        });
    }

    pub fn record_persisted(
        &mut self,
        id: i64,
        label: UndoAction,
        card_id: Option<i64>,
        created_at_ms: i64,
        payload: UndoPayload,
    ) {
        self.push_bounded(UndoStep {
            id,
            label,
            created_at_ms,
            card_id,
            stale: false,
            kind: UndoStepKind::Persisted(Box::new(payload)),
        });
    }

    pub fn replace_from_persisted(
        &mut self,
        rows: Vec<(i64, UndoAction, Option<i64>, i64, UndoPayload)>,
    ) {
        self.steps.clear();
        for (id, label, card_id, created_at_ms, payload) in rows {
            self.record_persisted(id, label, card_id, created_at_ms, payload);
        }
    }

    fn push_bounded(&mut self, step: UndoStep) {
        while self.steps.len() >= MAX_UNDO_STEPS {
            self.steps.pop_front();
        }
        self.steps.push_back(step);
    }

    /// Return one newest-first page (`page` is 0-indexed) using a staleness predicate
    /// for persisted entries. Checks only up to the first non-stale entry plus the
    /// entries on the requested page.
    pub fn history_checked<F>(
        &mut self,
        page: u32,
        page_size: u32,
        mut is_stale: F,
    ) -> UndoHistoryPage
    where
        F: FnMut(&UndoPayload) -> bool,
    {
        let size = page_size.clamp(1, 100);
        let offset = (page as usize).saturating_mul(size as usize);
        let total = self.steps.len();

        // Find the newest non-stale step (in newest-first index order `0..total`).
        let mut first_undoable_rev_idx: Option<usize> = None;
        for rev_idx in 0..total {
            let fwd_idx = total - 1 - rev_idx;
            let step = &mut self.steps[fwd_idx];
            if !step.stale {
                if let UndoStepKind::Persisted(ref payload) = step.kind {
                    if is_stale(payload) {
                        step.stale = true;
                    }
                }
            }
            if !self.steps[fwd_idx].stale {
                first_undoable_rev_idx = Some(rev_idx);
                break;
            }
        }

        let end = offset.saturating_add(size as usize).min(total);
        let mut items = Vec::with_capacity(end.saturating_sub(offset));
        if offset < end {
            for rev_idx in offset..end {
                let fwd_idx = total - 1 - rev_idx;
                let step = &self.steps[fwd_idx];
                let status = if step.stale {
                    UndoEntryStatus::Stale
                } else if Some(rev_idx) == first_undoable_rev_idx {
                    UndoEntryStatus::Undoable
                } else {
                    UndoEntryStatus::BlockedByNewer
                };
                items.push(UndoHistoryEntry {
                    id: step.id,
                    action: step.label.clone(),
                    created_at_ms: step.created_at_ms,
                    can_undo: status == UndoEntryStatus::Undoable,
                    status,
                    is_session_only: step.is_session_only(),
                });
            }
        }

        UndoHistoryPage {
            items,
            total: total as u32,
            page,
            page_size: size,
        }
    }

    /// Return one newest-first page (`page` is 0-indexed) without re-querying storage.
    pub fn history(&mut self, page: u32, page_size: u32) -> UndoHistoryPage {
        self.history_checked(page, page_size, |_| false)
    }

    /// Action of the top-of-stack operation (if any and not yet marked stale).
    pub fn peek(&self) -> Option<&UndoAction> {
        self.steps.back().map(|s| &s.label)
    }

    /// Action of the newest non-stale operation, if any.
    pub fn peek_newest_undoable(&self) -> Option<&UndoAction> {
        self.steps.iter().rev().find(|s| !s.stale).map(|s| &s.label)
    }

    pub fn back(&self) -> Option<&UndoStep> {
        self.steps.back()
    }

    pub fn mark_back_stale(&mut self) {
        if let Some(last) = self.steps.back_mut() {
            last.stale = true;
        }
    }

    pub fn mark_stale_by_id(&mut self, id: i64) {
        if let Some(step) = self.steps.iter_mut().find(|s| s.id == id) {
            step.stale = true;
        }
    }

    pub fn rebase_after_undo(
        &mut self,
        undone_id: i64,
        transitions: &[(UndoTable, i64, i64)],
        new_expected_ms: i64,
    ) {
        for step in &mut self.steps {
            if step.id < undone_id && !step.stale {
                if let UndoStepKind::Persisted(ref mut payload) = step.kind {
                    payload.rebase_expected_mods(transitions, new_expected_ms);
                }
            }
        }
    }

    pub fn newest_undoable_id(&self) -> Option<i64> {
        self.steps.iter().rev().find(|s| !s.stale).map(|s| s.id)
    }

    pub fn get_by_id(&self, id: i64) -> Option<&UndoStep> {
        self.steps.iter().find(|s| s.id == id)
    }

    pub fn remove_by_id(&mut self, id: i64) -> Option<UndoStep> {
        let pos = self.steps.iter().position(|s| s.id == id)?;
        self.steps.remove(pos)
    }

    pub fn pop(&mut self) -> Option<UndoStep> {
        self.steps.pop_back()
    }

    pub fn len(&self) -> usize {
        self.steps.len()
    }

    pub fn is_empty(&self) -> bool {
        self.steps.is_empty()
    }

    pub fn clear(&mut self) {
        self.steps.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a5_20_undo_log_is_bounded() {
        let mut log = UndoLog::default();
        for i in 0..10_000 {
            log.record(
                UndoAction::CreateDeck {
                    name: format!("D{i}"),
                },
                Box::new(|_, _| Ok(())),
            );
        }
        assert_eq!(log.len(), MAX_UNDO_STEPS);
        assert!(log.len() <= 1_000);
        assert_eq!(
            log.peek(),
            Some(&UndoAction::CreateDeck {
                name: "D9999".into()
            })
        );
    }

    #[test]
    fn f4_undo_history_is_newest_first_and_paged() {
        let mut log = UndoLog::default();
        for i in 0..25 {
            log.record_at(
                UndoAction::CreateDeck {
                    name: format!("Deck {i}"),
                },
                1_000 + i,
                Box::new(|_, _| Ok(())),
            );
        }
        let p0 = log.history(0, UNDO_HISTORY_PAGE_SIZE);
        assert_eq!(p0.total, 25);
        assert_eq!(p0.page, 0);
        assert_eq!(p0.page_size, 20);
        assert_eq!(p0.items.len(), 20);
        assert_eq!(
            p0.items[0].action,
            UndoAction::CreateDeck {
                name: "Deck 24".into()
            }
        );
        assert!(p0.items[0].can_undo);
        assert_eq!(p0.items[0].status, UndoEntryStatus::Undoable);
        assert!(p0.items[0].is_session_only);
        assert!(!p0.items[1].can_undo);
        assert_eq!(p0.items[1].status, UndoEntryStatus::BlockedByNewer);

        let p1 = log.history(1, UNDO_HISTORY_PAGE_SIZE);
        assert_eq!(p1.items.len(), 5);
        assert!(!p1.items[0].can_undo);
        assert_eq!(
            p1.items[4].action,
            UndoAction::CreateDeck {
                name: "Deck 0".into()
            }
        );
    }
}
